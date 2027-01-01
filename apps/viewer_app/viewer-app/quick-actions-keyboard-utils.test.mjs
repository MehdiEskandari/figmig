import assert from 'node:assert/strict';
import test from 'node:test';
import { quickActionsToggleShortcutFromEditableTarget } from './quick-actions-keyboard-utils.js';
import { react, toolbarHarness, eventFor, nativeFunction, viewerSource } from './quick-toolbar-test-support.mjs';

// Retain the old keyboard acceptance cases against the actual React owner.
// DOM focus/layout comes from the source and production browser fixtures.
test('roving result focus enters at the first or last enabled row', () => {
  assert.equal(react.toolbarRovingIndex(4, -1, 'ArrowDown'), 0);
  assert.equal(react.toolbarRovingIndex(4, -1, 'ArrowUp'), 3);
});
test('roving result focus wraps and supports Home and End', () => {
  assert.equal(react.toolbarRovingIndex(4, 3, 'ArrowDown'), 0);
  assert.equal(react.toolbarRovingIndex(4, 0, 'ArrowUp'), 3);
  assert.equal(react.toolbarRovingIndex(4, 2, 'Home'), 0);
  assert.equal(react.toolbarRovingIndex(4, 1, 'End'), 3);
  assert.equal(react.toolbarRovingIndex(0, -1, 'ArrowDown'), -1);
});
test('category-tab focus wraps left and right', () => {
  const h=toolbarHarness();h.setToolbarMenuOpen('actions');
  h.keys('ArrowLeft','tab','all');assert.equal(h.state().category,'plugins');
  h.keys('ArrowRight','tab','plugins');assert.equal(h.state().category,'all');
  h.keys('ArrowRight','tab','assets');assert.equal(h.state().category,'plugins');
});
test('query filtering is case-insensitive, selection-aware capabilities stay authoritative', async () => {
  const h=toolbarHarness({actions:{'selection.flatten':false}});h.setToolbarMenuOpen('actions');
  h.state().setQuery('  FLATTEN  ');assert.deepEqual(h.rows().map(row=>row.id),['selection.flatten']);
  assert.equal(h.state().activeAction,'');assert.match(h.markup(),/aria-disabled="true"[^>]*data-quick-action-id="selection.flatten"/);
  assert.equal(await h.state().dispatch({kind:'action',id:'selection.flatten',modifiers:{}}),false);assert.deepEqual(h.calls,[]);
  const capabilities=nativeFunction('getQuickActionsCapabilities');
  assert.match(capabilities,/selectedInspectorSelectionModel\(\)/);
  assert.match(capabilities,/'selection\.select-matching': hasDocumentSelection && quickActionsMatchingLayerCount\(selected\) > 1/);
  assert.match(capabilities,/'selection\.flatten': hasDocumentSelection && canFlattenNodeSelection\(selected\)/);
  assert.match(capabilities,/'vector\.split': canSplitVectorSelection\(selected\)/);
  assert.match(capabilities,/'selection\.rasterize': canRasterize/);
});
test('panel-local keyboard owner handles focus, Enter, Escape, and disabled rows', async () => {
  const h=toolbarHarness({actions:{'selection.flatten':false}});h.setToolbarMenuOpen('actions');
  h.state().setQuery('flatten');const enter=h.keys('Enter');await enter.done();assert.equal(enter.event.prevented,true);assert.deepEqual(h.calls,[]);
  h.state().setQuery('flip horizontal');const enabled=h.keys('Enter');await enabled.done();
  assert.equal(h.calls.length,1);assert.equal(h.calls[0].id,'selection.flip-horizontal');assert.equal(h.state().menus.toolbar,'');
  h.setToolbarMenuOpen('actions');const escape=h.keys('Escape');assert.equal(escape.event.prevented,true);assert.equal(escape.event.stopped,true);
  assert.equal(h.state().menus.toolbar,'');assert.equal(h.state().focus.selector,'[data-quick-tool="actions"]');
});
test('Cmd K invocation retains one shared editor command path', () => {
  assert.match(viewerSource,/key === 'k'\) return 'toolbar\.actions'/);
  assert.match(viewerSource,/case 'toolbar\.actions':\s*setToolbarMenuOpen\('actions'\)/);
  for(const modifiers of [{metaKey:true},{ctrlKey:true}]){const h=toolbarHarness(),event=eventFor('k',{},modifiers);h.handleEditorShortcutKeydown(event);assert.equal(h.state().menus.toolbar,'actions');assert.equal(event.prevented,true);}
});
test('the open Actions search owns only the exact repeated Cmd or Ctrl K toggle', () => {
  const base={panelOpen:true,targetInsidePanel:true,key:'k'};
  for(const modifiers of [{metaKey:true},{ctrlKey:true}])assert.equal(quickActionsToggleShortcutFromEditableTarget({...base,...modifiers}),true);
  for(const change of [{shiftKey:true},{altKey:true},{key:'f'},{panelOpen:false},{targetInsidePanel:false}])assert.equal(quickActionsToggleShortcutFromEditableTarget({...base,metaKey:true,...change}),false);
  const h=toolbarHarness();h.setToolbarMenuOpen('actions');const event=eventFor('k',h.search,{metaKey:true});h.handleEditorShortcutKeydown(event);
  assert.equal(h.state().menus.toolbar,'');assert.equal(event.prevented,true);assert.match(h.markup(),/aria-expanded="false" aria-controls="quick-actions-results"/);
});
test('Actions completes open, focus, repeated shortcut close, filter, Escape, and reset lifecycle', () => {
  const h=toolbarHarness();h.setToolbarMenuOpen('actions');assert.equal(h.state().focus.selector,'[data-quick-actions-search]');
  h.handleEditorShortcutKeydown(eventFor('k',h.search,{metaKey:true}));assert.equal(h.state().menus.toolbar,'');
  h.setToolbarMenuOpen('actions');h.state().setQuery('locofy');assert.deepEqual(h.rows().map(row=>row.label),['Locofy Lightning - Figmig to Code in a flash']);assert.match(h.markup(),/1 result available\./);
  h.keys('Escape');assert.equal(h.state().focus.selector,'[data-quick-tool="actions"]');assert.doesNotMatch(h.markup(),/aria-activedescendant=/);
  h.setToolbarMenuOpen('actions');assert.equal(h.state().query,'');assert.equal(h.rows().length,13);assert.match(h.markup(),/13 results available\./);
});
test('ordinary editable fields still suppress the palette shortcut', () => {
  const h=toolbarHarness(),event=eventFor('k',h.input,{metaKey:true});h.handleEditorShortcutKeydown(event);
  assert.equal(h.state().menus.toolbar,'');assert.equal(event.prevented,false);
});
test('Actions category arrows synchronize focus, selection, tab order, and filtered results', () => {
  const h=toolbarHarness();h.setToolbarMenuOpen('actions');h.state().setQuery('locofy');
  for(const [from,to,count] of [['all','assets',0],['assets','plugins',1],['plugins','all',1]]){
    const {event}=h.keys('ArrowRight','tab',from);assert.equal(event.prevented,true);assert.equal(h.state().category,to);assert.equal(h.rows().length,count);
    assert.equal(h.state().focus.selector,`[data-quick-actions-tab="${to}"]`);
    assert.match(h.markup(),new RegExp(`aria-selected="true" tabindex="0" data-quick-actions-tab="${to}"`));
  }
  h.keys('ArrowLeft','tab','all');assert.equal(h.state().category,'plugins');assert.equal(h.state().query,'locofy');
});
test('Actions list navigation keeps Search editable and synchronizes active descendant, execution, count, and reset', async () => {
  const h=toolbarHarness();h.setToolbarMenuOpen('actions');assert.match(h.markup(),/role="combobox" aria-autocomplete="list" aria-expanded="true" aria-controls="quick-actions-results" aria-activedescendant="quick-actions-option-1"/);
  h.keys('ArrowDown');assert.equal(h.state().focus.revealOnly,true);assert.match(h.markup(),/aria-activedescendant="quick-actions-option-2"/);
  h.keys('ArrowUp');assert.match(h.markup(),/aria-activedescendant="quick-actions-option-1"/);
  h.state().setQuery('locofy');const active=h.state().activeAction;assert.equal(h.rows().length,1);
  for(const key of ['Home','End','ArrowLeft','ArrowRight',' ']){const {event}=h.keys(key);assert.equal(event.prevented,false,key);assert.equal(h.state().activeAction,active);}
  const enter=h.keys('Enter');await enter.done();assert.equal(h.calls[0].kind,'plugin');assert.equal(h.calls[0].id,active);assert.equal(h.state().menus.toolbar,'');
  h.setToolbarMenuOpen('actions');h.keys('End','row',h.state().activeAction);assert.equal(h.state().activeAction,h.rows().at(-1).id);assert.equal(h.state().focus.revealOnly,false);
  h.keys('Home','row',h.state().activeAction);assert.equal(h.state().activeAction,h.rows()[0].id);
  h.state().setQuery('no-match');assert.equal(h.state().activeAction,'');assert.match(h.markup(),/0 results available\./);assert.doesNotMatch(h.markup(),/aria-activedescendant=/);
  h.keys('Escape');h.setToolbarMenuOpen('actions');assert.equal(h.state().query,'');assert.equal(h.rows().length,13);
});
