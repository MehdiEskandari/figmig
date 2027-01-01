import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { installInspectorPageHarness } from './inspector-session-test-support.mjs';
import { createPaintEditorAuxiliaryPlan } from './paint-editor-auxiliary-plan.js';
import { createLocalObjectRecordUtils } from './local-object-record-utils.js';
import { documentRecordsEquivalent } from '../core/document-records.js';
import * as utils from '../core/utils.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const solid = color => ({ type: 'SOLID', color, opacity: .75, visible: true });
function harness(collection, { variable = false } = {}) {
  const page = { id: 'page', backgroundColor: 'rgba(10,20,30,0.4)', backgroundVisible: true,
    name: 'Page', preserved: { nested: ['source'] } };
  const state = { activeToolbarMode: 'draw', activeDrawTool: 'pen', drawColor: '#123456', drawOpacity: 1,
    drawToolPaints: { pen: solid('#123456'), brush: solid('#ABCDEF'), pencil: null },
    designPencilStrokePaints: [solid('#123456'), solid('#ABCDEF')],
    styleVariableCreateDialog: { tab: variable ? 'variable' : 'style', stylePaints: [solid('#123456'), solid('#ABCDEF')],
      stylePaintIndex: 1, draftPaint: solid('#112233'), sourceColor: '#112233', aliasVariableId: 'linked',
      scope: { key: 'draft-scope' }, name: 'Keep draft title', position: { x: 1, y: 2 } } };
  const calls = [];
  const env = { state, utils, documentRecordsEquivalent, data: { pages: [page] }, paintAuxiliaryRecordVersions: new WeakMap(),
    currentPage: () => page, selectionColorScopeIsCurrent: () => true,
    pageBackgroundMutationHistorySnapshot: null, localHistory: { undo: [] },
    pushPageBackgroundHistorySnapshot: () => { calls.push('history');const value = { pageId: page.id };
      env.localHistory.undo.push(value);return value; },
    mirrorPageMutationToRealtime: () => calls.push('realtime'), persistLocalScene: () => calls.push('persist'),
    syncCanvasColorVariable: () => calls.push('canvas-color'), renderQuickToolbar: () => calls.push('toolbar'),
    renderDesignFlyouts: () => calls.push('flyout'), renderInspector: () => calls.push('inspector'),
    renderCanvas: () => calls.push('canvas') };
  installInspectorPageHarness(env);
  for (const name of ['colorPickerCollectionIsSupported', 'clonePaint', 'rgbaParts', 'figmaColorChannelByte', 'rgbaToHex', 'rgbaFromParts',
    'rgbaFromPreciseParts', 'paintDisplayColor', 'gradientStopsForPaint', 'defaultGradientCompanionColor',
    'defaultPaintForType', 'normalizedDrawToolName', 'ensureDrawToolPaintStore', 'normalizeDrawPaintForTool',
    'mirrorActiveDrawPaint', 'activeDrawPaint', 'updateDrawPaint', 'currentPageStoredBackgroundColor', 'normalizeCanvasPageBackgroundColor',
    'pageBackgroundSyntheticPaint', 'designPencilToolPaints', 'ensureDesignPencilToolPaints',
    'updateDesignPencilToolPaint', 'patchPaintAuxiliaryRecord', 'updatePaintCollection']) {
    env[name] = Function('env', `with(env){return (${viewerFunctionSource(source, name)});}`)(env);
  }
  Object.assign(env, createLocalObjectRecordUtils({ state, currentPage: () => page,
    currentPageBackgroundColor: value => value.backgroundColor, rgbaParts: env.rgbaParts }));
  if (collection === 'drawColor') env.activeDrawPaint();
  const owner = collection === 'pageBackground' ? 'page' : collection === 'styleVariableDraft' ? 'draft' : 'tool';
  const id = owner === 'page' ? page.id : owner === 'draft' ? 'draft-scope' : collection === 'drawColor' ? 'pen' : 'design-pencil';
  const index = collection === 'designPencilStrokes' ? 1 : 0;
  const backing = () => owner === 'page' ? page : owner === 'draft' ? state.styleVariableCreateDialog
    : collection === 'drawColor' ? state.drawToolPaints.pen : state.designPencilStrokePaints;
  let revision = 4, current = true;
  const readSource = () => ({ owner, id, record: backing(), version: revision });
  const readSlot = ({ record }) => {
    const item = collection === 'pageBackground' ? record.backgroundColor
      : collection === 'drawColor' ? record : collection === 'designPencilStrokes' ? record[index]
        : record.tab === 'style' ? record.stylePaints[record.stylePaintIndex] : record.draftPaint;
    return { owner, id, collection, index, item, exists: item != null, version: revision };
  };
  const snapshot = { request: { collection, index }, context: { pageId: page.id },
    sources: [readSource()], slots: [readSlot(readSource())] };
  const plan = createPaintEditorAuxiliaryPlan({ ...env, readSource, readSlot,
    equivalent: documentRecordsEquivalent, parseColorString: utils.parseColorString, clamp: utils.clamp,
    readDrawDefaults: () => ({ color: state.drawColor, opacity: state.drawOpacity,
      defaultInkColor: env.localDefaultInkColor(page) }) });
  return { state, env, page, backing, snapshot, calls,
    plan: mutate => plan(snapshot, paint => ({ valid: true, nextPaint: mutate(paint) }), { isCurrent: () => current }),
    rawPlan: (mutate, value = snapshot) => plan(value, mutate, { isCurrent: () => current }),
    legacy: mutate => env.updatePaintCollection(collection, index, mutate),
    retire: () => { current = false; }, revise: () => { revision++; } };
}

for (const [name, collection, options, mutate] of [
  ['Page alpha/visibility', 'pageBackground', {}, paint => ({ ...paint, color: '#AABBCC', opacity: .25, visible: false })],
  ['Draw solid', 'drawColor', {}, paint => ({ ...paint, color: '#AABBCC', opacity: .25 })],
  ['Draw gradient', 'drawColor', {}, paint => ({ ...paint, type: 'GRADIENT_RADIAL', gradientStops: [
    { position: 0, color: 'rgba(1,2,3,0.2)' }, { position: 1, color: '#998877' }] })],
  ['Pencil paint array', 'designPencilStrokes', {}, paint => ({ ...paint, color: '#AABBCC', opacity: .2 })],
  ['Style draft active paint', 'styleVariableDraft', {}, paint => ({ ...paint, color: '#AABBCC', opacity: .2 })],
  ['Variable draft resolved alpha', 'styleVariableDraft', { variable: true }, paint => ({ ...paint, color: 'rgba(100,80,40,0.5)', opacity: .4 })],
]) {
  test(`${name}: pure plan matches installed native writer without publishing or mutating its source`, () => {
    const h = harness(collection, options), native = harness(collection, options);
    const before = structuredClone(h.backing()), identity = h.backing();
    const plan = h.plan(mutate);
    assert.ok(plan);assert.equal(plan.previousRecord, identity);assert.equal(plan.changed, true);
    assert.deepEqual(h.backing(), before);assert.deepEqual(h.calls, []);
    native.legacy(mutate);
    assert.deepEqual(plan.nextRecord, native.backing());
    if (collection === 'drawColor') assert.deepEqual(plan.mirror, {
      drawPaint: native.state.drawPaint, drawColor: native.state.drawColor, drawOpacity: native.state.drawOpacity,
    });
    if (collection === 'pageBackground') assert.equal(plan.historyChanged, native.calls.includes('history'));
    if (plan.kind === 'patch') assert.deepEqual({ ...before, ...plan.fields }, plan.nextRecord);
    assert.ok(native.calls.length, 'The actual old owner published, while the pure plan stayed silent');
  });
}

test('unchanged native draft plan is explicit and retains untouched paint identities', () => {
  const h = harness('styleVariableDraft'), first = h.backing().stylePaints[0];
  const result = h.plan(paint => paint);
  assert.equal(result.changed, false);assert.equal(result.fields.stylePaints[0], first);
  assert.equal(result.kind, 'patch');assert.deepEqual(h.calls, []);
});

for (const retirement of ['scope', 'version', 'record', 'slot']) {
  test(`a ${retirement} replacement during planning cannot return a stale write`, () => {
    const h = harness('styleVariableDraft');
    const result = h.plan(paint => {
      if (retirement === 'scope') h.retire();
      if (retirement === 'version') h.revise();
      if (retirement === 'record') h.state.styleVariableCreateDialog = { ...h.state.styleVariableCreateDialog };
      if (retirement === 'slot') h.state.styleVariableCreateDialog.stylePaints[1] = { ...paint };
      return { ...paint, color: '#ABCDEF' };
    });
    assert.equal(result, null);assert.deepEqual(h.calls, []);
  });
}

test('invalid or asynchronous value plans and mismatched domain slots are rejected', () => {
  const h = harness('pageBackground');
  assert.equal(h.rawPlan(() => ({ valid: false })), null);
  assert.equal(h.rawPlan(() => Promise.resolve({ valid: true, nextPaint: solid('#ABCDEF') })), null);
  assert.equal(h.rawPlan(paint => ({ valid: true, nextPaint: paint }), { ...h.snapshot,
    slots: [{ ...h.snapshot.slots[0], collection: 'drawColor' }] }), null);
  assert.deepEqual(h.calls, []);
});
