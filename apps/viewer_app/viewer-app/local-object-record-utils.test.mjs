import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';
import { applyTypographyDraftToLocalTextRecord } from './typography-mutation-utils.js';
import { nodeWithTypographyFontStyleVariable } from './inspector-typography-variables.js';

import {
  adaptiveInkColorForBackground,
  adaptiveInkColorForBackgrounds,
  createLocalObjectRecordUtils,
} from './local-object-record-utils.js';

test('local Text Inspector reprojects definition-owned axes, features, spacing and feature metadata after native persistence', () => {
  const page = { id: 'page', type: 'PAGE', backgroundColor: '#FFFFFF' };
  const native = createLocalObjectRecordUtils({ state: { localObjects: [] }, pageById: new Map([[page.id, page]]),
    sanitizeLocalObjectParentId: () => null, currentPage: () => page, worldRectForItem: item => item,
    currentPageBackgroundColor: () => '#FFFFFF', rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }) });
  const record = native.normalizeLocalObjectRecord({ id: 'local', pageId: page.id, kind: 'text', parentId: null,
    x: 12, y: 34, width: 91, height: 23, textAutoResize: 'NONE', text: 'Local', fontFamily: 'Arial', fontStyle: 'Regular',
    fontSlant: -5, listSpacing: 6, textFeatures: { frac: true, privateFeature: { retained: true } }, textNumberStyle: 'TABULAR', textPosition: 'SUPERSCRIPT' });
  const persisted = native.normalizeLocalObjectRecord(JSON.parse(JSON.stringify(record))), projected = native.inspectorNodeForLocalObject(persisted);
  for (const field of ['fontSlant', 'listSpacing', 'textNumberStyle', 'textPosition']) assert.equal(projected[field], record[field]);
  assert.deepEqual(projected.textFeatures, record.textFeatures);
  projected.textFeatures.privateFeature.retained = false;
  assert.equal(persisted.textFeatures.privateFeature.retained, true, 'The detached Inspector feature projection cannot mutate a persisted native record');
});

test('local Text alias identity survives Inspector ingress and reload without projecting or deleting unrelated binding records', () => {
  const page = { id: 'page', type: 'PAGE', backgroundColor: '#FFFFFF' };
  const native = createLocalObjectRecordUtils({ state: { localObjects: [] }, pageById: new Map([[page.id, page]]),
    sanitizeLocalObjectParentId: () => null, currentPage: () => page, worldRectForItem: item => item,
    currentPageBackgroundColor: () => '#FFFFFF', rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }) });
  const other = { field: 'FUTURE_TEXT_FIELD', value: { aliasId: 'future' }, privateBinding: { retained: true } };
  const original = native.normalizeLocalObjectRecord({ id: 'local', pageId: page.id, kind: 'text', parentId: null,
    x: 12, y: 34, width: 91, height: 23, textAutoResize: 'NONE', text: 'Local', fontFamily: 'Arial', fontStyle: 'Regular',
    variableBindings: [other], privateGeometry: { retained: true } });
  const draft = native.inspectorNodeForLocalObject(original);
  assert.deepEqual(draft.variableBindings, [], 'Only Font style bindings belong to this local Inspector projection');
  const next = native.normalizeLocalObjectRecord(applyTypographyDraftToLocalTextRecord(original,
    nodeWithTypographyFontStyleVariable(draft, { id: 'bold', value: 'Bold' })));
  assert.equal(next.fontWeight, 700); assert.equal(next.fontStyleVariableId, 'bold'); assert.equal(next.boundFontStyleVariableId, 'bold');
  assert.deepEqual(next.variableBindings[0], other); assert.equal(next.privateGeometry, original.privateGeometry);
  for (const field of ['x', 'y', 'width', 'height']) assert.equal(next[field], original[field]);
  const restored = native.normalizeLocalObjectRecord(JSON.parse(JSON.stringify(next)));
  const reopened = native.inspectorNodeForLocalObject(restored);
  assert.equal(reopened.fontStyleVariableId, 'bold'); assert.equal(reopened.boundFontStyleVariableId, 'bold');
  assert.deepEqual(reopened.variableBindings, restored.variableBindings.filter(binding => binding.field === 'FONT_STYLE'));
  assert.notEqual(reopened.variableBindings[0], restored.variableBindings[1]);
  reopened.variableBindings[0].value.aliasId = 'foreign'; assert.equal(restored.variableBindings[1].value.aliasId, 'bold');
  const unbound = native.normalizeLocalObjectRecord(applyTypographyDraftToLocalTextRecord(restored,
    nodeWithTypographyFontStyleVariable(native.inspectorNodeForLocalObject(restored), { value: 'Italic' })));
  assert.equal(unbound.fontStyle, 'Italic'); assert.equal(Object.hasOwn(unbound, 'fontStyleVariableId'), false);
  assert.equal(Object.hasOwn(unbound, 'boundFontStyleVariableId'), false); assert.deepEqual(unbound.variableBindings, [other]);
});

test('authored empty local fills survive normalization, Inspector projection and saved-record reload', () => {
  const page = { id: 'page', type: 'PAGE', backgroundColor: '#FFFFFF' };
  const native = createLocalObjectRecordUtils({ state: { localObjects: [] },
    pageById: new Map([[page.id, page]]), currentPage: () => page,
    sanitizeLocalObjectParentId: () => null, worldRectForItem: item => item,
    currentPageBackgroundColor: () => '#FFFFFF', rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }),
  });
  for (const kind of ['rectangle', 'frame', 'section', 'slice', 'ellipse', 'polygon', 'star', 'pen', 'text']) {
    const initial = { id: kind, pageId: page.id, kind, x: 4, y: 5, width: 60, height: 40 };
    const defaults = native.localObjectDefaultsForKind(kind, page);
    assert.deepEqual(native.normalizeLocalObjectRecord(initial).fills, defaults.fills || [], `${kind}: absent fills still get creation defaults`);
    const authored = { ...initial, fills: [], strokes: [] };
    const normalized = native.normalizeLocalObjectRecord(authored);
    assert.deepEqual(normalized.fills, [], `${kind}: removing the last Fill is intentional`);
    assert.deepEqual(native.inspectorNodeForLocalObject(normalized).fills, [], `${kind}: Inspector matches the record`);
    const restored = native.normalizeLocalObjectRecord(JSON.parse(JSON.stringify(normalized)));
    assert.deepEqual(restored.fills, [], `${kind}: reload must not resurrect a default Fill`);
    assert.deepEqual(restored.strokes || [], [], `${kind}: Stroke retains its independent empty stack`);
    assert.deepEqual(authored.fills, []);
  }
});

test('local Inspector roundtrip preserves independent paint-style references and explicit detachment', () => {
  const page = { id: 'page', type: 'PAGE' };
  const { inspectorNodeForLocalObject, normalizeLocalObjectRecord } = createLocalObjectRecordUtils({
    state: { localObjects: [] }, pageById: new Map([[page.id, page]]),
    sanitizeLocalObjectParentId: () => null, currentPage: () => page,
    worldRectForItem: (item) => item, currentPageBackgroundColor: () => '#FFFFFF',
    rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }),
  });
  const source = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
  const start = source.indexOf('    function localObjectFromInspectorPaintDraft(');
  const end = source.indexOf('    function reflowLocalAutoLayoutObjects(', start);
  assert.ok(start >= 0 && end > start);
  const context = vm.createContext({ normalizeLocalObjectRecord, applyTypographyDraftToLocalTextRecord,
    roundMetric: (value) => Math.round(value * 100) / 100 });
  vm.runInContext(source.slice(start, end), context);
  const item = normalizeLocalObjectRecord({ id: 'local', kind: 'rectangle', pageId: page.id,
    x: 10.2512, y: 20.5001, width: 90.7502, height: 80.25,
    fills: [{ type: 'SOLID', color: '#123456', opacity: 1 }],
    strokes: [{ type: 'SOLID', color: '#654321', opacity: 0.5 }],
    fillStyleRef: { nodeId: 'fill-style', assetId: 'fill-asset' }, fillStyleName: 'Fill style',
    strokeStyleRef: { nodeId: 'stroke-style', assetId: 'stroke-asset' }, strokeStyleName: 'Stroke style',
  });
  const draft = inspectorNodeForLocalObject(item);
  for (const field of ['fillStyleRef', 'fillStyleName', 'strokeStyleRef', 'strokeStyleName']) {
    assert.deepEqual(draft[field], item[field]);
  }
  assert.notEqual(draft.fillStyleRef, item.fillStyleRef);
  assert.notEqual(draft.strokeStyleRef, item.strokeStyleRef);
  const generalDraft = context.localObjectFromInspectorDraft(item, draft);
  for (const field of ['fillStyleRef', 'fillStyleName', 'strokeStyleRef', 'strokeStyleName']) {
    assert.deepEqual(JSON.parse(JSON.stringify(generalDraft[field])), item[field]);
  }
  const reopened = context.localObjectFromInspectorPaintDraft(item, draft);
  assert.deepEqual(JSON.parse(JSON.stringify(reopened)), JSON.parse(JSON.stringify(item)));
  const detached = context.localObjectFromInspectorPaintDraft(item, { ...draft, fillStyleRef: null, fillStyleName: '' });
  assert.equal(detached.fillStyleRef, null);
  assert.equal(detached.fillStyleName, '');
  assert.deepEqual(JSON.parse(JSON.stringify(detached.strokeStyleRef)), item.strokeStyleRef);
  assert.deepEqual(JSON.parse(JSON.stringify(detached.fills)), item.fills);
  assert.deepEqual(JSON.parse(JSON.stringify(detached.strokes)), item.strokes);
  for (const field of ['x', 'y', 'width', 'height']) assert.equal(detached[field], item[field]);
  const unbound = { id: 'unbound', kind: 'rectangle', pageId: page.id, x: 0, y: 0, width: 30, height: 40 };
  const unboundDraft = inspectorNodeForLocalObject(unbound);
  for (const field of ['fillStyleRef', 'fillStyleName', 'strokeStyleRef', 'strokeStyleName']) {
    assert.equal(Object.hasOwn(unboundDraft, field), false);
  }
  const fills = [{ type: 'SOLID', color: '#112233', opacity: 0.75 }];
  const painted = context.localObjectFromInspectorPaintDraft(unbound, { ...unboundDraft, fills }, unboundDraft);
  assert.deepEqual(JSON.parse(JSON.stringify(painted)), { ...unbound, fills }, 'paint updates must not materialize Inspector defaults on unrelated fields');
});

test('inspectorNodeForLocalObject normalizes local object geometry and paint arrays', () => {
  const pageById = new Map([
    ['page-a', { id: 'page-a', type: 'PAGE', backgroundColor: 'rgb(255, 255, 255)' }],
  ]);
  const state = {
    localObjects: [
      { id: 'local-1', pageId: 'page-a', kind: 'frame', x: 10, y: 20, width: 100, height: 120, fills: [{ type: 'SOLID', color: '#111111', opacity: 1, visible: true }], label: 'Frame One' },
    ],
  };
  const { inspectorNodeForLocalObject, localObjectKindLabel } = createLocalObjectRecordUtils({
    state,
    pageById,
    sanitizeLocalObjectParentId: (value, self) => (typeof value === 'string' && value !== self ? value : null),
    currentPage: () => pageById.get('page-a'),
    worldRectForItem: (item) => ({ x: item.x, y: item.y, width: item.width, height: item.height }),
    currentPageBackgroundColor: () => 'rgba(255, 255, 255, 1)',
    rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }),
  });

  const node = inspectorNodeForLocalObject(state.localObjects[0]);

  assert.equal(node.id, 'local-inspector:local-1');
  assert.equal(node.name, 'Frame One');
  assert.equal(node.type, 'FRAME');
  assert.equal(node.kind, 'frame');
  assert.equal(node.x, 10);
  assert.equal(node.y, 20);
  assert.equal(node.width, 100);
  assert.equal(node.height, 120);
  assert.equal(node.fills.length, 1);
  assert.equal(node.name, state.localObjects[0].label);
  assert.equal(localObjectKindLabel('rectangle'), 'Rectangle');
});

test('local Pen inspector data preserves the shared Stroke controls', () => {
  const pageById = new Map([['page-a', { id: 'page-a', type: 'PAGE' }]]);
  const { inspectorNodeForLocalObject } = createLocalObjectRecordUtils({
    state: { localObjects: [] },
    pageById,
    sanitizeLocalObjectParentId: () => null,
    currentPage: () => pageById.get('page-a'),
    worldRectForItem: () => ({ x: 0, y: 0, width: 24, height: 1 }),
    currentPageBackgroundColor: () => '#FFFFFF',
    rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }),
  });
  const node = inspectorNodeForLocalObject({
    id: 'pen-a',
    pageId: 'page-a',
    kind: 'pen',
    points: [{ x: 0, y: 0 }, { x: 24, y: 0 }],
    strokeCap: 'NONE',
    strokeStartCap: 'NONE',
    strokeEndCap: 'ARROW_LINES',
    strokeJoin: 'ROUND',
    strokeDashCap: 'SQUARE',
    strokeStyleMode: 'DASHED',
    strokeWidthProfile: 'TAPER',
    strokeWidthProfileFlipped: true,
    miterLimit: 6,
    dashPattern: [2, 4],
    strokeType: 'DYNAMIC',
    strokeDynamicFrequency: 81,
    strokeDynamicWiggle: 17,
    strokeDynamicSmoothen: 64,
    strokeBrush: 'Drone',
    strokeBrushDirection: 'REVERSE',
    strokeBrushGap: 51,
    strokeBrushWiggle: 6,
    strokeBrushSizeJitter: 65,
    strokeBrushAngularJitter: 180,
    strokeBrushRotation: 12,
  });

  assert.equal(node.strokeCap, 'NONE');
  assert.equal(node.strokeStartCap, 'NONE');
  assert.equal(node.strokeEndCap, 'ARROW_LINES');
  assert.equal(node.strokeJoin, 'ROUND');
  assert.equal(node.strokeDashCap, 'SQUARE');
  assert.equal(node.strokeStyleMode, 'DASHED');
  assert.equal(node.strokeWidthProfile, 'TAPER');
  assert.equal(node.strokeWidthProfileFlipped, true);
  assert.equal(node.miterLimit, 6);
  assert.deepEqual(node.dashPattern, [2, 4]);
  assert.equal(node.strokeType, 'DYNAMIC');
  assert.equal(node.strokeDynamicFrequency, 81);
  assert.equal(node.strokeDynamicWiggle, 17);
  assert.equal(node.strokeDynamicSmoothen, 64);
  assert.equal(node.strokeBrush, 'Drone');
  assert.equal(node.strokeBrushDirection, 'REVERSE');
  assert.equal(node.strokeBrushGap, 51);
  assert.equal(node.strokeBrushWiggle, 6);
  assert.equal(node.strokeBrushSizeJitter, 65);
  assert.equal(node.strokeBrushAngularJitter, 180);
  assert.equal(node.strokeBrushRotation, 12);
});

test('legacy Draw Brush records reopen as their exact Brush preset', () => {
  const pageById = new Map([['page-a', { id: 'page-a', type: 'PAGE' }]]);
  const { inspectorNodeForLocalObject } = createLocalObjectRecordUtils({
    state: { localObjects: [] },
    pageById,
    sanitizeLocalObjectParentId: () => null,
    currentPage: () => pageById.get('page-a'),
    worldRectForItem: () => ({ x: 0, y: 0, width: 24, height: 12 }),
    currentPageBackgroundColor: () => '#FFFFFF',
    rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }),
  });
  const node = inspectorNodeForLocalObject({
    id: 'brush-a',
    pageId: 'page-a',
    kind: 'pen',
    drawTool: 'brush',
    brushPreset: 'bubblegum',
    points: [{ x: 0, y: 0 }, { x: 24, y: 12 }],
  });

  assert.equal(node.strokeType, 'BRUSH');
  assert.equal(node.strokeBrush, 'Bubblegum');
});

test('nextLocalObjectLabel increments by page and kind', () => {
  const pageById = new Map([['page-a', { id: 'page-a', type: 'PAGE', backgroundColor: 'rgb(255, 255, 255)' }]]);
  const { nextLocalObjectLabel } = createLocalObjectRecordUtils({
    state: {
      localObjects: [
        { id: 'a', pageId: 'page-a', kind: 'rectangle' },
        { id: 'b', pageId: 'page-a', kind: 'rectangle' },
        { id: 'c', pageId: 'page-a', kind: 'frame' },
      ],
    },
    pageById,
    sanitizeLocalObjectParentId: () => null,
    currentPage: () => pageById.get('page-a'),
    worldRectForItem: () => null,
    currentPageBackgroundColor: () => 'rgba(255, 255, 255, 1)',
    rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }),
  });

  assert.equal(nextLocalObjectLabel('rectangle', 'page-a'), 'Rectangle 3');
  assert.equal(nextLocalObjectLabel('frame', 'page-a'), 'Frame 2');
  assert.equal(nextLocalObjectLabel('line', 'missing'), 'Line 1');
});

test('new and legacy local frames normalize to the live Figma clip-content default', () => {
  const page = { id: 'page-a', type: 'PAGE', backgroundColor: '#FFFFFF' };
  const { localObjectDefaultsForKind, normalizeLocalObjectRecord } = createLocalObjectRecordUtils({
    state: { localObjects: [] },
    pageById: new Map([[page.id, page]]),
    sanitizeLocalObjectParentId: () => null,
    currentPage: () => page,
    worldRectForItem: () => null,
    currentPageBackgroundColor: () => '#FFFFFF',
    rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }),
  });

  const frameDefaults = localObjectDefaultsForKind('frame', page);
  const sectionDefaults = localObjectDefaultsForKind('section', page);
  assert.equal(frameDefaults.clipsContent, true);
  assert.equal(frameDefaults.fills[0]?.color, '#FFFFFF');
  assert.equal(sectionDefaults.strokes[0]?.color, '#FFFFFF');
  assert.equal(sectionDefaults.strokes[0]?.opacity, 0.1);
  assert.equal(normalizeLocalObjectRecord({ id: 'frame', pageId: page.id, kind: 'frame' }).clipsContent, true);
  assert.equal(normalizeLocalObjectRecord({ id: 'unclipped', pageId: page.id, kind: 'frame', clipsContent: false }).clipsContent, false);
});

test('normalizeLocalObjectRecord applies defaults and clamps values', () => {
  const pageById = new Map([['page-a', { id: 'page-a', type: 'PAGE', backgroundColor: 'rgb(255, 255, 255)' }]]);
  const { normalizeLocalObjectRecord } = createLocalObjectRecordUtils({
    state: { localObjects: [] },
    pageById,
    sanitizeLocalObjectParentId: () => null,
    currentPage: () => pageById.get('page-a'),
    worldRectForItem: () => null,
    currentPageBackgroundColor: () => 'rgba(0, 0, 0, 1)',
    rgbaParts: () => ({ r: 0, g: 0, b: 0, a: 1 }),
  });

  const normalized = normalizeLocalObjectRecord({
    id: 'local-1',
    pageId: 'page-a',
    kind: 'text',
    fontSize: 0,
    lineHeightPx: 0,
    fontWeight: 50,
    fills: null,
    cornerRadius: -3,
    pointCount: 1,
    innerRatio: 2,
  });

  assert.equal(normalized?.id, 'local-1');
  assert.equal(normalized.kind, 'text');
  assert.equal(normalized.type, 'TEXT');
  assert.equal(normalized.fills.length, 1);
  assert.equal(normalized.fontSize >= 1, true);
  assert.equal(normalized.lineHeightPx >= normalized.fontSize, true);
  assert.equal(normalized.fontWeight >= 100, true);
  assert.equal(normalized.textAutoResize, 'WIDTH_AND_HEIGHT');
});

test('local Text normalization canonicalizes sizing modes and preserves fixed axes', () => {
  const pageById = new Map([['page-a', { id: 'page-a', type: 'PAGE' }]]);
  const { normalizeLocalObjectRecord } = createLocalObjectRecordUtils({
    state: { localObjects: [] },
    pageById,
    sanitizeLocalObjectParentId: () => null,
    currentPage: () => pageById.get('page-a'),
    worldRectForItem: () => null,
    currentPageBackgroundColor: () => '#FFFFFF',
    rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }),
  });

  const autoHeight = normalizeLocalObjectRecord({
    id: 'height', pageId: 'page-a', kind: 'text', textAutoResize: 'AUTO_HEIGHT',
    width: 180, height: 42, fontSize: 16, lineHeightPx: 24,
  });
  const fixed = normalizeLocalObjectRecord({
    id: 'fixed', pageId: 'page-a', kind: 'text', textAutoResize: 'NONE',
    width: 240, height: 80,
  });

  assert.equal(autoHeight.textAutoResize, 'HEIGHT');
  assert.equal(autoHeight.width, 180);
  assert.equal(autoHeight.height, 42);
  assert.equal(fixed.textAutoResize, 'NONE');
  assert.equal(fixed.width, 240);
  assert.equal(fixed.height, 80);
});

test('local text inspector data exposes the complete editable Typography record', () => {
  const pageById = new Map([['page-a', { id: 'page-a', type: 'PAGE' }]]);
  const { normalizeLocalObjectRecord, inspectorNodeForLocalObject } = createLocalObjectRecordUtils({
    state: { localObjects: [] },
    pageById,
    sanitizeLocalObjectParentId: () => null,
    currentPage: () => pageById.get('page-a'),
    worldRectForItem: (item) => ({ x: item.x, y: item.y, width: item.width, height: item.height }),
    currentPageBackgroundColor: () => '#FFFFFF',
    rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }),
  });
  const record = normalizeLocalObjectRecord({
    id: 'text-a', pageId: 'page-a', kind: 'text', x: 10, y: 20, width: 100, height: 40,
    fontFamily: 'Inter', fontStyle: 'Semi Bold', fontWeight: 600, fontSize: 20,
    lineHeight: 125, lineHeightUnit: 'PERCENT', lineHeightPercent: 125,
    letterSpacing: -0.25, letterSpacingUnit: 'PIXELS', textAlignHorizontal: 'CENTER',
    textAlignVertical: 'BOTTOM', textCase: 'TITLE',
    textAutoResize: 'NONE',
  });
  const inspectorNode = inspectorNodeForLocalObject(record);
  assert.equal(inspectorNode.fontStyle, 'Semi Bold');
  assert.equal(inspectorNode.fontWeight, 600);
  assert.equal(inspectorNode.fontSize, 20);
  assert.equal(inspectorNode.lineHeight, 125);
  assert.equal(inspectorNode.lineHeightPx, 25);
  assert.equal(inspectorNode.lineHeightPercent, 125);
  assert.equal(inspectorNode.letterSpacing, -0.25);
  assert.equal(inspectorNode.textAlignHorizontal, 'CENTER');
  assert.equal(inspectorNode.textAlignVertical, 'BOTTOM');
  assert.equal(inspectorNode.textCase, 'TITLE');
  assert.equal(inspectorNode.textAutoResize, 'NONE');
  assert.equal(inspectorNode.width, 100);
  assert.equal(inspectorNode.height, 40);
});

test('local text inspector data preserves its autosize metric baseline', () => {
  const pageById = new Map([['page-a', { id: 'page-a', type: 'PAGE' }]]);
  const { inspectorNodeForLocalObject } = createLocalObjectRecordUtils({
    state: { localObjects: [] },
    pageById,
    sanitizeLocalObjectParentId: () => null,
    currentPage: () => pageById.get('page-a'),
    worldRectForItem: (item) => ({ x: item.x, y: item.y, width: item.width, height: item.height }),
    currentPageBackgroundColor: () => '#FFFFFF',
    rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }),
  });
  const baseline = { sourceText: 'Add', sourceWidth: 40, sourceLineWidth: 39.88 };
  const node = inspectorNodeForLocalObject({
    id: 'text-baseline',
    pageId: 'page-a',
    kind: 'text',
    x: 0,
    y: 0,
    width: 40,
    height: 22,
    text: 'Add test',
    textMetricBaseline: baseline,
  });
  assert.deepEqual(node.textMetricBaseline, baseline);
  assert.notEqual(node.textMetricBaseline, baseline);
});

test('local inspector data preserves shared appearance, effects, and individual radii', () => {
  const pageById = new Map([['page', { id: 'page', type: 'PAGE', backgroundColor: '#ffffff' }]]);
  const { inspectorNodeForLocalObject } = createLocalObjectRecordUtils({
    state: { localObjects: [] },
    pageById,
    sanitizeLocalObjectParentId: () => null,
    currentPage: () => pageById.get('page'),
    worldRectForItem: (item) => ({ x: item.x, y: item.y, width: item.width, height: item.height }),
    currentPageBackgroundColor: () => '#ffffff',
    rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }),
  });
  const effects = [{ type: 'DROP_SHADOW', radius: 8, color: '#00000040' }];
  const cornerRadii = { topLeft: 2, topRight: 4, bottomRight: 6, bottomLeft: 8 };
  const node = inspectorNodeForLocalObject({
    id: 'local-appearance',
    pageId: 'page',
    kind: 'rectangle',
    x: 10,
    y: 20,
    width: 100,
    height: 50,
    blendMode: 'MULTIPLY',
    effects,
    cornerRadii,
  });

  assert.equal(node.blendMode, 'MULTIPLY');
  assert.deepEqual(node.effects, effects);
  assert.notEqual(node.effects, effects);
  assert.deepEqual(node.cornerRadii, cornerRadii);
  assert.notEqual(node.cornerRadii, cornerRadii);
});

test('local frame inspector data roundtrips complete Auto Layout state', () => {
  const pageById = new Map([['page-a', { id: 'page-a', type: 'PAGE' }]]);
  const { normalizeLocalObjectRecord, inspectorNodeForLocalObject } = createLocalObjectRecordUtils({
    state: { localObjects: [] },
    pageById,
    sanitizeLocalObjectParentId: () => null,
    currentPage: () => pageById.get('page-a'),
    worldRectForItem: (item) => ({ x: item.x, y: item.y, width: item.width, height: item.height }),
    currentPageBackgroundColor: () => '#FFFFFF',
    rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }),
  });
  const record = normalizeLocalObjectRecord({
    id: 'frame-a', pageId: 'page-a', kind: 'frame', x: 10, y: 20, width: 240, height: 120,
    layoutMode: 'HORIZONTAL', layoutWrap: 'WRAP',
    layoutAlign: 'STRETCH', layoutGrow: 1, layoutPositioning: 'ABSOLUTE',
    gridColumnCount: 2, gridRowCount: 3, gridAutoPosition: true, gridItemsPositioning: 'ROW_AUTO_FLOW',
    gridColumnSpan: 2, gridRowSpan: 3, gridColumnAnchorIndex: 0, gridRowAnchorIndex: 1,
    gridChildHorizontalAlign: 'CENTER', gridChildVerticalAlign: 'MAX',
    primaryAxisAlignItems: 'SPACE_BETWEEN', counterAxisAlignItems: 'CENTER',
    primaryAxisSizingMode: 'FIXED', counterAxisSizingMode: 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE',
    itemSpacing: 12, primaryAxisSpacing: 12, counterAxisSpacing: 8,
    paddingLeft: 24, paddingRight: 24, paddingTop: 16, paddingBottom: 16,
    layoutStrokesIncluded: true, itemReverseZIndex: true,
    layoutAlignTextBaseline: true, clipsContent: true,
  });
  const node = inspectorNodeForLocalObject(record);

  assert.equal(node.layoutMode, 'HORIZONTAL');
  assert.equal(node.layoutWrap, 'WRAP');
  assert.equal(node.layoutAlign, 'STRETCH');
  assert.equal(node.layoutGrow, 1);
  assert.equal(node.layoutPositioning, 'ABSOLUTE');
  assert.equal(node.gridColumnCount, 2);
  assert.equal(node.gridRowCount, 3);
  assert.equal(node.gridAutoPosition, true);
  assert.equal(node.gridItemsPositioning, 'ROW_AUTO_FLOW');
  assert.equal(node.gridColumnSpan, 2);
  assert.equal(node.gridRowSpan, 3);
  assert.equal(node.gridColumnAnchorIndex, 0);
  assert.equal(node.gridRowAnchorIndex, 1);
  assert.equal(node.gridChildHorizontalAlign, 'CENTER');
  assert.equal(node.gridChildVerticalAlign, 'MAX');
  assert.equal(node.primaryAxisAlignItems, 'SPACE_BETWEEN');
  assert.equal(node.counterAxisAlignItems, 'CENTER');
  assert.equal(node.counterAxisSizingMode, 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE');
  assert.equal(node.itemSpacing, 12);
  assert.equal(node.counterAxisSpacing, 8);
  assert.deepEqual(
    [node.paddingLeft, node.paddingRight, node.paddingTop, node.paddingBottom],
    [24, 24, 16, 16],
  );
  assert.equal(node.layoutStrokesIncluded, true);
  assert.equal(node.itemReverseZIndex, true);
  assert.equal(node.layoutAlignTextBaseline, true);
  assert.equal(node.clipsContent, true);
});

test('text fill defaults track local ink color', () => {
  const pageById = new Map([
    ['dark', { id: 'dark', type: 'PAGE', backgroundColor: 'rgb(0, 0, 0)' }],
    ['light', { id: 'light', type: 'PAGE', backgroundColor: 'rgb(255, 255, 255)' }],
  ]);
  const {
    localDefaultInkColor: lightInkColor,
    localTextDefaultFillColor: lightTextDefaultFillColor,
    localTextDefaultFills: lightTextDefaultFills,
  } = createLocalObjectRecordUtils({
    state: { localObjects: [] },
    pageById,
    sanitizeLocalObjectParentId: () => null,
    currentPage: () => pageById.get('light'),
    worldRectForItem: () => null,
    currentPageBackgroundColor: () => 'rgb(255, 255, 255)',
    rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }),
  });
  const {
    localDefaultInkColor: darkInkColor,
    localTextDefaultFillColor: darkTextDefaultFill,
    localTextDefaultFills: darkTextDefaultFills,
  } = createLocalObjectRecordUtils({
    state: { localObjects: [] },
    pageById,
    sanitizeLocalObjectParentId: () => null,
    currentPage: () => pageById.get('dark'),
    worldRectForItem: () => null,
    currentPageBackgroundColor: () => 'rgb(0, 0, 0)',
    rgbaParts: () => ({ r: 0, g: 0, b: 0, a: 1 }),
  });

  const lightInk = lightInkColor(pageById.get('light'));
  const darkInk = darkInkColor(pageById.get('dark'));
  assert.equal(typeof lightInk, 'string');
  assert.equal(typeof darkInk, 'string');
  assert.notEqual(lightInk, darkInk);
  assert.equal(lightTextDefaultFillColor(pageById.get('light')), lightInk);
  assert.equal(darkTextDefaultFill(pageById.get('dark')), darkInk);
  assert.equal(Array.isArray(lightTextDefaultFills(pageById.get('light'))), true);
  assert.equal(Array.isArray(darkTextDefaultFills(pageById.get('dark'))), true);
  assert.equal(lightTextDefaultFills(pageById.get('light'))[0].color, '#1F1F1F');
  assert.equal(darkTextDefaultFills(pageById.get('dark'))[0].color, '#FFFFFF');
});

test('line defaults adapt their one-pixel center stroke to the page ink', () => {
  const pageById = new Map([
    ['dark', { id: 'dark', type: 'PAGE' }],
    ['light', { id: 'light', type: 'PAGE' }],
  ]);
  const createUtils = (pageId, rgba) => createLocalObjectRecordUtils({
    state: { localObjects: [] },
    pageById,
    sanitizeLocalObjectParentId: () => null,
    currentPage: () => pageById.get(pageId),
    worldRectForItem: () => null,
    currentPageBackgroundColor: () => pageId === 'dark' ? '#444444' : '#FFFFFF',
    rgbaParts: () => rgba,
  });

  const darkPageLine = createUtils('dark', { r: 68, g: 68, b: 68, a: 1 })
    .localObjectDefaultsForKind('line', pageById.get('dark'));
  const lightPageLine = createUtils('light', { r: 255, g: 255, b: 255, a: 1 })
    .localObjectDefaultsForKind('line', pageById.get('light'));

  assert.equal(darkPageLine.strokes[0].color, '#FFFFFF');
  assert.equal(lightPageLine.strokes[0].color, '#1F1F1F');
  assert.equal(darkPageLine.strokeWeight, 1);
  assert.equal(darkPageLine.strokeAlign, 'CENTER');
  assert.deepEqual(darkPageLine.fills, []);
});

test('adaptive line ink prefers white for the Cover pink over a light page fallback', () => {
  const rgbaParts = (color) => color === '#F0085F'
    ? { r: 240, g: 8, b: 95, a: 1 }
    : { r: 255, g: 255, b: 255, a: 1 };

  assert.equal(adaptiveInkColorForBackground('#FFFFFF', rgbaParts), '#1F1F1F');
  assert.equal(adaptiveInkColorForBackground('#F0085F', rgbaParts), '#FFFFFF');
});

test('adaptive line ink uses the darkest visible Cover gradient stop', () => {
  const colors = {
    'rgba(255,119,143,1)': { r: 255, g: 119, b: 143, a: 1 },
    'rgba(254,68,101,1)': { r: 254, g: 68, b: 101, a: 1 },
  };
  const rgbaParts = (color) => colors[color] || { r: 255, g: 255, b: 255, a: 1 };

  assert.equal(
    adaptiveInkColorForBackgrounds(Object.keys(colors), rgbaParts),
    '#FFFFFF',
  );
});
