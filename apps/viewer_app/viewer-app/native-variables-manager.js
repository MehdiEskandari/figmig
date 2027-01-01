import {
  addVariableModeDefinition, cloneVariableDefinitionState, createVariableCollectionDefinition, createVariableDefinition,
  deleteVariableCollectionDefinition, deleteVariableDefinition, deleteVariableModeDefinition, duplicateVariableDefinition,
  renameVariableCollectionDefinition, renameVariableDefinition, renameVariableModeDefinition, reorderVariableModeDefinition,
  setVariableModeValueDefinition,
} from '../data/variable-lifecycle.js';
import {
  buildVariableManagerRows, variableManagerVisibleCollectionRows, variableManagerGroups, variableManagerVariablesForGroup,
  variableManagerNameInGroup, variableManagerTableRows, variableManagerValueForMode, variableManagerValueRecord,
} from './variable-manager-model.js';

let managerSequence = 0;
const typeOf = record => String(record?.resolvedType || record?.type || '').trim().toUpperCase();
const iconOf = record => typeOf(record) === 'COLOR' ? 'variableColor' : ['FLOAT', 'NUMBER'].includes(typeOf(record))
  ? 'variableNumber' : typeOf(record) === 'BOOLEAN' ? 'checkboxMixed' : 'typeVariableStyle';
const live = record => !!record && record.isSoftDeleted !== true;
const writable = record => live(record) && record.remote !== true && record.catalogOnly !== true;
const sameRefs = (before, after) => before.length === after.length && before.every((record, index) => record === after[index]);
const collectionKey = id => JSON.stringify(['collection', id]);
const orphanKey = JSON.stringify(['unassigned']);
const baseKeys = ['scopeKey', 'pageId', 'generation', 'managerEpoch', 'editable'];
const copy = value => structuredClone(value);
const uniqueName = (baseName, names) => {
  const base = String(baseName || '').trim() || 'Untitled';
  const taken = new Set(names.map(name => String(name || '').trim().toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  let suffix = 2;
  while (taken.has(`${base} ${suffix}`.toLowerCase())) suffix++;
  return `${base} ${suffix}`;
};

/** Export/import are native data services. IDs remain exact; a name/type match
 * is an explicit cross-file import fallback, never a fabricated ID match. */
export function variablesManagerModePayload(collection, variables, mode) {
  return {version: 1, kind: 'figmig-variable-mode', collection: {id: collection.id, name: String(collection.name || 'Variables')},
    mode: {id: mode.id, name: String(mode.name || 'Mode')}, values: variables.map(variable => ({variableId: variable.id,
      name: String(variable.name || 'Variable'), resolvedType: typeOf(variable),
      value: copy(variableManagerValueForMode(variable, mode.id)?.value ?? null)}))};
}

export function prepareVariablesManagerModeImport(definitions, collection, sourceModeId, payload, id) {
  if (payload?.kind !== 'figmig-variable-mode' || !payload.mode || typeof payload.mode.name !== 'string'
    || !Array.isArray(payload.values) || payload.values.length > 20000) return null;
  const sourceMode = collection.modes?.find(mode => mode.id === sourceModeId);
  if (!sourceMode) return null;
  const result = addVariableModeDefinition(definitions, collection.id, {id,
    name: uniqueName(`${payload.mode.name || sourceMode.name || 'Mode'} import`, collection.modes.map(mode => mode.name)),
    sourceModeId});
  if (!result.mode || result.reason) return result;
  const variables = definitions.variables.filter(variable => variable.collectionId === collection.id && live(variable));
  let state = result.state, appliedCount = 0;
  for (const imported of payload.values) {
    if (!imported || imported.value == null) continue;
    const importedType = String(imported.resolvedType || '').trim().toUpperCase();
    const variable = variables.find(candidate => candidate.id === imported.variableId)
      || variables.find(candidate => candidate.name === imported.name && (!importedType || typeOf(candidate) === importedType));
    if (!variable || !writable(variable) || importedType && typeOf(variable) !== importedType) continue;
    const changed = setVariableModeValueDefinition(state, variable.id, result.mode.id, copy(imported.value));
    if (!changed.variable || changed.reason) continue;
    state = changed.state; appliedCount++;
  }
  return {...result, state, appliedCount};
}

/** Full records, clipboard contents, source receipts and asynchronous requests
 * never leave this owner. React receives a primitive presentation and commands. */
export function createNativeVariablesManager(ports) {
  const identity = ++managerSequence;
  let active = null, sequence = 0, writing = false, clipboard = null, clipboardScope = null, importRequest = null, createCohort = null;
  const source = () => ({version: ports.version(), collections: ports.collections().slice(), variables: ports.variables().slice()});
  const sameSource = expected => {
    const now = source();
    return now.version === expected.version && sameRefs(expected.collections, now.collections) && sameRefs(expected.variables, now.variables);
  };
  function cancelImport() {const request = importRequest; importRequest = null; request?.controller.abort();}
  function baseCurrent(offer) {
    if (!offer || active !== offer || offer.retired) return false;
    const now = ports.context();
    if (!now.available || !baseKeys.every(key => now[key] === offer.base[key]) || offer.scopeCurrent && !offer.scopeCurrent()) {
      offer.retired = true; cancelImport(); createCohort = null; return false;
    }
    return true;
  }
  function observe() {
    const offer = active;
    if (!baseCurrent(offer)) return null;
    if (!writing && !sameSource(offer.source)) {
      cancelImport(); createCohort = null; offer.source = source(); offer.revision++;
    }
    return offer;
  }
  const context = () => {const offer = observe(); return offer ? {token: offer.token, revision: offer.revision,
    available: true, editable: offer.base.editable} : {token: '', revision: -1, available: false, editable: false};};
  function valueCell(entry, variable) {
    const value = variableManagerValueRecord(entry);
    if (value.aliasId) {
      const alias = ports.readVariable(value.aliasId), collection = alias && ports.readCollection(alias.collectionId);
      return {kind: 'alias', text: alias ? String(alias.name || 'Variable') : value.aliasId,
        color: alias ? variableManagerValueRecord(variableManagerValueForMode(alias, collection?.modes?.[0]?.id || '')).color : '',
        icon: iconOf(alias || variable)};
    }
    return {kind: value.color ? 'color' : 'value', text: ports.valueText(entry, variable), color: value.color, icon: iconOf(variable)};
  }
  function read(options = {}) {
    const offer = observe();
    if (!offer) return null;
    // A real collection whose opaque ID is "unassigned" remains distinct from
    // the model's synthetic orphan row. Both presentation keys are collision-free.
    const rows = variableManagerVisibleCollectionRows(buildVariableManagerRows(ports.collections(), ports.variables()),
      {scope: options.collectionScope, sortAscending: options.sorted}).map(row => {
      const record = ports.readCollection(row.id), actual = record && row.modes === record.modes;
      return {...row, variables: row.variables.filter(variable => actual ? variable.collectionId === row.id : !variable.collectionId),
        key: actual ? collectionKey(row.id) : orphanKey, record: actual ? record : null};
    }).filter(row => row.record || row.variables.length);
    const collection = rows.find(row => row.key === options.collectionKey) || rows.find(row => row.variables.length) || rows[0] || null;
    const groups = variableManagerGroups(collection?.variables || []);
    const groupPath = groups.some(group => group.path === options.groupPath) ? options.groupPath : '';
    const query = String(options.search || '').trim().toLowerCase();
    const typeFilter = ['ALL', 'COLOR', 'NUMBER', 'STRING', 'BOOLEAN'].includes(options.typeFilter) ? options.typeFilter : 'ALL';
    const variables = variableManagerVariablesForGroup(collection?.variables || [], groupPath).filter(variable => {
      const type = typeOf(variable);
      if (typeFilter !== 'ALL' && (type === 'FLOAT' ? 'NUMBER' : type) !== typeFilter) return false;
      return !query || `${variable.name || 'Variable'} ${type} ${ports.valueLabel(variable)}`.toLowerCase().includes(query);
    });
    const modes = collection?.modes.length ? collection.modes : [{id: '', name: 'Value'}];
    const canWrite = offer.base.editable && writable(collection?.record);
    const modesWritable = canWrite && collection.variables.every(writable);
    if (importRequest && offer.view?.collection?.key !== collection?.key) cancelImport();
    offer.view = {collection, variableIds: new Set(variables.map(variable => variable.id)),
      groupPath, modeIds: new Set(modes.map(mode => mode.id))};
    return {fileName: ports.fileName(), collections: rows.map(row => ({id: row.id, key: row.key, name: String(row.name),
      count: row.variables.length, editable: offer.base.editable && writable(row.record)})),
      collection: collection ? {id: collection.id, key: collection.key, name: String(collection.name), count: collection.variables.length,
        editable: canWrite, modesEditable: modesWritable} : null,
      summary: {collections: rows.filter(row => row.record).length, variables: rows.reduce((count, row) => count + row.variables.length, 0)},
      groups, groupPath, modes: modes.map(mode => ({id: mode.id, name: String(mode.name || 'Value'),
        isDefault: mode.id === (collection?.record?.defaultModeId || modes[0]?.id) && modes.length > 1})),
      rows: variableManagerTableRows(variables, {showGroupHeaders: !groupPath}).map((row, index) => row.kind === 'group'
        ? {...row, key: JSON.stringify(['group', row.path, index])} : {kind: 'variable', key: JSON.stringify(['variable', row.variable.id]),
          id: row.variable.id, name: variableManagerNameInGroup(row.variable, groupPath), fullName: String(row.variable.name || 'Variable'),
          type: typeOf(row.variable), icon: iconOf(row.variable), editable: canWrite && writable(row.variable),
          editing: ports.childId() === row.variable.id, values: modes.map(mode => valueCell(variableManagerValueForMode(row.variable, mode.id), row.variable))}),
      emptyMessage: query ? 'No variables match this search.' : typeFilter !== 'ALL' ? 'No variables match this filter.'
        : groupPath ? 'No variables in this group.' : collection ? 'No variables in this collection.' : 'No decoded variables are available for this file.',
      hasClipboard: !!clipboard, importing: !!importRequest, pendingType: String(offer.pendingBinding?.resolvedType || '')};
  }
  function commandGuard(offer, operation, expected = offer?.source) {
    return !!operation?.isCurrent?.() && baseCurrent(offer) && sameSource(expected);
  }
  function commit(offer, result, label, operation, expected, coalesce = false) {
    const current = () => commandGuard(offer, operation, expected);
    if (!result?.state || result.reason || !current()) {if (result?.reason && current()) ports.hint(result.reason); return false;}
    writing = true;
    try {
      if (ports.commit(result, label, current, coalesce) !== true || !baseCurrent(offer)) return false;
      offer.source = source(); offer.revision++;
      return true;
    } finally {writing = false;}
  }
  function openDefinition(offer, id, anchor, focusName = false) {
    const variable = ports.readVariable(id), expected = source();
    if (!live(variable) || !baseCurrent(offer)) return false;
    const isCurrent = () => baseCurrent(offer) && sameSource(expected) && ports.readVariable(id) === variable;
    const opened = ports.openDefinition(id, anchor, {isCurrent, scopeCurrent: () => baseCurrent(offer), expectedVariable: variable,
      beforeRender: receipt => isCurrent() && receipt.isCurrent()});
    if (opened && focusName) ports.focusDefinitionName(id, () => baseCurrent(offer) && ports.childId() === id);
    return !!opened;
  }
  async function importMode(offer, modeId, operation) {
    cancelImport(); const expected = offer.source, collection = offer.view.collection.record;
    const request = {controller: new AbortController()}; importRequest = request; ports.publish();
    const current = () => importRequest === request && !request.controller.signal.aborted
      && commandGuard(offer, operation, expected) && ports.readCollection(collection.id) === collection && offer.view?.collection?.record === collection;
    try {
      const file = await ports.chooseModeFile(request.controller.signal);
      if (!current() || !file) return;
      if (!Number.isFinite(file.size) || file.size > 4 * 1024 * 1024) {ports.hint('invalid-mode-file'); return;}
      const raw = await file.text();
      if (!current()) return;
      const payload = JSON.parse(raw);
      if (ports.prepare?.() === false || !current()) return;
      const result = prepareVariablesManagerModeImport(ports.definitions(), collection, modeId, payload, ports.nextModeId());
      if (current() && commit(offer, result, 'import variable mode', operation, expected)) createCohort = null;
      else if (!result || result.reason) {if (current()) ports.hint(result?.reason || 'invalid-mode-file');}
    } catch (error) {if (current()) {ports.report(error); ports.hint('invalid-mode-file');}}
    finally {if (importRequest === request) {importRequest = null; request.controller.abort(); ports.publish();}}
  }
  function command(command, operation, anchor = null) {
    const offer = observe(), expected = offer?.source, collection = offer?.view?.collection?.record;
    if (!offer?.view || !commandGuard(offer, operation, expected)) {ports.publish(); return {ok: false};}
    if (command.kind === 'close') {ports.close(); return {ok: true};}
    const variable = typeof command.id === 'string' && offer.view.variableIds.has(command.id) ? ports.readVariable(command.id) : null;
    const mode = typeof command.modeId === 'string' && offer.view.modeIds.has(command.modeId)
      ? collection?.modes?.find(candidate => candidate.id === command.modeId) : null;
    if (command.kind === 'edit-variable') {
      if (!live(variable)) return {ok: false};
      if (ports.childId() === variable.id) {ports.closeChild(); return {ok: true};}
      return {ok: openDefinition(offer, variable.id, anchor)};
    }
    if (command.kind === 'copy-variable') {
      if (!live(variable)) return {ok: false};
      clipboard = copy(variable); clipboardScope = offer.base; ports.publish(); return {ok: true};
    }
    if (command.kind === 'export-collection' || command.kind === 'export-mode') {
      if (!live(collection) || command.kind === 'export-mode' && !mode) return {ok: false};
      const variables = ports.variables().filter(record => record.collectionId === collection.id && live(record));
      const payload = mode ? variablesManagerModePayload(collection, variables, mode)
        : {version: 1, collection: cloneVariableDefinitionState({collections: [collection], variables})};
      if (!commandGuard(offer, operation, expected)) return {ok: false};
      const name = String(collection.name || 'variables').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'variables';
      ports.download(payload, mode ? `${name}-${String(mode.name || 'mode').replace(/[^a-z0-9]+/gi, '-')}.json` : `${name}-modes.json`);
      return {ok: true};
    }
    if (!offer.base.editable || command.kind !== 'create-collection' && !writable(collection)) return {ok: false};
    const modeChange = ['create-mode', 'rename-mode', 'delete-mode', 'reorder-mode', 'import-mode'].includes(command.kind);
    if ((modeChange || command.kind === 'delete-collection') && ports.variables().some(record => record.collectionId === collection.id && live(record) && !writable(record))) return {ok: false};
    if (command.kind === 'import-mode') {
      if (!mode || collection.modes.length >= 40) return {ok: false};
      void importMode(offer, mode.id, operation); return {ok: true};
    }
    if (ports.prepare?.() === false || !commandGuard(offer, operation, expected)) return {ok: false};
    const definitions = ports.definitions(); let result, label, after = {}, coalesce = false, nextCohort = false;
    switch (command.kind) {
      case 'create-collection':
        result = createVariableCollectionDefinition(definitions, {id: ports.nextCollectionId(), modeId: ports.nextModeId(),
          name: uniqueName('Collection', definitions.collections.map(record => record.name)), modeName: 'Mode 1'});
        label = 'create variable collection'; nextCohort = true;
        if (result.collection) after = {collectionKey: collectionKey(result.collection.id), collectionId: result.collection.id,
          rename: {kind: 'collection', id: result.collection.id, value: result.collection.name}};
        break;
      case 'rename-collection':
        if (typeof command.value !== 'string' || command.value.length > 4096 || command.id !== collection.id) return {ok: false};
        result = renameVariableCollectionDefinition(definitions, collection.id, command.value); label = 'rename variable collection';
        coalesce = !!createCohort && createCohort.id === collection.id && sameSource(createCohort.source)
          && ports.historyHead() === createCohort.historyHead && ports.historySize() === createCohort.historySize;
        break;
      case 'delete-collection': result = deleteVariableCollectionDefinition(definitions, collection.id); label = 'delete variable collection'; break;
      case 'create-mode': {
        if (command.modeId && !mode) return {ok: false};
        result = addVariableModeDefinition(definitions, collection.id, {id: ports.nextModeId(), sourceModeId: mode?.id || '',
          name: uniqueName(mode ? `${mode.name || 'Mode'} copy` : `Mode ${collection.modes.length + 1}`, collection.modes.map(record => record.name))});
        label = mode ? 'duplicate variable mode' : 'create variable mode';
        if (result.mode) after = {rename: {kind: 'mode', id: result.mode.id, value: result.mode.name}};
        break;
      }
      case 'rename-mode':
        if (!mode || typeof command.value !== 'string' || command.value.length > 4096) return {ok: false};
        result = renameVariableModeDefinition(definitions, collection.id, mode.id, command.value); label = 'rename variable mode'; break;
      case 'delete-mode': if (!mode) return {ok: false}; result = deleteVariableModeDefinition(definitions, collection.id, mode.id); label = 'delete variable mode'; break;
      case 'reorder-mode':
        if (!mode || !Number.isInteger(command.index) || command.index < 0 || command.index >= collection.modes.length) return {ok: false};
        result = reorderVariableModeDefinition(definitions, collection.id, mode.id, command.index); label = 'reorder variable mode'; break;
      case 'create-variable': {
        const type = command.type === 'NUMBER' ? 'FLOAT' : command.type, pending = offer.pendingBinding;
        if (!['COLOR', 'FLOAT', 'STRING', 'BOOLEAN', 'TIMING', 'EASING'].includes(type) || pending && pending.resolvedType !== type) return {ok: false};
        const base = pending?.suggestedName || {COLOR: 'Color', FLOAT: 'Number', STRING: 'String', BOOLEAN: 'Boolean', TIMING: 'Timing', EASING: 'Easing'}[type];
        const proposedName = offer.view.groupPath ? `${offer.view.groupPath}/${base}` : base;
        const name = uniqueName(proposedName, definitions.variables.filter(record => record.collectionId === collection.id).map(record => record.name));
        const seed = pending && Object.hasOwn(pending, 'sourceValue') ? ports.bindingValue(type, pending.sourceValue) : null;
        result = createVariableDefinition(definitions, collection.id, {id: ports.nextVariableId(),
          name, resolvedType: type, isPublishable: true,
          scopes: pending?.scopes, values: seed ? collection.modes.map(record => ({modeId: record.id, value: copy(seed)})) : undefined});
        label = 'create variable'; break;
      }
      case 'duplicate-variable':
        if (!writable(variable)) return {ok: false};
        result = duplicateVariableDefinition(definitions, variable.id, {id: ports.nextVariableId(),
          name: uniqueName(`${variable.name || 'Variable'} copy`, definitions.variables.filter(record => record.collectionId === collection.id).map(record => record.name))});
        label = 'duplicate variable'; break;
      case 'paste-variable':
        if (!clipboard) return {ok: false};
        result = createVariableDefinition(definitions, collection.id, {...copy(clipboard), id: ports.nextVariableId(),
          name: uniqueName(`${clipboard.name || 'Variable'} copy`, definitions.variables.filter(record => record.collectionId === collection.id).map(record => record.name))});
        label = 'paste variable'; break;
      case 'delete-variable': if (!writable(variable)) return {ok: false}; result = deleteVariableDefinition(definitions, variable.id); label = 'delete variable'; break;
      case 'group-variable': {
        if (!writable(variable)) return {ok: false};
        const group = uniqueName('Group', definitions.variables.filter(record => record.collectionId === collection.id).map(record => String(record.name || '').split('/')[0]));
        result = renameVariableDefinition(definitions, variable.id, `${group}/${String(variable.name).split('/').at(-1) || 'Variable'}`);
        label = 'group variable'; after = {groupPath: group}; break;
      }
      default: return {ok: false};
    }
    if (!commit(offer, result, label, operation, expected, coalesce)) {ports.publish(); return {ok: false};}
    createCohort = nextCohort ? {id: result.collection.id, source: offer.source, historyHead: ports.historyHead(), historySize: ports.historySize()} : null;
    if (command.kind === 'delete-variable' && ports.childId() === command.id || command.kind === 'delete-collection') ports.closeChild();
    if (result.variable && ['create-variable', 'duplicate-variable', 'paste-variable'].includes(command.kind)) {
      if (offer.pendingBinding) {const pending = offer.pendingBinding; offer.pendingBinding = null; ports.close(); ports.completeBinding(pending, result.variable);}
      else openDefinition(offer, result.variable.id, null, true);
    }
    ports.publish(); return {ok: true, ...after};
  }
  const engine = Object.freeze({context, read, command,
    validRename(kind, id, value) {
      const offer = observe(), collection = offer?.view?.collection?.record;
      if (!offer?.base.editable || !writable(collection) || !['collection', 'mode'].includes(kind) || typeof value !== 'string' || value.length > 4096) return false;
      if (kind === 'collection' && id !== collection.id || kind === 'mode' && !collection.modes?.some(mode => mode.id === id)) return false;
      const result = kind === 'collection' ? renameVariableCollectionDefinition(ports.definitions(), id, value)
        : renameVariableModeDefinition(ports.definitions(), collection.id, id, value);
      return !!result.collection && !result.reason;
    },
    closeChild: () => ports.closeChild(), close: () => ports.close(),
  });
  function retire() {const offer = active; active = null; if (offer) offer.retired = true; cancelImport(); createCohort = null; ports.disconnect(engine);}
  return Object.freeze({engine,
    open(id = '', options = {}) {
      const base = ports.context();
      if (!base.available || options.scopeCurrent && !options.scopeCurrent()) return false;
      const serial = ++sequence; retire();
      if (sequence !== serial || active || !ports.context().available || !baseKeys.every(key => ports.context()[key] === base[key])) return false;
      if (!clipboardScope || !['scopeKey', 'pageId', 'generation', 'editable'].every(key => clipboardScope[key] === base[key])) {clipboard = null; clipboardScope = null;}
      active = {base, source: source(), token: `variables-manager:${identity}:${serial}`, revision: 0, retired: false,
        scopeCurrent: options.scopeCurrent, pendingBinding: options.pendingBinding || null, view: null};
      ports.connect(engine, {collectionKey: id ? collectionKey(id) : undefined, expanded: options.expanded}); ports.publish(); return !!observe();
    },
    reconcile() {if (writing) return; if (active && !observe()) {retire(); ports.retire();} else if (active) ports.publish();},
    close: retire, dispose() {retire(); sequence++; clipboard = null; clipboardScope = null;},
  });
}
