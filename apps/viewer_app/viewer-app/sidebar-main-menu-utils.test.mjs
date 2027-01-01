import assert from 'node:assert/strict';
import test from 'node:test';
import { createSidebarMainMenuUtils } from './sidebar-main-menu-utils.js';
import { SIDEBAR_MAIN_SUBMENUS, SIDEBAR_MAIN_NESTED_SUBMENUS, SIDEBAR_MAIN_MENU_HINTS } from './menu-data.js';
function harness(canEditSelectedText) {
  const state = { pageId: 'first', showPixelGrid: true, showAnnotations: false, snapToGeometry: false, snapToObjects: true, snapToPixelGrid: false, showDimensionsOnObjects: true };
  const calls = []; let engine, selected = null, undo = false, redo = true, vector = false;
  const el = { sidebarLeftRailMainMenuTrigger: { offsetParent: {} }, sidebarMainMenuTrigger: { offsetParent: null } };
  const api = createSidebarMainMenuUtils({
    state, el, canEditSelectedText, SIDEBAR_MAIN_SUBMENUS, SIDEBAR_MAIN_NESTED_SUBMENUS, SIDEBAR_MAIN_MENU_HINTS,
    canArrangeSelectionMode: mode => mode === 'bring-forward', canApplyBooleanOperation: operation => operation === 'union',
    canJoinVectorSelection: () => vector, canDeleteAndHealVectorSelection: () => vector, canSplitVectorSelection: () => vector, canSimplifyVectorSelection: () => vector, canOffsetVectorSelection: () => vector,
    sidebarSelectionCommand: action => selected && !selected.locked ? action : '',
    canEditSelection: () => !!selected && !selected.locked, canPlaceMedia: () => true,
    canPasteOverSelection: () => !!selected, canUndoHistory: () => undo, canRedoHistory: () => redo,
    userVisiblePages: () => [{ id: 'first' }, { id: 'last' }], selectedNode: () => selected,
    closeContextMenu: () => calls.push('context'), closeZoomMenu: options => calls.push(['zoom', options]), closePrototypeViewMenu: () => calls.push('prototype'), closeProfileMenu: () => calls.push('profile'), closeSidebarProjectMenu: () => calls.push('project'), closeActiveDesignFlyouts: () => calls.push('flyouts'),
    runSidebarMainItemAction: action => calls.push(['run', action]), flashToolHint: (...args) => calls.push(['hint', ...args]), navigateToFiles: () => calls.push('files'),
    editorUi: { connectMainMenu: next => { engine = next; }, publishMainMenu: () => calls.push('publish'), closeMainMenu: options => calls.push(['close', options]) },
  });
  const item = action => Object.values({ ...engine.snapshot().submenus, ...engine.snapshot().nestedSubmenus }).flatMap(menu => menu.items).find(item => item.action === action);
  return { state, calls, engine, api, item, el, select: next => { selected = next; }, history: (u, r) => { undo = u; redo = r; }, vector: next => { vector = next; } };
}
test('checked values are snapshots of engine preferences, not a second writable owner', () => {
  const h = harness();
  for (const [action, checked] of [['view.toggle-pixel-grid', true], ['view.toggle-annotations', false], ['preferences.toggle-snap-geometry', false], ['preferences.toggle-snap-objects', true], ['preferences.toggle-snap-pixel-grid', false], ['preferences.toggle-show-dimensions', true]]) assert.equal(h.item(action).checked, checked);
  h.state.showPixelGrid = false; assert.equal(h.item('view.toggle-pixel-grid').checked, false);
  const snapshot = h.engine.snapshot(); snapshot.submenus.view.items.find(item => item.action === 'view.toggle-pixel-grid').checked = true;
  assert.equal(h.item('view.toggle-pixel-grid').checked, false);
  assert.notEqual(snapshot.submenus.view.items, SIDEBAR_MAIN_SUBMENUS.view.items);
});
test('history, selection, pages, arrangement, Boolean and vector eligibility refresh from the engine', () => {
  const h = harness();
  assert.equal(h.item('history.undo').disabled, true); assert.equal(h.item('history.redo').disabled, false);
  h.history(true, false); assert.equal(h.item('history.undo').disabled, false); assert.equal(h.item('history.redo').disabled, true);
  assert.equal(h.item('view.zoom-selection').disabled, true); assert.equal(h.item('clipboard.paste-over-selection').disabled, true);
  h.select({ id: 'shape' }); assert.equal(h.item('view.zoom-selection').disabled, false); assert.equal(h.item('clipboard.paste-over-selection').disabled, false);
  assert.equal(h.item('view.previous-page').disabled, true); assert.equal(h.item('view.next-page').disabled, false);
  h.state.pageId = 'last'; assert.equal(h.item('view.previous-page').disabled, false); assert.equal(h.item('view.next-page').disabled, true);
  assert.equal(h.item('arrange.bring-forward').disabled, false); assert.equal(h.item('arrange.send-backward').disabled, true);
  assert.equal(h.item('boolean.union').disabled, false); assert.equal(h.item('boolean.exclude').disabled, true);
  for (const action of ['vector.join-selection', 'vector.smooth-join-selection', 'vector.delete-heal-points', 'vector.split', 'vector.simplify', 'vector.offset']) assert.equal(h.item(action).disabled, true);
  h.vector(true); assert.equal(h.item('vector.offset').disabled, false);
});
test('unsupported static items and checkmarks retain the established menu data', () => {
  const h = harness(), snapshot = h.engine.snapshot();
  assert.equal(snapshot.submenus.text.items[0].disabled, true);
  assert.equal(snapshot.submenus.preferences.items.find(item => item.label === 'Keep tool selected after use').checked, false);
  assert.deepEqual(snapshot.nestedSubmenus['preferences.theme'], SIDEBAR_MAIN_NESTED_SUBMENUS['preferences.theme']);
});
test('anchor fallback follows visibility and exposes no mutable menu state on the engine', () => {
  const h = harness(); assert.equal(h.engine.resolveAnchor('header'), 'left-rail');
  h.el.sidebarMainMenuTrigger.offsetParent = {}; assert.equal(h.engine.resolveAnchor('header'), 'header');
  h.el.sidebarMainMenuTrigger.offsetParent = null; h.el.sidebarLeftRailMainMenuTrigger.offsetParent = null;
  assert.equal(h.engine.resolveAnchor('header'), null);
  assert.equal(Object.keys(h.state).some(key => key.startsWith('sidebarMain')), false);
});
test('open/close/publication adapter retains peer-menu options and only React owns lifecycle', () => {
  const h = harness(); h.engine.closeOtherMenus();
  assert.deepEqual(h.calls, ['context', ['zoom', { restoreInput: true }], 'prototype', 'profile', 'project', 'flyouts']);
  h.api.renderSidebarMainMenu(); h.api.closeSidebarMainMenu({ focusTrigger: true });
  assert.deepEqual(h.calls.slice(-2), ['publish', ['close', { focusTrigger: true }]]);
});
test('commands execute synchronously; unimplemented menu items preserve explanatory hints', () => {
  const h = harness(); h.engine.dispatch({ scope: 'item', action: 'file.save-local-copy', label: 'Save local copy…' });
  h.engine.dispatch({ scope: 'main', action: 'back-to-files', label: 'Back to files' });
  h.engine.dispatch({ scope: 'main', action: 'quick-actions', label: 'Actions…' });
  h.engine.dispatch({ scope: 'main', action: 'libraries', label: 'Libraries' });
  h.engine.dispatch({ scope: 'main', action: 'open-desktop', label: 'Open in desktop app' });
  h.engine.dispatch({ scope: 'item', action: '', label: 'New Design' });
  assert.deepEqual(h.calls, [['run', 'file.save-local-copy'], 'files', ['run', 'quick-actions'], ['run', 'view.panel.libraries'], ['hint', SIDEBAR_MAIN_MENU_HINTS['open-desktop'], 1600], ['hint', 'New Design is mirrored for parity only right now.', 1600]]);
});

test('Text actions resolve eligibility once and guard the live target again before native formatting', async () => {
  const { readFile } = await import('node:fs/promises');
  const { viewerFunctionSource } = await import('./viewer-function-test-support.mjs');
  const source = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
  let checks = 0, writable = true, publicViewer = false;
  const h = harness(() => { checks++; return canEditSelectedText(); });
  const state = h.state;
  const node = { id: 'title', pageId: state.pageId, type: 'TEXT', fontWeight: 400, fontSize: 24 };
  const local = { id: 'caption', pageId: state.pageId, kind: 'text' };
  const env = {
    state, document: { body: { classList: { contains: cls => publicViewer && cls === 'viewer-mode-public-role-viewer' } } },
    viewerSessionAllowsMutation: () => writable, selectedNode: () => node,
    localObjectForId: id => id === local.id ? local : null,
    localObjectEffectivelyLocked: item => !!item.parentLocked, nodeEffectivelyLocked: item => !!item.locked,
    documentNodeNestedInComponentInstance: item => !!item.originInstanceId,
    updateSelectedNode: mutate => Object.assign(node, mutate(node)),
    toggleSelectedLocalTextBoldShortcut: target => target.object === local,
    openTextLinkEditorCommand: () => true,
    utils: { clamp: (n, min, max) => Math.min(Math.max(n, min), max) }, roundMetric: n => n,
  };
  const declarations = ['canEditSelectedText', 'layerTreeLocalId', 'runSidebarMainItemAction', 'runEditorShortcutCommand',
    'selectedTextShortcutTarget', 'updateSelectedTextShortcutTarget', 'toggleSelectedTextBold', 'selectedTextBoldToggledRecord',
    'toggleSelectedTextItalic', 'selectedTextItalicToggledRecord', 'toggleSelectedTextDecoration', 'toggleSelectedTextListStyle',
    'setSelectedTextHorizontalAlign', 'adjustSelectedTextFontSize', 'adjustSelectedTextFontWeight',
    'adjustSelectedTextLetterSpacing', 'adjustSelectedTextLineHeight'].map(name => viewerFunctionSource(source, name));
  const [canEditSelectedText, act] = Function(...Object.keys(env), declarations.join('\n')
    + '\nreturn [canEditSelectedText, runSidebarMainItemAction];')(...Object.values(env));
  const { submenus, nestedSubmenus } = h.engine.snapshot();
  assert.equal(checks, 1);
  const items = [...submenus.text.items, ...nestedSubmenus['text.alignment'].items, ...nestedSubmenus['text.adjust'].items];
  const actions = items.filter(item => item.action);
  assert.equal(actions.length, 19);
  for (const item of actions) {
    assert.equal(item.disabled, false);
    assert.equal(act(item.action), true, item.label);
    if (item.label === 'Bold') assert.equal(node.fontWeight, 700);
    if (item.label === 'Italic') assert.equal(node.fontStyle, 'Bold Italic');
    if (item.label === 'Underline') assert.equal(node.textDecoration, 'UNDERLINE');
    if (item.label === 'Text align center') assert.equal(node.textAlignHorizontal, 'CENTER');
    if (item.label === 'Increase font size') assert.equal(node.fontSize, 25);
  }
  assert.equal(node.fontSize, 24);
  assert.equal(items.find(item => item.label === 'Increase indentation').disabled, true);
  const blocked = () => {
    assert.equal(h.item('text.toggle-bold').disabled, true);
    assert.equal(h.item('text.font-size-up').disabled, true);
    assert.equal(act('text.toggle-bold'), false);
  };
  writable = false; blocked(); writable = true;
  publicViewer = true; blocked(); publicViewer = false;
  for (const [owner, key, value] of [[state, 'activeToolbarMode', 'handoff'], [state, 'selectedLayerTreeIds', ['a', 'b']],
    [state, 'localTextEditor', {}], [state, 'vectorEditNodeId', 'path'], [node, 'type', 'FRAME'],
    [state, 'selectedLayerTreeIds', ['other']], [node, 'pageId', 'other'],
    [node, 'locked', true], [node, 'originInstanceId', 'component'], [state, 'activeLocalObjectId', 'missing']]) {
    const before = owner[key]; owner[key] = value; blocked(); owner[key] = before;
  }
  state.activeLocalObjectId = local.id;
  state.selectedLayerTreeIds = ['layer-local:caption'];
  assert.equal(h.item('text.toggle-bold').disabled, false);
  assert.equal(act('text.toggle-bold'), true);
  local.parentId = 'group'; local.parentLocked = true; blocked();
  local.parentLocked = false; local.kind = 'rectangle'; blocked();
  assert.equal(node.fontWeight, 700);
});
test('Arrange resolves alignment, spacing and tidy once per snapshot and rechecks eligibility on invocation', async () => {
  const {readFileSync} = await import('node:fs');
  const {viewerFunctionSource} = await import('./viewer-function-test-support.mjs');
  const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
  const nodes = ['a','b','c'].map((id,i)=>({id, x:10*i, y:10, width:5, height:5, pageId:'p', parentId:'p'}));
  const state = {selectedId:'a', selectedLayerTreeIds:['a'], activeToolbarMode:'design'};
  const calls = [];
  let editable = true, reads = 0, menu;
  const env = {
    state, document:{body:{classList:{contains:()=>false}}},
    currentPage:()=>({id:'p',bounds:{w:100,h:100}}), nodeById:new Map(nodes.map(node=>[node.id,node])),
    localObjectForId:()=>null, localObjectIdFromLayerTreeId:()=>'', layerTreeLocalId:id=>'layer-local:'+id,
    viewerSessionAllowsMutation:()=>editable, documentNodeSelectableForMove:node=>!node.locked,
    documentNodeNestedInComponentInstance:()=>false,
    resolveAutoLayoutChildContext:record=>({isAutoLayoutChild:record.flow===true,isAbsolute:false}),
    selectedInspectorSelectionModel:()=>({isMulti:state.selectedLayerTreeIds.length>1}),
    selectedNode:()=>nodes[0], childrenById:new Map([['a',['child']]]),
    commitSelectedBranchPositionValue:(property,value)=>{calls.push([property,value]);return true;},
    alignSelectionNodes:(axis,label)=>{calls.push([axis,label]);return true;},
    distributeSelectedNodes:axis=>{calls.push(['space',axis]);return true;},
    tidySelectionCommand:()=>{calls.push(['tidy']);return true;},
  };
  const names = ['sidebarPositionRootCount','inspectorSelectionEntryOwnsIndependentPosition',
    'runSidebarMainItemAction','runEditorShortcutCommand','alignSelectedNode','alignedNode'];
  const api = Function(...Object.keys(env), names.map(name=>viewerFunctionSource(source,name)).join('\n')
    +'\nreturn {sidebarPositionRootCount,runSidebarMainItemAction};')(...Object.values(env));
  createSidebarMainMenuUtils({ state, el:{}, SIDEBAR_MAIN_SUBMENUS:{arrange:SIDEBAR_MAIN_SUBMENUS.arrange},
    SIDEBAR_MAIN_NESTED_SUBMENUS:{}, editorUi:{connectMainMenu:value=>{menu=value;}},
    runSidebarMainItemAction:api.runSidebarMainItemAction,
    sidebarPositionRootCount:()=>{reads++;return api.sidebarPositionRootCount();},
  });
  const commands = () => menu.snapshot().submenus.arrange.items.filter(row=>row.action && !row.disabled);
  const single = commands();
  assert.equal(reads, 1);
  assert.equal(single.length, 6);
  menu.dispatch({scope:'item',action:single.find(row=>row.label==='Align right').action});
  assert.deepEqual(calls, [['x',95]], 'a frame must move its complete branch');
  state.selectedLayerTreeIds = ['a','b','c'];
  const multiple = commands();
  assert.equal(multiple.length, 9);
  for (const row of multiple) menu.dispatch({scope:'item',action:row.action});
  assert.deepEqual(calls.slice(1), [
    ['horizontal','Align Left'],['horizontal','Align H Center'],['horizontal','Align Right'],
    ['vertical','Align Top'],['vertical','Align V Center'],['vertical','Align Bottom'],
    ['tidy'],['space','horizontal'],['space','vertical'],
  ]);
  nodes[2].locked=true;
  assert.equal(commands().length, 0);
  nodes[2].locked=false; nodes[1].flow=true;
  assert.equal(commands().length, 0);
  nodes[1].flow=false; nodes[2].parentId='a';
  assert.equal(commands().length, 0);
  nodes[2].parentId='p'; state.activeToolbarMode='handoff';
  assert.equal(commands().length, 0);
  state.activeToolbarMode='design'; editable=false;
  for (const row of multiple) menu.dispatch({scope:'item',action:row.action});
  assert.equal(calls.length, 10, 'permission loss between opening the menu and choosing an action blocks all writes');
});

test('Edit distinguishes read-only copies from changes and document-only picker targets', () => {
  const h = harness();
  assert.equal(h.item('shape.image').disabled, false);
  assert.equal(h.item('selection.duplicate').disabled, true);
  h.select({ id: 'a', locked: true });
  assert.equal(h.item('selection.delete').disabled, true);
  assert.equal(h.item('clipboard.copy-as-svg').disabled, false);
  h.select({ id: 'a' });
  assert.equal(h.item('selection.duplicate').disabled, false);
  assert.equal(h.item('tool.pick-color').disabled, false);
  h.state.activeLocalObjectId = 'path';
  assert.equal(h.item('tool.pick-color').disabled, true);
  assert.equal(h.item('copy-as-code-css').disabled, true);
});

test('finishing an eyedropper pick cannot edit another layer or bypass a changed lock', async () => {
  const { readFileSync } = await import('node:fs');
  const { viewerFunctionSource } = await import('./viewer-function-test-support.mjs');
  const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
  for (const outcome of ['commit', 'selection', 'locked', 'readonly', 'handoff', 'local']) {
    let finish, selected = { id: 'a' }, writable = true;
    const writes = [], state = {};
    const env = {
      state, inspectorPositionEpoch: 0,
      window: { EyeDropper: class { open() { return new Promise(resolve => { finish = resolve; }); } } },
      selectedNode: () => selected, viewerSessionAllowsMutation: () => writable,
      nodeEffectivelyLocked: node => !!node.locked, defaultPaintForType: type => ({ type }),
      updateSelectedNode: mutate => writes.push(mutate(selected).fill),
    };
    const pick = Function(...Object.keys(env), 'return (' + viewerFunctionSource(source, 'activatePickColorShortcutCommand') + ')')(...Object.values(env));
    assert.equal(pick(), true);
    if (outcome === 'selection') selected = { id: 'b' };
    if (outcome === 'local') state.activeLocalObjectId = 'c';
    if (outcome === 'locked') selected.locked = true;
    if (outcome === 'readonly') writable = false;
    if (outcome === 'handoff') state.activeToolbarMode = 'handoff';
    finish({ sRGBHex: '#123ABC' });
    await Promise.resolve();
    assert.deepEqual(writes, outcome === 'commit' ? ['#123ABC'] : [], outcome);
  }
});

test('Object routes eligible layer edits to their keyboard commands, rechecking ownership after the menu opens', async () => {
  const { readFileSync } = await import('node:fs');
  const { viewerFunctionSource } = await import('./viewer-function-test-support.mjs');
  const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
  const state = { pageId: 'p', selectedId: 'a', selectedLayerTreeIds: ['a'] };
  const a = { id: 'a', type: 'GROUP', parentId: 'p', pageId: 'p', fills: [{}], strokes: [{}] };
  const b = { ...a, id: 'b', type: 'RECTANGLE' };
  const calls = [];
  let engine;
  const env = {
    state, nodeById: new Map([['a', a], ['b', b]]),
    document: { body: { classList: { contains: () => false } } },
    viewerSessionAllowsMutation: () => true, documentNodeNestedInComponentInstance: n => n.nested,
    canUseNodeAsMask: () => true, nodeEffectivelyLocked: n => n.locked,
    autoLayoutInfo: n => n.layoutMode, ungroupTargetNode: () => a,
    runEditorShortcutCommand: action => calls.push(action),
  };
  const api = Function(...Object.keys(env), ['sidebarObjectCommands', 'runSidebarMainItemAction']
    .map(name => viewerFunctionSource(source, name)).join('\n')
    + '\nreturn {sidebarObjectCommands,runSidebarMainItemAction};')(...Object.values(env));
  createSidebarMainMenuUtils({ state, el: {}, ...api, SIDEBAR_MAIN_NESTED_SUBMENUS: {},
    SIDEBAR_MAIN_SUBMENUS: { object: { items: SIDEBAR_MAIN_SUBMENUS.object.items.filter(row => row.objectSelection) } },
    editorUi: { connectMainMenu: value => { engine = value; } },
  });
  const commands = () => engine.snapshot().submenus.object.items.filter(row => !row.disabled).map(row => row.action);
  const items = commands();
  assert.equal(items.length, 9);
  for (const action of items) engine.dispatch({scope: 'item', action});
  assert.deepEqual(calls, items);
  a.locked = true;
  assert.deepEqual(commands(), ['selection.toggle-lock']);
  a.locked = false;
  a.layoutMode = 'HORIZONTAL';
  assert.ok(!commands().includes('layout.add-auto'));
  state.selectedLayerTreeIds = ['a', 'b'];
  assert.ok(commands().includes('selection.frame'));
  assert.ok(!commands().includes('selection.remove-fill'));
  assert.ok(!commands().includes('selection.ungroup'));
  b.nested = true;
  assert.deepEqual(commands(), []);
  b.nested = false;
  for (const block of [{ pageId: 'other' }, { selectedLayerTreeIds: ['a', 'local:unknown'] },
    { activeLocalObjectId: 'l' }, { vectorEditNodeId: 'a' }, { activeToolbarMode: 'handoff' }]) {
    const saved = { ...state };
    Object.assign(state, block);
    assert.deepEqual(commands(), []);
    for (const action of items) engine.dispatch({scope: 'item', action});
    assert.deepEqual(calls, items);
    for (const key of Object.keys(block)) state[key] = saved[key];
  }
});

test('Edit Delete stays scoped to the current vector target and never falls back to deleting a layer', async () => {
  const { readFileSync } = await import('node:fs');
  const { viewerFunctionSource } = await import('./viewer-function-test-support.mjs');
  const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
  const state = { pageId: 'p', selectedId: 'path', activeCommentId: 'comment' };
  const path = { id: 'path', pageId: 'p' };
  let menu, writable = true;
  const calls = [];
  const env = {
    state, document: { body: { classList: { contains: () => false } } },
    viewerSessionAllowsMutation: () => writable, selectedNode: () => path,
    localObjectForId: id => id === path.id ? path : null,
    localObjectEffectivelyLocked: item => !!item.locked, nodeEffectivelyLocked: item => !!item.locked,
    isStrokeWidthProfileEditMode: () => !!state.strokeWidthProfileEditTargetId,
    deleteMixedSelectionCommand: () => { calls.push('layer'); return true; },
    deleteSelectedVectorPointsCommand: () => { calls.push('point'); return false; },
    deleteSelectedVectorWidthControl: () => { calls.push('width'); return true; },
    duplicateDocumentSelectionCommand: () => { calls.push('duplicate'); return true; },
  };
  const names = ['canEditSidebarSelection', 'sidebarSelectionCommand', 'runSidebarMainItemAction', 'runEditorShortcutCommand'];
  const api = Function(...Object.keys(env), names.map(name => viewerFunctionSource(source, name)).join('\n')
    + '\nreturn {sidebarSelectionCommand, runSidebarMainItemAction};')(...Object.values(env));
  const items = SIDEBAR_MAIN_SUBMENUS.edit.items.filter(row => ['selection.delete', 'selection.duplicate'].includes(row.action));
  createSidebarMainMenuUtils({ ...api, state, el: {}, SIDEBAR_MAIN_SUBMENUS: { edit: { items } },
    SIDEBAR_MAIN_NESTED_SUBMENUS: {}, editorUi: { connectMainMenu: value => { menu = value; } } });
  const item = label => menu.snapshot().submenus.edit.items.find(row => row.label === label);
  const act = row => menu.dispatch({ scope: 'item', action: row.action });
  const layerDelete = item('Delete'), duplicate = item('Duplicate');
  for (const local of [false, true]) {
    state.activeLocalObjectId = local ? path.id : '';
    const editKey = local ? 'localVectorEditObjectId' : 'vectorEditNodeId';
    state[editKey] = path.id;
    state.selectedVectorPointIndices = [];
    assert.equal(item('Duplicate').disabled, true);
    assert.equal(item('Delete').disabled, true);
    act(duplicate); act(layerDelete);
    assert.deepEqual(calls, []);
    state.selectedVectorPointIndices = [0];
    const pointDelete = item('Delete');
    assert.equal(pointDelete.disabled, false);
    act(layerDelete); act(pointDelete);
    assert.deepEqual(calls.splice(0), ['point', 'point']);
    state.strokeWidthProfileEditTargetId = (local ? 'local:' : 'document:') + path.id;
    state.vectorWidthSelectedControl = { objectId: path.id, controlIndex: 0 };
    const widthDelete = item('Delete');
    act(pointDelete); act(widthDelete);
    assert.deepEqual(calls.splice(0), ['width']);
    path.locked = true; act(widthDelete); path.locked = false;
    writable = false; act(widthDelete); writable = true;
    state.activeToolbarMode = 'handoff'; act(widthDelete); state.activeToolbarMode = 'design';
    state[editKey] = 'other'; act(layerDelete);
    state[editKey] = ''; state.strokeWidthProfileEditTargetId = ''; state.vectorWidthSelectedControl = null;
    act(pointDelete); act(widthDelete);
    assert.deepEqual(calls, []);
  }
  state.activeLocalObjectId = '';
  act(layerDelete); act(duplicate);
  assert.deepEqual(calls, ['layer', 'duplicate']);
});
