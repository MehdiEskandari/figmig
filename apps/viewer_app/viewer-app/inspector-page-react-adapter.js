/** Opaque Page entrance. Records, resource identities and mutation receipts stay
 * native; React receives scalar background/mode/catalog presentation only. A replacement
 * is acknowledged before history, realtime, persistence or subscribers publish. */
export function createInspectorPageReactAdapter(native) {
  for (const name of ['getContext', 'readSource', 'project', 'beforeCapture', 'install', 'catalogCommand', 'openBackground', 'closeTransient']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Page adapter requires ${name}`);
  }
  const sections = new Map();let sequence = 0, interaction = null;
  function current(section) {
    if (!section || sections.get(section.token) !== section) return false;
    const context = native.getContext();
    if (!context.available || Object.keys(section.context).some(key => context[key] !== section.context[key])) return false;
    const source = native.readSource();
    return source?.record === section.source.record && source.version === section.source.version
      && source.catalogVersion === section.source.catalogVersion;
  }
  const valid = (section, operation) => current(section) && operation?.sectionToken === section.token
    && !operation.signal?.aborted && operation.isCurrent() && current(section);
  function plan(section, command) {
    const page = section.source.record;
    if (command?.kind === 'visibility') return { ...page, backgroundColor: section.source.background,
      backgroundVisible: page.backgroundVisible === false };
    if (command?.kind !== 'mode') return null;
    const collection = section.source.collections.find(entry => String(entry.id) === command.collectionId);
    const reachable = section.source.availableCollectionIds.includes(command.collectionId)
      || (page.variableModeBySet || []).some(entry => String(entry?.setId || '') === command.collectionId);
    if (!collection || !reachable || !['INHERIT', 'DEFAULT'].includes(command.modeId)
      && !collection.modes.some(mode => String(mode.id) === command.modeId)) return null;
    const entries = Array.isArray(page.variableModeBySet) ? page.variableModeBySet : [];
    const remaining = entries.filter(entry => String(entry?.setId || '') !== command.collectionId);
    const next = command.modeId === 'INHERIT' ? remaining : [...remaining, { setId: command.collectionId, modeId: command.modeId }];
    // Repeated activation is a real no-op, with no extra history entry.
    return JSON.stringify(entries) === JSON.stringify(next) ? page : { ...page, variableModeBySet: next };
  }
  return Object.freeze({
    capture() {
      if (!native.getContext().available) return null;
      if (native.beforeCapture() === false) return null;
      const context = native.getContext();if (!context.available) return null;
      const source = native.readSource();if (!source?.record || source.record.id !== context.pageId) return null;
      const token = `page-section:${++sequence}`, section = { token, context: { ...context }, source };
      sections.set(token, section);
      if (!current(section)) { sections.delete(token);return null; }
      return token;
    },
    isCurrent: token => current(sections.get(token)),
    read(token) { const section = sections.get(token);return current(section) ? native.project(section.source) : null; },
    execute(token, command, operation) {
      const section = sections.get(token);if (interaction || !valid(section, operation)) return false;
      if (['style-help', 'style-create', 'style-activate', 'style-edit', 'style-rename', 'style-cancel-rename', 'agents-setup'].includes(command?.kind)) {
        if (!section.context.editable && !['style-help', 'agents-setup', 'style-cancel-rename'].includes(command.kind)) return false;
        if (command.kind === 'style-create' && !section.source.styles.groups.some(group => group.kind === command.styleKind)) return false;
        if (command.styleId && !section.source.styles.groups.some(group => group.rows.some(row => !row.folderKey && row.id === command.styleId
          && (command.kind !== 'style-edit' || row.kind === 'text')))) return false;
        return native.catalogCommand(section.source, command, operation) === true;
      }
      if (!section.context.editable) return false;
      const next = plan(section, command);if (!next) return false;
      if (next === section.source.record) return true;
      interaction = `page-command:${++sequence}`;
      try {
        return native.install(section.source, next, command, {
          interactionId: interaction, isCurrent: () => valid(section, operation),
          acknowledge(source) {
            if (sections.get(token) !== section || operation.signal?.aborted) return false;
            section.source = source;
            return valid(section, operation);
          },
        }) === true;
      } finally { interaction = null; }
    },
    openBackground(token, operation) {
      const section = sections.get(token);
      return !!(valid(section, operation) && section.context.editable && native.openBackground(section.source, operation));
    },
    closeTransient(token, operation) {
      const section = sections.get(token);return !!(valid(section, operation) && native.closeTransient(operation));
    },
    release(token) { sections.delete(token); },
    interaction: () => interaction,
    dispose() { sections.clear(); },
  });
}
