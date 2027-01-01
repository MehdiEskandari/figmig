import assert from 'node:assert/strict';
import { createRecordPaintTestHarness } from './paint-editor-record-test-support.mjs';
import { installedNative } from './inspector-appearance-native-test-support.mjs';
import { createSelectionColorsReceipts } from './selection-colors-receipts.js';
import { createSelectionColorFields } from './selection-color-fields.js';
import { paintWithoutColorVariableBinding } from '../data/paint-variable-bindings.js';
import { parseInspectorNumericExpression } from './inspector-numeric-expression.js';
import { inspectorNumericArrowAdjustment } from './numeric-input-step-utils.js';

export const paletteKey = ' palette / literal\nkey ';
const copy = value => structuredClone(value);

/** Actual installed native canonical readers, silent full-record installer,
 * preview publication, history factories and Undo/Redo. The palette cohort,
 * structural trace and empty resource catalog below are explicit fixture ports;
 * this harness does not claim a mounted main-app palette or browser proof. */
export function createSelectionColorsNativeHarness(options = {}) {
  const h = createRecordPaintTestHarness({ mixed: true, ...options });
  const { env, native, scope } = h;
  Object.assign(env, { paintWithoutColorVariableBinding, parseInspectorNumericExpression,
    paintAuxiliaryRecordVersions: new WeakMap() });
  for (const name of ['paintWithPickerColor', 'paintAuxiliaryRecordVersion', 'parseInspectorNumericValue',
    'pageBackgroundSyntheticPaint', 'currentPageStoredBackgroundColor', 'normalizeCanvasPageBackgroundColor']) {
    env[name] = installedNative(name, env);
  }
  options.setup?.(h);
  let structuralRevision = 0, capturedRows = 0, projections = 0, projectHook = null;
  const catalog = { styles: [], variables: [], collections: [] };
  const structuralSources = [];
  function readSource(owner, id) {
    if (owner === 'page') {
      const record = env.pageById.get(id);
      return record && { owner, id, record, version: env.paintAuxiliaryRecordVersion(record) };
    }
    if (['document', 'local'].includes(owner)) {
      const value = env.readInspectorPositionTarget(owner, id);
      return value?.record && { owner, id, ...value };
    }
    return null;
  }
  function entry() {
    const selection = env.selectedInspectorSelectionModel();
    const record = selection.entries[0].inspectorNode, paint = record.fills[0];
    const parts = env.rgbaParts(paint.color);
    return { key: paletteKey, paintType: paint.type, paint,
      styleId: record.fillStyleRef?.nodeId || '', variableId: paint.colorVariableId || '',
      color: env.rgbaFromParts({ ...parts, a: parts.a * (paint.opacity ?? 1) }), opacity: paint.opacity ?? 1,
      usages: selection.entries.map(value => ({ owner: value.owner, nodeId: value.sourceId, collection: 'fills', paintIndex: 0,
        virtual: false, key: JSON.stringify([value.owner, value.sourceId, 'fills', 0]) })) };
  }
  const receipts = createSelectionColorsReceipts({
    getContext: () => scope, readSource, nextVersion: native.nextVersion,
    readSurface() {
      const revision = structuralRevision;
      const selection = env.selectedInspectorSelectionModel();
      const sources = [...selection.entries.map(value => readSource(value.owner, value.sourceId)),
        readSource('page', scope.pageId), ...structuralSources.map(value => readSource(value.owner, value.id))];
      return { model: { entries: [entry()] }, sources, guard: () => revision === structuralRevision };
    },
    project(surface) {
      projections++;
      projectHook?.();
      return Object.freeze({ key: surface.model.entries[0].key, color: surface.model.entries[0].color });
    },
    report: error => h.calls.reports.push(error),
  });
  const sectionToken = receipts.capture();
  assert.ok(sectionToken);
  let capturedScope;
  const fieldPorts = { ...native, ...env, ...native,
    getContext: () => scope, cloneRecord: (_owner, record) => copy(record),
    getState: () => h.state, selectedInspectorSelectionModel: env.selectedInspectorSelectionModel,
    readTarget: env.readInspectorPositionTarget, readPage: id => env.pageById.get(id),
    normalizedDrawToolName: () => 'pen', pencilToolId: 'design-pencil',
    selectionColorEntry: () => null, selectionColorScopeForEntry: () => null,
    readStyle: id => catalog.styles.find(value => value.id === id) || null,
    readVariable: id => catalog.variables.find(value => value.id === id) || null,
    allowMissingSlot: () => false,
    readRecord: env.readInspectorPositionTarget,
    readPageRecord(id) { return readSource('page', id); },
    readCollection: id => catalog.collections.find(value => value.id === id) || null,
    readCatalog: () => catalog, parentTarget: () => null, resolveStyleNode: () => null,
    selectionColorScopeIsCurrent: value => value === capturedScope && receipts.isCurrent(sectionToken)
      && value.selection.entries.every(item => readSource(item.owner, item.sourceId)?.record === item.record),
    readAuxiliaryVersion: (_owner, _id, record) => env.paintAuxiliaryRecordVersion(record),
    captureRow(token, key) {
      capturedRows++;
      const row = receipts.row(token, key);
      if (!row) return null;
      const selection = env.selectedInspectorSelectionModel();
      capturedScope = { entry: row, usages: row.usages, selection };
      return { entry: row, scope: capturedScope };
    },
    canEdit: source => scope.editable && source.record.locked !== true,
    parseNumber: env.parseInspectorNumericValue,
    arrowAdjustment: inspectorNumericArrowAdjustment, formatNumber: env.utils.formatMetric,
    install: receipts.wrapInstall(native.install),
  };
  const fields = createSelectionColorFields(fieldPorts);
  const operation = (token = sectionToken) => ({ sectionToken: token, signal: new AbortController().signal,
    isCurrent: () => receipts.isCurrent(token) });
  return { ...h, receipts, fields, fieldPorts, entry, sectionToken, operation, readSource,
    capturedRows: () => capturedRows, projections: () => projections,
    onProject: callback => { projectHook = callback; },
    structure: () => structuralRevision++,
    trace(owner, id) { structuralSources.push({ owner, id }); },
    begin: field => fields.begin(sectionToken, paletteKey, field, operation()),
    preview: (session, raw) => fields.preview(session.sessionToken, raw, operation()),
    finish: (session, raw, reason) => fields.finish(session.sessionToken, raw, reason, operation()),
  };
}
