import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createLayersPresentation, vectorLayerGlyph } from './layers-presentation.js';
import { createVisibilityLockUtils } from '../core/visibility-lock-utils.js';

function harness(records = []) {
  const byId = new Map(records.map(node => [node.id, node]));
  const tree = { pageId: 'page', byId, roots: records.filter(node => !byId.has(node.parentId)).map(node => node.id), childrenById: new Map() };
  for (const node of records) { const siblings = tree.childrenById.get(node.parentId) || []; siblings.push(node.id); tree.childrenById.set(node.parentId, siblings); }
  const calls = { glyphs: [], filters: [], orders: [], names: [] }, locals = new Map();
  const selection = { primary: '', direct: [], painted: [] };
  const deps = {
    displayLayerOrder(ids, parent) { calls.orders.push(parent?.id || 'roots'); return [...ids]; },
    filterNode(node, query) { calls.filters.push(node.id); return String(node.name).toLowerCase().includes(query); },
    nodeKind: node => node.kind || node.type || 'RECTANGLE',
    layerIconKey(node) { calls.glyphs.push(node.id); return node.glyph || 'rectangle'; },
    ...createVisibilityLockUtils({ getNodeById: id => byId.get(id) }),
    getDocumentNode: id => { const node = byId.get(id); return !node?.layerVirtual && node?.layerSelectionKind !== 'local' ? node : undefined; },
    localObjectForId: id => locals.get(id),
    layerTreeDisplayName(node) { calls.names.push(node.id); return node.name || node.id; },
    drawModeLayerDisplayName: node => `Pen: ${node.name}`,
    pathBoundsForPoints: () => ({ x: 10, y: 20, width: 100, height: 50 }),
    pathDataForPoints: points => `M${points[0].x} ${points[0].y}L${points[1].x} ${points[1].y}`,
    smoothPencilPathData: points => `M${points[0].x} ${points[0].y}Q${points[1].x} ${points[1].y} 9.5 7.25`,
    svgPathsApproxBounds: () => ({ x: -2.456, y: 3.123, width: 20.356, height: 30.678 }),
    roundMetric: value => Math.round(value * 100) / 100,
    currentLayerSelectionId: () => selection.primary,
    currentDirectLayerSelectionIdSet: () => new Set(selection.direct),
    currentLayerSelectionIdSet: () => new Set(selection.painted),
    layerSelectionTrail(tree, id) {
      const trail = new Set(); let node = tree.byId.get(id);
      while (node && !trail.has(node.id)) { trail.add(node.id); node = tree.byId.get(node.parentId); }
      return trail;
    },
  };
  return { tree, deps, calls, locals, selection, projector: createLayersPresentation(deps), snapshot: options => createLayersPresentation(deps).tree({ layerTree: tree, pageId: 'page', ...options }) };
}

test('Draw projection preserves supplied native root order, filtered children, depth and disclosure',()=>{
  const h=harness([{id:'frame',type:'FRAME',name:'Frame'},{id:'child',parentId:'frame',name:'Vector'},
    {id:'local-child',parentId:'frame',layerSelectionKind:'local',name:'Duplicate pen'},
    {id:'pen-1',layerSelectionKind:'local',name:'Path 1'},{id:'pen-2',layerSelectionKind:'local',name:'Path 2'}]);
  h.deps.drawModeLayerPreview=node=>({kind:'color',color:node.id});
  const options={layerTree:h.tree,pageId:'page',rootIds:['pen-2','pen-1','frame'],matches:{get:id=>h.tree.byId.has(id)},expandedIds:['frame','removed']};
  const s=h.projector.drawTree(options);
  assert.deepEqual(s.rows.map(row=>[row.id,row.depth]),[['pen-2',0],['pen-1',0],['frame',0],['child',1]]);
  assert.equal(s.totalCount,3,'Native Draw counter counts its root cards, not descendant rows');assert.deepEqual(s.validExpandedIds,['frame']);
  assert.ok(s.rows.every(row=>row.canRename===false&&row.canDrag===false));assert.equal(s.rows[0].drawPreview.color,'pen-2');
  const collapsed=h.projector.drawTree({...options,expandedIds:[]});assert.deepEqual(collapsed.rows.map(row=>row.id),['pen-2','pen-1','frame']);
  const query=h.projector.drawTree({...options,expandedIds:[],query:'vector'});assert.equal(query.rows.find(row=>row.id==='frame').expanded,true);
});
test('Draw projection uses native selection, no-page/empty states and terminates cyclic membership',()=>{
  const h=harness([{id:'a',parentId:'b'},{id:'b',parentId:'a'}]);h.deps.drawModeLayerPreview=()=>null;
  h.selection.primary='b';h.selection.direct=['b'];h.selection.painted=['b'];
  const options={layerTree:h.tree,pageId:'page',rootIds:['a'],matches:{get:()=>true},expandedIds:['a','b']};
  const s=h.projector.drawTree(options);assert.deepEqual(s.rows.map(row=>row.id),['a','b']);assert.equal(s.selection.primaryId,'b');
  assert.equal(h.projector.drawTree({...options,rootIds:[]}).empty,'no-layers');assert.equal(h.projector.drawTree({...options,pageId:''}).empty,'no-page');
});

test('collapsed no-query projection uses index count without filtering or traversing hidden branches', () => {
  const h = harness([{ id: 'root', name: 'Root' }, { id: 'child', parentId: 'root' }, { id: 'grandchild', parentId: 'child' }]);
  const get = h.tree.byId.get.bind(h.tree.byId); h.tree.byId.get = id => { assert.notEqual(id, 'child'); assert.notEqual(id, 'grandchild'); return get(id); };
  h.tree.byId.keys = () => { throw Error('Full index enumeration'); };
  for (const query of ['', '']) {
    const snapshot = h.snapshot({ query, expandedIds: ['page', ' invalid ', null] });
    assert.equal(snapshot.totalCount, 3); assert.deepEqual(snapshot.rows.map(row => row.id), ['root']);
    assert.deepEqual(snapshot.validExpandedIds, ['page']); assert.equal(snapshot.rows[0].hasChildren, true); assert.equal(snapshot.rows[0].expanded, false);
  }
  assert.deepEqual(h.calls.filters, []); assert.deepEqual(h.calls.glyphs, ['root', 'root']);
});

test('raw whitespace expands matching child paths while normalized matching stays scan-free', () => {
  const h = harness([{ id: 'root' }, { id: 'child', parentId: 'root' }, { id: 'nested', parentId: 'child' }]);
  const snapshot = h.snapshot({ query: '   ' });
  assert.deepEqual(snapshot.rows.map(row => row.id), ['root', 'child', 'nested']);
  assert.equal(snapshot.totalCount, 3); assert.deepEqual(h.calls.filters, []);
  assert.equal(snapshot.rows[0].expanded, true); assert.equal(snapshot.rows[1].expanded, true);
});

test('flat rows preserve parent-aware display ordering, depth and only requested disclosure', () => {
  const h = harness([{ id: 'a' }, { id: 'b' }, { id: 'one', parentId: 'a' }, { id: 'two', parentId: 'a' }, { id: 'nested', parentId: 'one' }]);
  h.deps.displayLayerOrder = (ids, parent) => parent?.id === 'a' ? [...ids].reverse() : [...ids];
  const snapshot = h.snapshot({ expandedIds: [' a ', 'a', 'one', 'missing'] });
  assert.deepEqual(snapshot.rows.map(({ id, parentId, depth }) => [id, parentId, depth]), [['a', null, 0], ['two', 'a', 1], ['one', 'a', 1], ['nested', 'one', 2], ['b', null, 0]]);
  assert.deepEqual(snapshot.validExpandedIds, ['page', 'a', 'one']);
  assert.equal(snapshot.rows[1].expanded, false);
});

test('query searches collapsed descendants once and opens only their matching ancestor paths', () => {
  const h = harness([{ id: 'root', name: 'Frame' }, { id: 'match', parentId: 'root', name: 'Needle' }, { id: 'other', parentId: 'root', name: 'Other' }, { id: 'match-child', parentId: 'match', name: 'unrelated' }]);
  const snapshot = h.snapshot({ query: ' NEEDLE ' });
  assert.deepEqual(snapshot.rows.map(row => row.id), ['root', 'match']);
  assert.equal(snapshot.totalCount, 2); assert.equal(snapshot.rows[0].expanded, true); assert.equal(snapshot.rows[1].expanded, false);
  assert.deepEqual([...h.calls.filters].sort(), ['match', 'match-child', 'other', 'root']);
  const noMatch = h.snapshot({ query: 'absent' });
  assert.deepEqual(noMatch.rows, []); assert.equal(noMatch.totalCount, 0); assert.equal(noMatch.empty, null, 'native searched tree remains a tree, not the no-layers state');
});

test('no-page and no-layers distinguish empty engine states', () => {
  const h = harness(); assert.equal(h.snapshot().empty, 'no-layers');
  assert.equal(h.projector.tree({ layerTree: null, pageId: '' }).empty, 'no-page');
  assert.deepEqual(h.calls.glyphs, []);
});

test('concrete/local/virtual fields retain inherited tone, direct checkbox state, capabilities and safe names', () => {
  const h = harness([
    { id: 'component', type: 'COMPONENT', visible: false, locked: true },
    { id: 'child', parentId: 'component', name: '<img src=x>', isMask: true },
    { id: 'text', parentId: 'component', type: 'TEXT' },
    { id: 'local', parentId: 'component', layerSelectionKind: 'local', layerLocalObjectId: 'pen-1', name: 'Stroke' },
    { id: 'virtual', parentId: 'component', layerVirtual: true, layerSourceNodeId: 'master-child', visible: false, locked: true },
  ]);
  h.locals.set('pen-1', { id: 'pen-1', kind: 'pen' });
  const rows = h.snapshot({ expandedIds: ['component'] }).rows;
  assert.equal(rows[0].visibility, 'hidden-direct'); assert.equal(rows[0].lock, 'locked-direct');
  assert.equal(rows[1].visibility, 'hidden-inherited'); assert.equal(rows[1].lock, 'locked-inherited');
  assert.equal(rows[1].directlyHidden, false); assert.equal(rows[1].directlyLocked, false); assert.equal(rows[1].mask, true); assert.equal(rows[1].accent, true);
  assert.equal(rows[1].name, '<img src=x>'); assert.equal(rows[2].accent, false, 'ordinary text inside components retains normal text tone');
  assert.equal(rows[3].owner, 'local'); assert.equal(rows[3].sourceId, 'pen-1'); assert.equal(rows[3].name, 'Pen: Stroke'); assert.equal(rows[3].canDrag, false);
  assert.equal(rows[0].canDrag, false); assert.equal(rows[1].canDrag, false);
  h.tree.byId.get('component').locked = false;
  const unlocked = h.snapshot({ expandedIds: ['component'] }).rows;
  assert.equal(unlocked[0].canDrag, true); assert.equal(unlocked[1].canDrag, true);
  assert.equal(unlocked[3].canDrag, true); assert.equal(unlocked[4].canDrag, false);
  assert.equal(rows[4].owner, 'virtual'); assert.equal(rows[4].sourceId, 'master-child'); assert.equal(rows[4].canDrag, false); assert.equal(rows[4].canLock, false); assert.equal(rows[4].canRename, true);
  assert.equal(rows[4].visibility, 'hidden-direct'); assert.equal(rows[4].directlyHidden, true);
  for (const row of rows) { assert.equal(Object.isFrozen(row), true); assert.equal('vectorPaths' in row, false); assert.equal('layerLocalObjectId' in row, false); }
});

test('selection publication retains direct/descendant/ancestor identities without reprojecting rows', () => {
  const h = harness([{ id: 'root' }, { id: 'parent', parentId: 'root' }, { id: 'child', parentId: 'parent' }, { id: 'other' }]);
  Object.assign(h.selection, { primary: 'parent', direct: ['parent', 'other'], painted: ['parent', 'child', 'other'] });
  h.deps.layerIconKey = h.deps.displayLayerOrder = h.deps.filterNode = () => { throw Error('Selection must not project rows'); };
  const result = h.projector.selection(h.tree, { revealId: 'child', focusOwned: true });
  assert.deepEqual(result.directIds, ['parent', 'other']); assert.deepEqual(result.paintedIds, ['parent', 'child', 'other']);
  assert.deepEqual(result.ancestorIds, ['parent', 'root', 'child', 'other']); assert.equal(result.primaryId, 'parent'); assert.equal(result.revealId, 'child'); assert.equal(result.focusOwned, true);
  h.selection.painted.push('root'); assert.deepEqual(result.paintedIds, ['parent', 'child', 'other']); assert.equal(Object.isFrozen(result.paintedIds), true);
});

test('field publication touches only requested live IDs and leaves structure and selection to their owners', () => {
  const h = harness([{ id: 'a', name: 'Old' }, { id: 'b', name: 'Unchanged' }]);
  h.tree.byId.get('a').name = 'New'; h.deps.displayLayerOrder = h.deps.filterNode = h.deps.currentLayerSelectionId = () => { throw Error('Field updates must not rebuild structure/selection'); };
  const patches = h.projector.fields(h.tree, ['a', 'a', 'missing']);
  assert.deepEqual(h.calls.names, ['a']); assert.deepEqual(h.calls.glyphs, ['a']); assert.equal(patches[0].name, 'New');
  assert.equal('depth' in patches[0], false); assert.equal('hasChildren' in patches[0], false); assert.equal('selected' in patches[0], false);
});

test('vector glyphs retain authoritative fitted bounds, four-path limit and stroke clamp', () => {
  const h = harness([{ id: 'vector', glyph: 'vector', vectorPaths: [...Array(6)].map((_, index) => ({ svgPath: `M${index} 0L2 3` })), strokeWeight: 9, width: 200, height: 300 }]);
  const glyph = h.projector.glyph(h.tree.byId.get('vector'));
  assert.deepEqual(glyph.viewBox, [-2.46, 3.12, 20.36, 30.68]); assert.equal(glyph.paths.length, 4); assert.equal(glyph.paths[0].strokeWidth, 4);
  h.deps.svgPathsApproxBounds = () => null; assert.deepEqual(h.projector.glyph(h.tree.byId.get('vector')).viewBox, [0, 0, 200, 300]);
  h.tree.byId.get('vector').vectorPaths[0].svgPath = 'changed'; assert.equal(glyph.paths[0].d, 'M0 0L2 3'); assert.equal(Object.isFrozen(glyph.paths[0]), true);
  assert.deepEqual(h.projector.glyph({ id: 'no-path', glyph: 'vector' }), { kind: 'static', key: 'vector' });
});

test('local pen glyph fitting preserves controls, closure and pencil path authority', () => {
  const h = harness();
  const points = [{ x: 10, y: 20, controlOut: { x: 30, y: 40 } }, { x: 110, y: 70, controlIn: { x: 100, y: 60 } }];
  const local = { kind: 'pen', closed: true, points }; h.locals.set('pen', local);
  let fitted; h.deps.pathDataForPoints = (values, closed) => { fitted = values; assert.equal(closed, true); return 'fitted'; };
  const glyph = vectorLayerGlyph({ layerLocalObjectId: 'pen' }, h.deps);
  assert.deepEqual(glyph.viewBox, [0, 0, 10, 10]); assert.deepEqual(fitted[0], { x: .5, y: 2.75, controlOut: { x: 2.3, y: 4.55 }, controlIn: undefined });
  assert.equal(fitted[1].x, 9.5); assert.equal(fitted[1].y, 7.25); assert.equal(glyph.paths[0].strokeWidth, 1);
  assert.equal(points[0].x, 10); assert.equal(points[0].controlOut.x, 30);
  local.drawTool = 'pencil'; assert.match(vectorLayerGlyph({ layerLocalObjectId: 'pen' }, h.deps).paths[0].d, /^M0.5 2.75Q/);
});

test('fitted geometry agrees with retained native Draw/Components SVG owner', () => {
  const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
  const body = source.slice(source.indexOf('    function vectorLayerIconMarkup('), source.indexOf('    function layerIconMarkup('));
  const h = harness([{ id: 'vector', vectorPaths: [{ svgPath: 'M0 0L3 7' }], width: 30, height: 40, strokeWeight: .1 }]);
  const nativeDeps = { ...h.deps, nodeById: h.tree.byId, escapeHtml: String };
  const native = Function(...Object.keys(nativeDeps), `${body}; return vectorLayerIconMarkup;`)(...Object.values(nativeDeps));
  const node = h.tree.byId.get('vector'), glyph = vectorLayerGlyph(node, h.deps), markup = native(node);
  assert.ok(markup.includes(`viewBox="${glyph.viewBox.join(' ')}"`));
  assert.ok(markup.includes(`d="${glyph.paths[0].d}"`)); assert.ok(markup.includes(`stroke-width="${glyph.paths[0].strokeWidth}"`));
});

test('malformed cyclic tree cannot loop in query traversal or duplicate visible rows', () => {
  const h = harness([{ id: 'a', name: 'Needle', parentId: 'b' }, { id: 'b', parentId: 'a' }]);
  h.tree.roots = ['a'];
  const snapshot = h.snapshot({ query: 'needle', expandedIds: ['a', 'b'] });
  assert.equal(snapshot.rows[0].id, 'a'); assert.equal(new Set(snapshot.rows.map(row => row.id)).size, snapshot.rows.length);
});

test('a pending reveal opens only its restored path, then respects intentional collapse', () => {
  const h = harness([
    { id: 'artboard' }, { id: 'nav', parentId: 'artboard' },
    { id: 'label', parentId: 'nav' }, { id: 'unrelated' },
    { id: 'detail', parentId: 'unrelated' }, { id: 'virtual', parentId: 'nav', layerVirtual: true },
  ]);
  Object.assign(h.selection, { primary: 'label', direct: ['label'], painted: ['label'] });
  const reveal = { selectionOptions: { revealId: 'label' } };
  const restored = h.snapshot({ expandedIds: ['unrelated'], ...reveal });
  assert.deepEqual(restored.rows.map(row => row.id), ['artboard', 'nav', 'label', 'virtual', 'unrelated', 'detail']);
  assert.deepEqual(new Set(restored.validExpandedIds), new Set(['page', 'unrelated', 'artboard', 'nav']));
  assert.equal(restored.selection.revealId, 'label');
  const collapsed = h.snapshot({ expandedIds: restored.validExpandedIds.filter(id => id !== 'artboard') });
  assert.deepEqual(collapsed.rows.map(row => row.id), ['artboard', 'unrelated', 'detail']);
  assert.equal(collapsed.selection.primaryId, 'label');
  assert.deepEqual(h.snapshot({ ...reveal, query: 'missing' }).validExpandedIds, ['page']);
  Object.assign(h.selection, { primary: 'virtual', direct: ['virtual'], painted: ['virtual'] });
  assert.deepEqual(h.snapshot(reveal).validExpandedIds, ['page'], 'a stale request must not open another branch');
  const options = { selectionOptions: { revealId: 'virtual' } };
  assert.ok(h.snapshot(options).rows.some(row => row.id === 'virtual'));
  h.deps.drawModeLayerPreview = () => null;
  const draw = h.projector.drawTree({ layerTree: h.tree, pageId: 'page', rootIds: ['artboard'], matches: { get: () => true }, ...options });
  assert.ok(draw.rows.some(row => row.id === 'virtual'));
});
