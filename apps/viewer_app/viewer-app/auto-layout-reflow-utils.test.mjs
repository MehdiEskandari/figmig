import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  computeAutoLayoutReflow,
  materializeInferredHugSizingForReflow,
  resolveAutoLayoutSpec,
} from './auto-layout-reflow-utils.js';
import { createSceneHierarchyModel, sceneNodeKey } from './scene-hierarchy-model.js';

function reflow(records, children, rootKey = 'frame') {
  const result = computeAutoLayoutReflow({
    rootKey,
    rootDraft: records.get(rootKey),
    getRecord: (key) => records.get(key),
    getChildKeys: (key) => children.get(key) || [],
    resolveLayout: (record) => record,
  });
  return Object.fromEntries(result.drafts);
}

test('resolves legacy aliases into one canonical layout spec', () => {
  assert.deepEqual(resolveAutoLayoutSpec({
    stackMode: 'WRAP',
    stackPrimaryAlignItems: 'CENTER',
    stackCounterAlignItems: 'MAX',
    primaryAxisSpacing: 12,
    counterAxisSpacing: 8,
    padding: 4,
    primaryAxisSizingMode: 'FIXED',
    counterAxisSizingMode: 'HUG_CONTENTS',
  }), {
    mode: 'HORIZONTAL', wrap: true, grid: false,
    gridColumnCount: 1, gridRowCount: null, gridAutoPosition: true,
    gridColumnTrackSize: null, gridRowTrackSize: null,
    widthSizing: 'FIXED', heightSizing: 'HUG',
    primaryAlign: 'CENTER', counterAlign: 'MAX', alignContent: 'MIN',
    strokesIncluded: false, textBaseline: false,
    itemSpacing: 12, counterSpacing: 8,
    padding: { left: 4, right: 4, top: 4, bottom: 4 },
  });
});

test('an unchanged inferred-Hug axis stays Hug across an inspector reflow', () => {
  const source = {
    id: 'notifications',
    width: 373,
    height: 214,
    layoutMode: 'VERTICAL',
    primaryAxisSizingMode: 'FIXED',
    counterAxisSizingMode: 'FIXED',
    itemSpacing: 16,
  };
  const gapDraft = materializeInferredHugSizingForReflow(
    source,
    { ...source, itemSpacing: 20 },
    { width: true, height: true },
  );

  assert.equal(gapDraft.layoutSizingHorizontal, 'HUG');
  assert.equal(gapDraft.layoutSizingVertical, 'HUG');

  const records = new Map([
    ['notifications', gapDraft],
    ['notification', {
      id: 'notification',
      parentId: 'notifications',
      x: 0,
      y: 0,
      width: 373,
      height: 66,
    }],
    ['menu', {
      id: 'menu',
      parentId: 'notifications',
      x: 64.5,
      y: 82,
      width: 244,
      height: 132,
    }],
  ]);
  const drafts = reflow(records, new Map([
    ['notifications', ['notification', 'menu']],
  ]), 'notifications');

  assert.deepEqual(
    [drafts.notifications.width, drafts.notifications.height, drafts.menu.y],
    [373, 218, 86],
  );
});

test('an explicit sizing edit wins over inferred-Hug materialization', () => {
  const source = {
    layoutMode: 'VERTICAL',
    layoutSizingVertical: '',
  };
  const draft = materializeInferredHugSizingForReflow(
    source,
    { ...source, layoutSizingVertical: 'FIXED' },
    { height: true },
  );

  assert.equal(draft.layoutSizingVertical, 'FIXED');
});

test('legacy SPACE_EVENLY alignment distributes children like Figma space-between', () => {
  const records = new Map([
    ['frame', {
      id: 'frame', x: 0, y: 0, width: 170, height: 56,
      layoutMode: 'HORIZONTAL', layoutSizingHorizontal: 'FIXED', layoutSizingVertical: 'FIXED',
      primaryAxisAlignItems: 'SPACE_EVENLY', itemSpacing: 10,
      paddingLeft: 16, paddingRight: 16,
    }],
    ['add', { id: 'add', parentId: 'frame', x: 16, y: 0, width: 40, height: 22 }],
    ['total', { id: 'total', parentId: 'frame', x: 66, y: 0, width: 55, height: 24 }],
  ]);
  const drafts = reflow(records, new Map([['frame', ['add', 'total']]]));

  assert.deepEqual([drafts.add.x, drafts.total.x], [16, 99]);
});

test('fixed counter-axis center keeps symmetric oversized padding centered', () => {
  const records = new Map([
    ['frame', {
      id: 'frame', x: 700, y: 320, width: 170, height: 56,
      layoutMode: 'HORIZONTAL', layoutSizingHorizontal: 'FIXED', layoutSizingVertical: 'FIXED',
      primaryAxisAlignItems: 'MIN', counterAxisAlignItems: 'CENTER', itemSpacing: 12,
      paddingLeft: 16, paddingRight: 16, paddingTop: 56, paddingBottom: 56,
    }],
    ['add', { id: 'add', parentId: 'frame', x: 716, y: 337, width: 40, height: 22 }],
    ['total', { id: 'total', parentId: 'frame', x: 768, y: 336, width: 55, height: 24 }],
  ]);
  const drafts = reflow(records, new Map([['frame', ['add', 'total']]]));

  assert.deepEqual([drafts.add.x, drafts.add.y, drafts.total.x, drafts.total.y], [716, 337, 768, 336]);
});

test('included center and outside strokes occupy Hug space without changing content size', () => {
  const records = new Map([
    ['frame', {
      id: 'frame', x: 0, y: 0, width: 100, height: 20,
      layoutMode: 'HORIZONTAL', layoutSizingHorizontal: 'HUG', layoutSizingVertical: 'HUG',
      itemSpacing: 10, strokesIncludedInLayout: true,
    }],
    ['a', {
      id: 'a', parentId: 'frame', x: 0, y: 0, width: 20, height: 10,
      strokes: [{ type: 'SOLID' }], strokeWeight: 2, strokeAlign: 'CENTER',
    }],
    ['b', {
      id: 'b', parentId: 'frame', x: 0, y: 0, width: 30, height: 10,
      strokes: [{ type: 'SOLID' }], strokeWeight: 4, strokeAlign: 'OUTSIDE',
    }],
  ]);
  const drafts = reflow(records, new Map([['frame', ['a', 'b']]]));

  assert.equal(drafts.frame.width, 70);
  assert.equal(drafts.frame.height, 18);
  assert.deepEqual([drafts.a.x, drafts.a.y, drafts.a.width, drafts.a.height], [1, 1, 20, 10]);
  assert.deepEqual([drafts.b.x, drafts.b.y, drafts.b.width, drafts.b.height], [36, 4, 30, 10]);
});

test('excluded and inside strokes do not change Auto Layout occupancy', () => {
  const baseChild = {
    id: 'child', parentId: 'frame', x: 0, y: 0, width: 20, height: 10,
    strokes: [{ type: 'SOLID' }], strokeWeight: 8, strokeAlign: 'OUTSIDE',
  };
  const excluded = reflow(new Map([
    ['frame', { id: 'frame', x: 0, y: 0, width: 1, height: 1, layoutMode: 'HORIZONTAL', layoutSizingHorizontal: 'HUG', layoutSizingVertical: 'HUG' }],
    ['child', baseChild],
  ]), new Map([['frame', ['child']]]));
  const inside = reflow(new Map([
    ['frame', { id: 'frame', x: 0, y: 0, width: 1, height: 1, layoutMode: 'HORIZONTAL', layoutSizingHorizontal: 'HUG', layoutSizingVertical: 'HUG', layoutStrokesIncluded: true }],
    ['child', { ...baseChild, strokeAlign: 'INSIDE' }],
  ]), new Map([['frame', ['child']]]));

  assert.deepEqual([excluded.frame.width, excluded.frame.height, excluded.child.x, excluded.child.y], [20, 10, 0, 0]);
  assert.deepEqual([inside.frame.width, inside.frame.height, inside.child.x, inside.child.y], [20, 10, 0, 0]);
});

test('Fill allocates occupied stroke size and writes the remaining content box', () => {
  const records = new Map([
    ['frame', {
      id: 'frame', x: 0, y: 0, width: 100, height: 30,
      layoutMode: 'HORIZONTAL', layoutSizingHorizontal: 'FIXED', layoutSizingVertical: 'FIXED',
      strokesIncludedInLayout: true,
    }],
    ['child', {
      id: 'child', parentId: 'frame', x: 0, y: 0, width: 10, height: 10,
      layoutSizingHorizontal: 'FILL', layoutSizingVertical: 'FILL',
      strokes: [{ type: 'SOLID' }], strokeWeight: 4, strokeAlign: 'CENTER',
    }],
  ]);
  const drafts = reflow(records, new Map([['frame', ['child']]]));

  assert.deepEqual([drafts.child.x, drafts.child.y, drafts.child.width, drafts.child.height], [2, 2, 96, 26]);
});

test('individual outside stroke sides map onto vertical primary and counter axes', () => {
  const records = new Map([
    ['frame', {
      id: 'frame', x: 10, y: 20, width: 1, height: 1,
      layoutMode: 'VERTICAL', layoutSizingHorizontal: 'HUG', layoutSizingVertical: 'HUG',
      includeStrokesInLayout: true,
    }],
    ['child', {
      id: 'child', parentId: 'frame', x: 0, y: 0, width: 20, height: 10,
      strokes: [{ type: 'SOLID' }], strokeWeight: 1, strokeAlign: 'OUTSIDE',
      strokeTopWeight: 2, strokeRightWeight: 3, strokeBottomWeight: 4, strokeLeftWeight: 5,
    }],
  ]);
  const drafts = reflow(records, new Map([['frame', ['child']]]));

  assert.deepEqual([drafts.frame.width, drafts.frame.height], [28, 16]);
  assert.deepEqual([drafts.child.x, drafts.child.y], [15, 22]);
});

test('included centered butt-cap line contributes only perpendicular stroke occupancy', () => {
  const records = new Map([
    ['frame', {
      id: 'frame', x: 0, y: 0, width: 1, height: 1,
      layoutMode: 'VERTICAL', layoutSizingHorizontal: 'HUG', layoutSizingVertical: 'HUG',
      layoutStrokesIncluded: true,
    }],
    ['line', {
      id: 'line', type: 'LINE', parentId: 'frame', x: 0, y: 0, width: 100, height: 0,
      strokes: [{ type: 'SOLID' }], strokeWeight: 1, strokeAlign: 'CENTER', strokeCap: 'NONE',
    }],
  ]);
  const drafts = reflow(records, new Map([['frame', ['line']]]));

  assert.deepEqual([drafts.frame.width, drafts.frame.height], [100, 1]);
  assert.deepEqual([drafts.line.x, drafts.line.y, drafts.line.width, drafts.line.height], [0, 0.5, 100, 0]);
});

test('Primitive Colors stroke toggles preserve its zero-height divider and exact Hug geometry', () => {
  const records = new Map([
    ['frame', {
      id: 'frame', x: -1160, y: -672, width: 1260, height: 948,
      layoutMode: 'VERTICAL', layoutSizingHorizontal: 'HUG', layoutSizingVertical: 'HUG',
      itemSpacing: 30, paddingTop: 40, paddingRight: 40, paddingBottom: 40, paddingLeft: 40,
    }],
    ['title', { id: 'title', parentId: 'frame', x: -1120, y: -632, width: 273, height: 91 }],
    ['divider', {
      id: 'divider', type: 'LINE', parentId: 'frame', x: -1120, y: -511, width: 1180, height: 0,
      layoutAlign: 'STRETCH', strokes: [{ type: 'SOLID' }], strokeWeight: 1,
      strokeAlign: 'CENTER', strokeCap: 'NONE',
    }],
    ['content', { id: 'content', parentId: 'frame', x: -1120, y: -481, width: 1180, height: 717 }],
  ]);
  const children = new Map([['frame', ['title', 'divider', 'content']]]);
  const apply = (rootDraft) => {
    records.set('frame', rootDraft);
    const drafts = reflow(records, children);
    Object.entries(drafts).forEach(([id, record]) => records.set(id, record));
    return drafts;
  };

  const included = apply({ ...records.get('frame'), layoutStrokesIncluded: true });
  assert.deepEqual([included.frame.width, included.frame.height], [1260, 949]);
  assert.deepEqual([included.divider.y, included.divider.width, included.divider.height], [-510.5, 1180, 0]);
  assert.equal(included.content.y, -480);

  const excluded = apply({
    ...records.get('frame'),
    layoutStrokesIncluded: false,
    strokesIncludedInLayout: false,
    includeStrokesInLayout: false,
  });
  assert.deepEqual([excluded.frame.width, excluded.frame.height], [1260, 948]);
  assert.deepEqual([excluded.divider.y, excluded.divider.width, excluded.divider.height], [-511, 1180, 0]);
  assert.equal(excluded.content.y, -481);
});

test('horizontal text baseline alignment moves smaller text without growing a fitting Hug row', () => {
  const records = new Map([
    ['frame', {
      id: 'frame', x: 0, y: 0, width: 302, height: 20,
      layoutMode: 'HORIZONTAL', layoutSizingHorizontal: 'FIXED', layoutSizingVertical: 'HUG',
      itemSpacing: 10, layoutAlignTextBaseline: true,
    }],
    ['title', {
      id: 'title', type: 'TEXT', parentId: 'frame', x: 0, y: 0, width: 238, height: 20,
      textLineBaselineY: 15.33,
    }],
    ['time', {
      id: 'time', type: 'TEXT', parentId: 'frame', x: 248, y: 0, width: 54, height: 18,
      textLineBaselineY: 13.62,
    }],
  ]);
  const children = new Map([['frame', ['title', 'time']]]);
  const enabled = reflow(records, children);

  assert.equal(enabled.frame.height, 20);
  assert.equal(enabled.title.y, 0);
  assert.equal(enabled.time.y, 1.71);
  assert.ok(Math.abs(
    (enabled.title.y + records.get('title').textLineBaselineY)
      - (enabled.time.y + records.get('time').textLineBaselineY)
  ) < 0.001);

  records.set('frame', { ...enabled.frame, layoutAlignTextBaseline: false, alignTextBaseline: false, textBaselineAlignment: 'DISABLED' });
  Object.entries(enabled).forEach(([id, record]) => {
    if (id !== 'frame') records.set(id, record);
  });
  const disabled = reflow(records, children);
  assert.deepEqual([disabled.title.y, disabled.time.y], [0, 0]);
});

test('horizontal baseline uses a non-text child bottom edge and grows a Hug row like Figma', () => {
  const records = new Map([
    ['frame', {
      id: 'frame', x: 864, y: -959, width: 195, height: 24,
      layoutMode: 'HORIZONTAL', layoutSizingHorizontal: 'HUG', layoutSizingVertical: 'HUG',
      itemSpacing: 13, layoutAlignTextBaseline: true,
    }],
    ['icon', {
      id: 'icon', type: 'INSTANCE', parentId: 'frame', x: 864, y: -959, width: 24, height: 24,
    }],
    ['label', {
      id: 'label', type: 'TEXT', parentId: 'frame', x: 901, y: -955, width: 158, height: 16,
      textLineBaselineY: 12.36,
    }],
  ]);
  const enabled = reflow(records, new Map([['frame', ['icon', 'label']]]));

  assert.equal(enabled.frame.height, 28);
  assert.equal(enabled.icon.y, -959);
  assert.equal(enabled.label.y, -947.36);
  assert.equal(
    enabled.icon.y + enabled.icon.height,
    enabled.label.y + records.get('label').textLineBaselineY,
  );
});

test('wraps horizontal children and grows a Hug counter axis', () => {
  const records = new Map([
    ['frame', { id: 'frame', x: 100, y: 200, width: 300, height: 141.62, layoutMode: 'HORIZONTAL', layoutWrap: 'WRAP', layoutSizingHorizontal: 'FIXED', layoutSizingVertical: 'HUG', itemSpacing: 12, counterAxisSpacing: 0, paddingLeft: 28, paddingRight: 28, paddingTop: 16, paddingBottom: 16 }],
    ['a', { id: 'a', parentId: 'frame', x: 128, y: 216, width: 95, height: 109.62 }],
    ['b', { id: 'b', parentId: 'frame', x: 235, y: 216, width: 200, height: 93 }],
  ]);
  const drafts = reflow(records, new Map([['frame', ['a', 'b']]]));
  assert.equal(drafts.frame.height, 234.62);
  assert.deepEqual([drafts.a.x, drafts.a.y], [128, 216]);
  assert.deepEqual([drafts.b.x, drafts.b.y], [128, 325.62]);
});

test('uses the primary gap as Figma automatic row gap when counter gap is unset', () => {
  const records = new Map([
    ['frame', { id: 'frame', x: 0, y: 0, width: 300, height: 100, layoutMode: 'HORIZONTAL', layoutWrap: 'WRAP', layoutSizingVertical: 'HUG', itemSpacing: 12, paddingLeft: 28, paddingRight: 28, paddingTop: 16, paddingBottom: 16 }],
    ['a', { id: 'a', parentId: 'frame', x: 0, y: 0, width: 95, height: 109.62 }],
    ['b', { id: 'b', parentId: 'frame', x: 0, y: 0, width: 200, height: 81 }],
  ]);
  const drafts = reflow(records, new Map([['frame', ['a', 'b']]]));
  assert.equal(drafts.frame.height, 234.62);
  assert.equal(drafts.b.y, 137.62);
});

test('Grid default 1 x Auto keeps one child per row even when both fit', () => {
  const records = new Map([
    ['frame', { id: 'frame', x: 0, y: 0, width: 300, height: 40, layoutMode: 'GRID', gridColumnCount: 1, layoutSizingVertical: 'HUG', itemSpacing: 12, counterAxisSpacing: 12 }],
    ['a', { id: 'a', parentId: 'frame', x: 0, y: 0, width: 40, height: 20 }],
    ['b', { id: 'b', parentId: 'frame', x: 0, y: 0, width: 40, height: 20 }],
  ]);
  const drafts = reflow(records, new Map([['frame', ['a', 'b']]]));
  assert.equal(drafts.frame.height, 52);
  assert.equal(drafts.b.y, 32);
});

test('Grid auto flow packs child spans in layer order and advances around occupied cells', () => {
  const records = new Map([
    ['frame', {
      id: 'frame', x: 0, y: 0, width: 320, height: 90,
      layoutMode: 'GRID', gridColumnCount: 3, gridItemsPositioning: 'ROW_AUTO_FLOW',
      itemSpacing: 10, counterAxisSpacing: 10,
      gridColumnTracks: Array.from({ length: 3 }, (_, index) => ({ id: `column-${index}`, mode: 'FIXED', value: 100 })),
      gridRowTracks: Array.from({ length: 2 }, (_, index) => ({ id: `row-${index}`, mode: 'FIXED', value: 40 })),
    }],
    ['wide', { id: 'wide', parentId: 'frame', x: 0, y: 0, width: 40, height: 20, gridColumnSpan: 2 }],
    ['tail', { id: 'tail', parentId: 'frame', x: 0, y: 0, width: 40, height: 20 }],
    ['next', { id: 'next', parentId: 'frame', x: 0, y: 0, width: 40, height: 20 }],
  ]);
  const result = computeAutoLayoutReflow({
    rootKey: 'frame',
    getRecord: (key) => records.get(key),
    getChildKeys: (key) => key === 'frame' ? ['wide', 'tail', 'next'] : [],
    resolveLayout: (record) => record,
  });

  assert.deepEqual(
    result.geometry.get('frame').grid.placements,
    [
      { key: 'wide', columnIndex: 0, rowIndex: 0, columnSpan: 2, rowSpan: 1 },
      { key: 'tail', columnIndex: 2, rowIndex: 0, columnSpan: 1, rowSpan: 1 },
      { key: 'next', columnIndex: 0, rowIndex: 1, columnSpan: 1, rowSpan: 1 },
    ],
  );
  assert.deepEqual(
    [result.drafts.get('wide').x, result.drafts.get('tail').x, result.drafts.get('next').x, result.drafts.get('next').y],
    [0, 220, 0, 50],
  );
});

test('Grid auto flow uses child order as the editable placement order', () => {
  const records = new Map([
    ['frame', {
      id: 'frame', x: 0, y: 0, width: 210, height: 40,
      layoutMode: 'GRID', gridColumnCount: 2, gridAutoPosition: true, itemSpacing: 10,
      gridColumnTracks: Array.from({ length: 2 }, (_, index) => ({ id: `column-${index}`, mode: 'FIXED', value: 100 })),
      gridRowTracks: [{ id: 'row', mode: 'FIXED', value: 40 }],
    }],
    ['a', { id: 'a', parentId: 'frame', x: 0, y: 0, width: 40, height: 20 }],
    ['b', { id: 'b', parentId: 'frame', x: 0, y: 0, width: 40, height: 20 }],
  ]);
  const reordered = reflow(records, new Map([['frame', ['b', 'a']]]));

  assert.deepEqual([reordered.b.x, reordered.a.x], [0, 110]);
});

test('Grid manual positioning honors decoded zero-based anchors and row spans', () => {
  const records = new Map([
    ['frame', {
      id: 'frame', x: 0, y: 0, width: 320, height: 90,
      layoutMode: 'GRID', gridColumnCount: 3, gridItemsPositioning: 'MANUAL',
      itemSpacing: 10, counterAxisSpacing: 10,
      gridColumnTracks: Array.from({ length: 3 }, (_, index) => ({ id: `column-${index}`, mode: 'FIXED', value: 100 })),
      gridRowTracks: Array.from({ length: 2 }, (_, index) => ({ id: `row-${index}`, mode: 'FIXED', value: 40 })),
    }],
    ['anchored', {
      id: 'anchored', parentId: 'frame', x: 0, y: 0, width: 40, height: 20,
      gridColumnAnchorIndex: 2, gridRowAnchorIndex: 0, gridRowSpan: 2,
    }],
    ['origin', {
      id: 'origin', parentId: 'frame', x: 0, y: 0, width: 40, height: 20,
      gridColumnAnchorIndex: 0, gridRowAnchorIndex: 0,
    }],
  ]);
  const result = computeAutoLayoutReflow({
    rootKey: 'frame',
    getRecord: (key) => records.get(key),
    getChildKeys: (key) => key === 'frame' ? ['anchored', 'origin'] : [],
    resolveLayout: (record) => record,
  });

  assert.deepEqual([result.drafts.get('anchored').x, result.drafts.get('anchored').y], [220, 0]);
  assert.deepEqual(result.geometry.get('frame').grid.placements[0], {
    key: 'anchored', columnIndex: 2, rowIndex: 0, columnSpan: 1, rowSpan: 2,
  });
});

test('explicit Grid dimensions preserve track sizes on Hug axes', () => {
  const records = new Map([
    ['root', {
      id: 'root', x: 0, y: 0, width: 482, height: 141.62,
      layoutMode: 'GRID', layoutWrap: 'WRAP', gridColumnCount: 4, gridRowCount: 2,
      gridColumnTrackSize: 207, gridRowTrackSize: 109.615,
      layoutSizingHorizontal: 'HUG', layoutSizingVertical: 'HUG',
      itemSpacing: 12, counterAxisSpacing: 12,
      paddingLeft: 28, paddingRight: 28, paddingTop: 16, paddingBottom: 16,
    }],
    ['a', { id: 'a', parentId: 'root', x: 28, y: 16, width: 207, height: 109.615 }],
    ['b', { id: 'b', parentId: 'root', x: 247, y: 16, width: 207, height: 109.615 }],
  ]);
  const result = computeAutoLayoutReflow({
    rootKey: 'root',
    getRecord: (key) => records.get(key),
    getChildKeys: (key) => key === 'root' ? ['a', 'b'] : [],
    resolveLayout: resolveAutoLayoutSpec,
  });
  assert.equal(result.drafts.get('root').width, 920);
  assert.equal(result.drafts.get('root').height, 263.23);
});

test('uneven inferred Fill tracks preserve the exact six-child Hug row when entering Grid', () => {
  const widths = [274, 507, 480, 549, 561, 570];
  const heights = [316, 341, 531, 892, 875, 1641];
  const records = new Map([
    ['frame', {
      id: '839:9838',
      x: 2434,
      y: 400,
      width: 3261,
      height: 1641,
      layoutMode: 'GRID',
      layoutWrap: 'WRAP',
      gridColumnCount: 6,
      gridRowCount: null,
      gridColumnTracks: widths.map((resolvedSize, index) => ({
        id: `grid-column-${index + 1}`,
        axis: 'column',
        mode: 'FILL',
        value: 1,
        resolvedSize,
      })),
      gridRowTracks: [{
        id: 'grid-row-1',
        axis: 'row',
        mode: 'FILL',
        value: 1,
        resolvedSize: 1641,
      }],
      layoutSizingHorizontal: 'HUG',
      layoutSizingVertical: 'HUG',
      itemSpacing: 64,
      counterAxisSpacing: 64,
    }],
    ...widths.map((width, index) => [`child-${index}`, {
      id: `child-${index}`,
      parentId: '839:9838',
      x: 2434 + widths.slice(0, index).reduce((sum, value) => sum + value, 0) + (64 * index),
      y: 400,
      width,
      height: heights[index],
    }]),
  ]);
  const result = computeAutoLayoutReflow({
    rootKey: 'frame',
    getRecord: (key) => records.get(key),
    getChildKeys: (key) => key === 'frame' ? widths.map((_, index) => `child-${index}`) : [],
    resolveLayout: (record) => record,
  });

  assert.equal(result.drafts.get('frame').width, 3261);
  assert.equal(result.drafts.get('frame').height, 1641);
  assert.deepEqual(result.geometry.get('frame').grid.columnSizes, widths);
  widths.forEach((width, index) => {
    const child = result.drafts.get(`child-${index}`);
    assert.equal(child.width, width);
    assert.equal(child.x, records.get(`child-${index}`).x);
  });
});

test('explicit Grid rows do not persist implicit overflow rows into the inspector model', () => {
  const records = new Map([
    ['frame', {
      id: 'frame', x: 0, y: 0, width: 100, height: 80,
      layoutMode: 'GRID', gridColumnCount: 1, gridRowCount: 1,
      gridColumnTracks: [{ id: 'column', mode: 'FILL', value: 1, resolvedSize: 100 }],
      gridRowTracks: [{ id: 'row', mode: 'FILL', value: 1, resolvedSize: 80 }],
    }],
    ['a', { id: 'a', parentId: 'frame', x: 0, y: 0, width: 40, height: 20 }],
    ['b', { id: 'b', parentId: 'frame', x: 0, y: 0, width: 40, height: 20 }],
  ]);
  const result = computeAutoLayoutReflow({
    rootKey: 'frame',
    getRecord: (key) => records.get(key),
    getChildKeys: (key) => key === 'frame' ? ['a', 'b'] : [],
    resolveLayout: resolveAutoLayoutSpec,
  });

  assert.equal(result.geometry.get('frame').grid.rowSizes.length, 2);
  assert.equal(result.drafts.get('frame').gridRowTracks.length, 1);
  assert.equal(result.drafts.get('frame').gridRowTracks[0].id, 'row');
});

test('Grid resolves mixed Fixed and fractional Fill tracks into stable cell positions', () => {
  const records = new Map([
    ['frame', {
      id: 'frame', x: 0, y: 0, width: 300, height: 80,
      layoutMode: 'GRID', gridColumnCount: 2, itemSpacing: 10,
      gridColumnTracks: [
        { id: 'fixed', mode: 'FIXED', value: 100, resolvedSize: 100 },
        { id: 'fill', mode: 'FILL', value: 1, resolvedSize: 190 },
      ],
      gridRowTracks: [{ id: 'row', mode: 'HUG', value: 20, resolvedSize: 20 }],
    }],
    ['a', { id: 'a', parentId: 'frame', x: 0, y: 0, width: 40, height: 20 }],
    ['b', { id: 'b', parentId: 'frame', x: 0, y: 0, width: 40, height: 20, layoutSizingHorizontal: 'FILL' }],
  ]);
  const result = computeAutoLayoutReflow({
    rootKey: 'frame',
    getRecord: (key) => records.get(key),
    getChildKeys: (key) => key === 'frame' ? ['a', 'b'] : [],
    resolveLayout: (record) => record,
  });

  assert.equal(result.drafts.get('a').x, 0);
  assert.equal(result.drafts.get('b').x, 110);
  assert.equal(result.drafts.get('b').width, 190);
  assert.deepEqual(result.geometry.get('frame').grid.columnSizes, [100, 190]);
  assert.deepEqual(result.geometry.get('frame').grid.rowSizes, [20]);
});

test('Grid Hug tracks discard stale resolved floors and persist intrinsic track geometry', () => {
  const records = new Map([
    ['frame', {
      id: 'frame', x: 0, y: 0, width: 300, height: 40,
      layoutMode: 'GRID', gridColumnCount: 2, itemSpacing: 10,
      gridColumnTracks: [
        { id: 'hug', mode: 'HUG', value: 0, resolvedSize: 145 },
        { id: 'fill', mode: 'FILL', value: 1, resolvedSize: 145 },
      ],
      gridRowTracks: [{ id: 'row', mode: 'FILL', value: 1, resolvedSize: 40 }],
    }],
    ['a', { id: 'a', parentId: 'frame', x: 0, y: 0, width: 84, height: 20 }],
    ['b', { id: 'b', parentId: 'frame', x: 0, y: 0, width: 40, height: 20 }],
  ]);
  const result = computeAutoLayoutReflow({
    rootKey: 'frame',
    getRecord: (key) => records.get(key),
    getChildKeys: (key) => key === 'frame' ? ['a', 'b'] : [],
    resolveLayout: (record) => record,
  });
  const frame = result.drafts.get('frame');

  assert.deepEqual(result.geometry.get('frame').grid.columnSizes, [84, 206]);
  assert.equal(frame.gridColumnTracks[0].value, 0);
  assert.equal(frame.gridColumnTracks[0].resolvedSize, 84);
  assert.equal(frame.gridColumnTracks[1].resolvedSize, 206);
  assert.equal(frame.gridColumnTrackSize, 84);
});

test('Grid Hug tracks recover nested Auto Layout min-content after Fill stretching', () => {
  const records = new Map([
    ['frame', {
      id: 'frame', x: 0, y: 0, width: 300, height: 40,
      layoutMode: 'GRID', gridColumnCount: 2, itemSpacing: 10,
      gridColumnTracks: [
        { id: 'hug', mode: 'HUG', value: 0, resolvedSize: 145 },
        { id: 'fill', mode: 'FILL', value: 1, resolvedSize: 145 },
      ],
      gridRowTracks: [{ id: 'row', mode: 'FILL', value: 1, resolvedSize: 40 }],
    }],
    ['button-a', {
      id: 'button-a', parentId: 'frame', x: 0, y: 0, width: 145, height: 40,
      layoutMode: 'HORIZONTAL', paddingLeft: 16, paddingRight: 16, layoutGrow: 1,
    }],
    ['label-a', { id: 'label-a', parentId: 'button-a', x: 46.5, y: 0, width: 52, height: 27, type: 'TEXT' }],
    ['button-b', { id: 'button-b', parentId: 'frame', x: 155, y: 0, width: 145, height: 40, layoutGrow: 1 }],
  ]);
  const result = computeAutoLayoutReflow({
    rootKey: 'frame',
    getRecord: (key) => records.get(key),
    getChildKeys: (key) => ({
      frame: ['button-a', 'button-b'],
      'button-a': ['label-a'],
    })[key] || [],
    resolveLayout: (record) => record,
    reflowDescendants: false,
  });

  assert.deepEqual(result.geometry.get('frame').grid.columnSizes, [84, 206]);
  assert.equal(result.drafts.get('button-a').width, 84);
  assert.equal(result.drafts.get('frame').gridColumnTracks[0].resolvedSize, 84);
});

test('keeps absolute children out of runs and translates their branch with the parent', () => {
  const records = new Map([
    ['frame', { id: 'frame', x: 0, y: 0, width: 120, height: 40, layoutMode: 'HORIZONTAL', layoutSizingHorizontal: 'HUG', layoutSizingVertical: 'HUG' }],
    ['a', { id: 'a', parentId: 'frame', x: 0, y: 0, width: 40, height: 20 }],
    ['absolute', { id: 'absolute', parentId: 'frame', x: 80, y: 4, width: 10, height: 10, layoutPositioning: 'ABSOLUTE' }],
  ]);
  const drafts = reflow(records, new Map([['frame', ['a', 'absolute']]]));
  assert.equal(drafts.frame.width, 40);
  assert.equal(drafts.frame.height, 20);
  assert.equal(drafts.absolute, undefined);
});

test('reflow translates absolute transforms while preserving descendant-local transforms', () => {
  const records = new Map([
    ['frame', { id: 'frame', x: 0, y: 0, width: 60, height: 20, layoutMode: 'HORIZONTAL', layoutSizingHorizontal: 'HUG', layoutSizingVertical: 'HUG', itemSpacing: 10 }],
    ['a', { id: 'a', parentId: 'frame', x: 0, y: 0, width: 20, height: 20 }],
    ['rotated', {
      id: 'rotated', parentId: 'frame', x: 0, y: 0, width: 10, height: 10, rotation: 30,
      localTransform: { m00: 0.866, m01: -0.5, m02: 0, m10: 0.5, m11: 0.866, m12: 0 },
      absoluteTransform: { m00: 0.866, m01: -0.5, m02: 0, m10: 0.5, m11: 0.866, m12: 0 },
    }],
    ['descendant', {
      id: 'descendant', parentId: 'rotated', x: 2, y: 3, width: 4, height: 5,
      localTransform: { m00: 1, m01: 0, m02: 2, m10: 0, m11: 1, m12: 3 },
      absoluteTransform: { m00: 0.866, m01: -0.5, m02: 2, m10: 0.5, m11: 0.866, m12: 3 },
    }],
  ]);
  const drafts = reflow(records, new Map([
    ['frame', ['a', 'rotated']],
    ['rotated', ['descendant']],
  ]));

  assert.deepEqual([drafts.rotated.x, drafts.rotated.y], [30, 0]);
  assert.deepEqual([drafts.rotated.localTransform.m02, drafts.rotated.absoluteTransform.m02], [30, 30]);
  assert.deepEqual([drafts.descendant.x, drafts.descendant.y], [32, 3]);
  assert.deepEqual([drafts.descendant.localTransform.m02, drafts.descendant.localTransform.m12], [2, 3]);
  assert.deepEqual([drafts.descendant.absoluteTransform.m02, drafts.descendant.absoluteTransform.m12], [32, 3]);
});

test('component-set gap roundtrip preserves nested decoded text through persistence and rematerialization', () => {
  const matrix = (x, y) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y });
  const initial = new Map([
    ['set', {
      id: 'set', type: 'FRAME', x: 998, y: -618, width: 355, height: 152,
      layoutMode: 'VERTICAL', itemSpacing: 20,
      paddingTop: 10, paddingRight: 10, paddingBottom: 10, paddingLeft: 10,
      absoluteTransform: matrix(998, -618),
    }],
    ['variant-1', {
      id: 'variant-1', type: 'SYMBOL', parentId: 'set', x: 1008, y: -608, width: 335, height: 56,
      layoutMode: 'HORIZONTAL', itemSpacing: 10, paddingTop: 8, paddingRight: 8, paddingBottom: 8, paddingLeft: 8,
      absoluteTransform: matrix(1008, -608),
    }],
    ['button-1', {
      id: 'button-1', type: 'FRAME', parentId: 'variant-1', x: 1016, y: -600, width: 159.5, height: 40,
      layoutMode: 'HORIZONTAL', paddingTop: 56, paddingRight: 16, paddingBottom: 56, paddingLeft: 16,
      absoluteTransform: matrix(1016, -600),
    }],
    ['item-1', {
      id: 'item-1', type: 'TEXT', parentId: 'button-1', x: 1069.75, y: -593.5, width: 52, height: 27,
      text: 'Item 1', fontSize: 18, absoluteTransform: matrix(1069.75, -593.5),
    }],
    ['variant-2', {
      id: 'variant-2', type: 'SYMBOL', parentId: 'set', x: 1008, y: -532, width: 335, height: 56,
      layoutMode: 'HORIZONTAL', itemSpacing: 10, paddingTop: 8, paddingRight: 8, paddingBottom: 8, paddingLeft: 8,
      absoluteTransform: matrix(1008, -532),
    }],
    ['button-2', {
      id: 'button-2', type: 'FRAME', parentId: 'variant-2', x: 1016, y: -524, width: 159.5, height: 40,
      layoutMode: 'HORIZONTAL', paddingTop: 56, paddingRight: 16, paddingBottom: 56, paddingLeft: 16,
      absoluteTransform: matrix(1016, -524),
    }],
    ['item-2', {
      id: 'item-2', type: 'TEXT', parentId: 'button-2', x: 1069.75, y: -517.5, width: 52, height: 27,
      text: 'Item 2', fontSize: 18, absoluteTransform: matrix(1069.75, -517.5),
    }],
  ]);
  const children = new Map([
    ['set', ['variant-1', 'variant-2']],
    ['variant-1', ['button-1']],
    ['button-1', ['item-1']],
    ['variant-2', ['button-2']],
    ['button-2', ['item-2']],
  ]);
  let records = new Map(Array.from(initial, ([id, record]) => [id, structuredClone(record)]));
  const commitGap = (itemSpacing) => {
    const result = computeAutoLayoutReflow({
      rootKey: 'set',
      rootDraft: { ...records.get('set'), itemSpacing },
      getRecord: (key) => records.get(key),
      getChildKeys: (key) => children.get(key) || [],
      resolveLayout: (record) => record,
      reflowDescendants: false,
      clone: structuredClone,
    });
    result.drafts.forEach((record, id) => records.set(id, record));
    // Match persisted document state and a subsequent bootstrap reload.
    records = new Map(JSON.parse(JSON.stringify(Array.from(records))));
  };
  const materializedText = () => ['item-1', 'item-2'].map((id) => {
    const source = records.get(id);
    return { id: `virtual:instance:${source.id}`, text: source.text, x: source.x, y: source.y };
  });

  commitGap(24);
  assert.deepEqual(materializedText(), [
    { id: 'virtual:instance:item-1', text: 'Item 1', x: 1069.75, y: -593.5 },
    { id: 'virtual:instance:item-2', text: 'Item 2', x: 1069.75, y: -513.5 },
  ]);
  assert.deepEqual(
    [records.get('button-1').width, records.get('button-1').height, records.get('button-2').width, records.get('button-2').height],
    [159.5, 40, 159.5, 40],
  );

  commitGap(20);
  assert.deepEqual(materializedText(), [
    { id: 'virtual:instance:item-1', text: 'Item 1', x: 1069.75, y: -593.5 },
    { id: 'virtual:instance:item-2', text: 'Item 2', x: 1069.75, y: -517.5 },
  ]);
  for (const id of ['variant-1', 'button-1', 'item-1', 'variant-2', 'button-2', 'item-2']) {
    assert.deepEqual(records.get(id), initial.get(id), `${id} must survive 20 -> 24 -> 20 and reload`);
  }
});

test('reflows imported and local children through one owner-qualified local frame', () => {
  const documentById = new Map([
    ['imported', {
      id: 'imported', pageId: 'page', parentId: 'local-frame', parentOwner: 'local',
      x: 100, y: 100, width: 40, height: 20,
    }],
  ]);
  const localObjects = [
    {
      id: 'local-frame', pageId: 'page', kind: 'frame',
      x: 100, y: 100, width: 80, height: 40,
      layoutMode: 'VERTICAL', layoutSizingHorizontal: 'FIXED', layoutSizingVertical: 'HUG',
      itemSpacing: 10,
    },
    {
      id: 'local-child', pageId: 'page', kind: 'rectangle',
      parentId: 'local-frame', parentOwner: 'local',
      x: 100, y: 120, width: 30, height: 15,
    },
  ];
  const hierarchy = createSceneHierarchyModel({
    pageId: 'page',
    documentById,
    documentChildrenByParent: new Map([['local-frame', ['imported']]]),
    localObjects,
  });
  const rootKey = sceneNodeKey('local', 'local-frame');
  const result = computeAutoLayoutReflow({
    rootKey,
    rootDraft: { ...localObjects[0], parentId: '' },
    getRecord: (key) => {
      const entry = hierarchy.entry(key);
      return entry ? { ...entry.record, parentId: entry.parentKey || '' } : null;
    },
    getChildKeys: (key) => hierarchy.childKeys(key),
    resolveLayout: resolveAutoLayoutSpec,
  });

  assert.deepEqual(hierarchy.childKeys(rootKey), [
    sceneNodeKey('document', 'imported'),
    sceneNodeKey('local', 'local-child'),
  ]);
  assert.deepEqual([
    result.drafts.get(sceneNodeKey('document', 'imported')).x,
    result.drafts.get(sceneNodeKey('document', 'imported')).y,
  ], [100, 100]);
  assert.deepEqual([
    result.drafts.get(sceneNodeKey('local', 'local-child')).x,
    result.drafts.get(sceneNodeKey('local', 'local-child')).y,
  ], [100, 130]);
  assert.equal(result.drafts.get(rootKey).height, 45);
});

test('viewer routes local Auto Layout reflow through the mixed hierarchy and holds live editors', async () => {
  const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
  assert.match(viewerSource, /rootOwner:\s*'local',[\s\S]*rootId:\s*rootObject\.id/);
  assert.match(viewerSource, /applyMixedAutoLayoutEntries\(nextEntries, \{ applyLocalEntries: false \}\)/);
  assert.match(viewerSource, /const activeInlineEditor = document\.activeElement\?\.closest\?\.\('\.design-inline-editor'\)/);
  assert.match(viewerSource, /inspectorSessions\.isInteractionActive\(state\.inspectorMutationPreview\?\.interactionId\) \|\|\s*state\.numericScrub\?\.active === true \|\|\s*\(activeInlineEditor && !typedInlineEditor\) \|\|/);
  assert.match(viewerSource, /scheduleRefresh: directAutoLayoutReflow \? true : options\.scheduleRefresh,\s*directAutoLayoutReflow,\s*interactive,/);
  // The legacy scrubber updates direct stroke reflow. Rotation and dimensions
  // now start previews on their own React-backed Position and Layout transactions.
  assert.match(viewerSource, /if \(directAutoLayoutReflow && interactiveNode\) \{\s*updateInspectorGeometryPreviewForNode\(interactiveNode\)/);
  assert.match(viewerSource, /inspectorPositionTransactions = createInspectorPositionTransaction\(\{[\s\S]*?beginInspectorMutationPreview\(captured\.vector \? 'geometry' : 'position', metadata\)[\s\S]*?captured\.property === 'rotation'/);
  assert.match(viewerSource, /inspectorLayoutTransactions = createInspectorLayoutTransaction\(\{[\s\S]*?\['width', 'height'\]\.includes\(captured\.target\.property\) \? 'position' : 'layout'\);\s*beginInspectorMutationPreview\(kind, metadata\)/);
  assert.match(viewerSource, /reflowIncludedStrokeAncestor = property === 'strokeWeight'/);
  assert.match(viewerSource, /reflowDescendants:\s*false/);
  assert.match(viewerSource, /affectsStrokeLayout: collection === 'strokes'/);
  assert.match(viewerSource, /reflowAutoLayoutAncestors: reflowStrokeAncestor/);
  assert.doesNotMatch(viewerSource, /nodeLooksHugSizedByChildren/);
  assert.doesNotMatch(viewerSource, /autoLayoutChildrenMetrics/);
});

test('honors per-child stretch and weighted fill sizing', () => {
  const records = new Map([
    ['frame', { id: 'frame', x: 0, y: 0, width: 300, height: 80, layoutMode: 'HORIZONTAL', itemSpacing: 10, padding: 10 }],
    ['a', { id: 'a', parentId: 'frame', x: 10, y: 10, width: 30, height: 20, layoutGrow: 1, layoutAlign: 'STRETCH' }],
    ['b', { id: 'b', parentId: 'frame', x: 50, y: 10, width: 30, height: 20, layoutGrow: 2, layoutAlign: 'CENTER' }],
  ]);
  const drafts = reflow(records, new Map([['frame', ['a', 'b']]]));
  assert.equal(drafts.a.width, 90);
  assert.equal(drafts.b.width, 180);
  assert.equal(drafts.a.height, 60);
  assert.equal(drafts.b.y, 30);
});
