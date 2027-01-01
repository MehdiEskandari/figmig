import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {viewerFunctionSource} from './viewer-function-test-support.mjs';

const read=path=>readFile(new URL(path,import.meta.url),'utf8');
const [source,lifecycleSource,sidebarSource,cssSource,stateSource,definitionSource,definitionUi,definitionStore,aliasUi,managerSource,managerUi,managerStore,tableUi,renameUi,iconUi]=await Promise.all([
  read('../viewer-app.js'),read('../data/variable-lifecycle.js'),read('../src/components/organisms/SidebarNavigation.tsx'),read('../viewer.css'),read('../state/create-state.js'),
  read('./native-variable-definition-editor.js'),read('../src/components/organisms/VariableDefinitionEditor.tsx'),read('../src/features/variable-definition-editor/store.ts'),
  read('../src/features/variable-definition-editor/components/molecules/VariableDefinitionAliasPicker.tsx'),read('./native-variables-manager.js'),read('../src/components/organisms/VariablesManager.tsx'),
  read('../src/features/variables-manager/store.ts'),read('../src/features/variables-manager/components/molecules/VariablesManagerTable.tsx'),
  read('../src/features/variables-manager/components/atoms/VariablesManagerRenameField.tsx'),read('../src/features/variables-manager/components/atoms/VariableCreateIcon.tsx'),
]);
const body=name=>viewerFunctionSource(source,name);

test('definition replacement refreshes canonical maps, resolver and render caches',()=>{
  const install=body('installVariableDefinitionState'),publish=body('publishVariableDefinitionState'),replace=body('replaceVariableDefinitionState');
  for(const expression of [/variableCollections\.splice/,/variables\.splice/,/variableById\.clear\(\)/,/variableCollectionById\.clear\(\)/,/variableResolver = createVariableResolver/,/variableModeMapCache\.clear\(\)/,/variablePaintResolutionCacheRevision = -1/])assert.match(install,expression);
  assert.match(publish,/clearDerivedNodeCaches\(\{ preserveRasterAssets: true \}\)/);assert.match(publish,/invalidateInspector/);assert.match(publish,/nativeVariablesManager\?\.reconcile\(\)/);
  assert.match(replace,/installVariableDefinitionState/);assert.match(replace,/publishVariableDefinitionState/);
  const refresh=body('refreshAfterVariableDefinitionMutation');assert.match(refresh,/renderDesignFlyouts\(\)/);assert.match(refresh,/renderInspector\(\)/);assert.match(refresh,/renderCanvas\(false, \{[\s\S]*skipInspector: true/);
});
test('collection commands use one guarded native history and persistence port',()=>{
  const commit=body('commitVariablesManagerRecords'),factory=body('createNativeVariablesManagerDialog');
  assert.match(commit,/pushLocalHistorySnapshot\(historyLabel, \{historyDomain:'variables',isCurrent\}\)/);assert.match(commit,/replaceVariableDefinitionState\(result\.state\)/);
  assert.match(commit,/persistLocalScene\(\)/);assert.match(commit,/refreshAfterVariableDefinitionMutation\(\)/);assert.match(factory,/commit: commitVariablesManagerRecords/);
  assert.match(managerSource,/createVariableCollectionDefinition\(definitions/);assert.match(managerSource,/modeName: 'Mode 1'/);
  assert.match(managerSource,/sameSource\(createCohort\.source\)/);assert.match(managerSource,/ports\.historyHead\(\) === createCohort\.historyHead/);
  assert.doesNotMatch(source,/function createVariablesManagerCollection\(/);
});
test('history and local persistence carry canonical definitions and restore their records',()=>{
  assert.match(body('createLocalHistorySnapshot'),/variableState: variableDefinitionStateForStorage\(\)/);
  assert.match(body('persistLocalScene'),/variableDefinitionPersistenceState/);assert.match(body('restoreLocalScene'),/mergePersistedLocalVariableDefinitionState/);
  assert.match(body('restoreLocalScene'),/\{ invalidate: false \}/);
});
test('Atomic collection controls own Create, bounded rename and empty presentation',()=>{
  assert.match(managerUi,/aria-label="Create collection"/);assert.match(managerUi,/data-design-variables-create-collection="true"/);
  assert.match(renameUi,/data-design-variable-collection-rename-input/);assert.match(renameUi,/'Collection name'/);assert.match(renameUi,/maxLength=\{4096\}/);
  assert.match(managerSource,/No variables in this collection\./);assert.doesNotMatch(lifecycleSource,/name: 'Mode 1'/);
});
test('collection navigation and recovered options retain their order and CSS geometry',()=>{
  assert.match(managerStore,/collectionScope:'LOCAL',sorted:false/);assert.doesNotMatch(stateSource,/variablesManagerCollectionScope:|variablesManagerCollectionsSorted:/);
  assert.match(managerUi,/role="region" aria-label="Variable collections"/);assert.match(managerUi,/className="design-variables-collection-list" role="grid"/);
  const options=['All collections','Created in this file','Sort collections A to Z'];assert.ok(options.every((label,index)=>!index||managerUi.indexOf(label)>managerUi.indexOf(options[index-1])));
  for(const label of ['Rename collection','Export modes','Delete collection'])assert.ok(managerUi.includes(label));
  assert.match(cssSource,/\.design-variables-manager-body \{[\s\S]*grid-template-columns: 240px minmax\(0, 1fr\)/);
  assert.match(cssSource,/\.design-variables-collection-options \{[\s\S]*width: 181px/);
});
test('React rail open state retains native close focus and its session fence',()=>{
  assert.match(sidebarSource,/id="sidebar-left-rail-variables-trigger"[^>]+aria-haspopup="dialog"[^>]+aria-expanded=\{snapshot.variablesOpen\}/);
  assert.match(sidebarSource,/run\(\{ type: 'toggle-variables' \}\)/);assert.match(body('syncVariablesManagerRailTrigger'),/FigmigEditorUI.publishSidebar\(\)/);
  assert.match(body('closeVariablesManager'),/sidebarLeftRailVariablesTrigger\?\.focus/);assert.match(body('closeVariablesManager'),/variablesManagerSessionRevision !== revision/);
  assert.match(source,/case 'toggle-variables':[\s\S]*openVariablesManager\('', \{ returnFocus: 'rail' \}\)/);
});
test('six authored create icons route to the canonical native definition command',()=>{
  const types=[...iconUi.matchAll(/value:'(COLOR|NUMBER|STRING|BOOLEAN|TIMING|EASING)'/g)].map(match=>match[1]);
  assert.deepEqual(types,['COLOR','NUMBER','STRING','BOOLEAN','TIMING','EASING']);assert.match(managerUi,/aria-label="Create variable button"/);
  assert.match(managerUi,/kind:'create-variable',type:type.value/);assert.match(managerSource,/createVariableDefinition\(definitions, collection.id/);
  assert.match(managerSource,/label = 'create variable'/);assert.match(managerSource,/openDefinition\(offer, result.variable.id, null, true\)/);
});
test('rows hand off to the independent React Details and Scope owner through adopted native receipts',()=>{
  const open=body('openVariablesManagerVariableEditor');assert.match(open,/variableById\.get\(variableId\)/);assert.match(open,/nativeVariableDefinitionEditor\.open\(variable,trigger/);
  assert.match(open,/options\.beforeRender\(adoptedReceipt\)/);assert.match(open,/return guarded && result \? adoptedReceipt : result/);
  assert.match(tableUi,/data-design-variable-edit=\{row.id\}/);assert.match(definitionUi,/role="dialog"/);assert.match(definitionUi,/VariableDefinitionModeValue/);
  assert.match(definitionUi,/snapshot\.scopes\.map/);assert.match(definitionStore,/tab:'details'/);assert.doesNotMatch(source,/function variablesManagerVariableEditorMarkup\(/);
});
test('Details, direct values, publishing and scopes retain their guarded native definition history',()=>{
  const commit=body('commitVariablesManagerVariableMutation');assert.match(commit,/historyDomain: 'variables', isCurrent: options\.isCurrent/);
  assert.match(commit,/replaceVariableDefinitionState\(result\.state\)/);assert.match(commit,/persistLocalScene\(\)/);assert.match(commit,/refreshAfterVariableDefinitionMutation\(\)/);
  for(const name of ['renameVariableDefinition','setVariableDescriptionDefinition','setVariablePublishabilityDefinition','setVariableScopesDefinition','setVariableModeValueDefinition'])assert.ok(definitionSource.includes(name));
});
test('mode context menus retain all native commands, readonly guards and recovered size',()=>{
  const actions=[...managerUi.matchAll(/data-design-variables-mode-action="([^"]+)"/g)].map(match=>match[1]);
  assert.deepEqual(actions,['duplicate','rename','set-default','move-left','move-right','import','export','delete']);
  assert.match(managerUi,/collection\?\.modesEditable\|\|snapshot.modes.length<=1/);assert.match(tableUi,/onContextMenu=/);assert.match(tableUi,/data-design-variables-mode-header=\{mode.id\}/);
  assert.match(managerUi,/width=kind==='mode'\?136:192,height=kind==='mode'\?259:218/);
  assert.match(cssSource,/\.design-variables-mode-context-menu \{[\s\S]*width: 136px;[\s\S]*height: 259px;/);
});
test('mode JSON services keep complete values, bounded imports and late-result fences',()=>{
  assert.match(managerSource,/kind: 'figmig-variable-mode'/);assert.match(managerSource,/variableId: variable.id/);assert.match(managerSource,/resolvedType: typeOf\(variable\)/);
  assert.match(managerSource,/file.size > 4 \* 1024 \* 1024/);assert.match(managerSource,/payload.values.length > 20000/);
  assert.match(managerSource,/const raw = await file.text\(\);\s*if \(!current\(\)\) return;/);assert.match(managerSource,/new AbortController/);
  assert.match(managerSource,/offer.view\?\.collection\?\.record === collection/);assert.match(body('createNativeVariablesManagerDialog'),/input.accept='application\/json,.json'/);
});
test('mode reorder is native while drag and collision-free bounded widths belong to Zustand',()=>{
  assert.match(managerSource,/reorderVariableModeDefinition\(definitions, collection.id, mode.id, command.index\)/);
  assert.match(managerStore,/JSON.stringify\(\[collectionId,modeId\]\)/);assert.match(managerStore,/Math.round\(Math.min\(520,Math.max\(160,/);
  assert.match(tableUi,/data-design-variables-mode-col=\{mode.id\}/);assert.match(tableUi,/setPointerCapture\(event.pointerId\)/);assert.match(tableUi,/onPointerCancel=/);
  assert.match(tableUi,/text\/x-figmig-variable-mode/);assert.match(tableUi,/endDrag\(true\)/);assert.doesNotMatch(stateSource,/variablesManagerDraggingModeId:|variablesManagerModeColumnWidths:/);
  assert.match(cssSource,/\.design-variables-mode-resize \{[\s\S]*cursor: col-resize/);
});
test('variable menus preserve command order and never expose clipboard records to Zustand',()=>{
  const actions=[...managerUi.matchAll(/data-design-variables-variable-action="([^"]+)"/g)].map(match=>match[1]);assert.deepEqual(actions,['copy','paste','new-group','edit','duplicate','delete']);
  assert.match(managerSource,/clipboard = copy\(variable\)/);assert.match(managerSource,/deleteVariableDefinition\(definitions, variable.id\)/);assert.match(managerSource,/label = 'delete variable'/);
  assert.match(managerUi,/disabled=\{!variableEditable\}/);assert.match(managerStore,/readonly hasClipboard:boolean/);assert.doesNotMatch(managerStore,/clipboard:\s|ClipboardVariable/);
  assert.match(cssSource,/\.design-variables-variable-context-menu \{[\s\S]*width: 192px;[\s\S]*min-height: 218px;/);
});
test('React aliases and code syntax retain validated native definition commands',()=>{
  assert.match(definitionSource,/candidate\.id!==record\.id/);assert.match(definitionSource,/candidate\.isSoftDeleted!==true/);assert.match(definitionSource,/setVariableCodeSyntaxDefinition/);
  assert.match(definitionSource,/'detach variable alias'/);assert.match(definitionUi,/data-design-variable-editor-code-platform/);assert.match(aliasUi,/data-design-variable-editor-alias-search/);
  assert.match(aliasUi,/data-design-variable-editor-alias-direct/);assert.match(aliasUi,/disabled=\{option\.disabled\}/);
  assert.doesNotMatch(source,/const variableEditorAliasOption|const variableEditorAliasDirect|commitVariablesManagerVariableEditorField/);
});
test('independent Inspector binding uses the scoped React form and preserves native value/history authority',async()=>{
  const open=body('openVariablesManagerBindingCreation'),value=body('variableModeValueForBindingCreation'),complete=body('completeVariablesManagerPendingBinding');
  const creator=await read('./native-variable-binding-creation.js');
  assert.doesNotMatch(stateSource,/variableBindingCreationDraft/);assert.match(open,/nativeVariableBindingCreation.open\(pendingBinding,anchor\)/);
  assert.match(creator,/value:String\(pending.sourceValue\?\?''\)/);assert.match(creator,/ports.bindingValue\(offer.pending.resolvedType,draft.value\)/);
  assert.match(creator,/values:collection.modes.map/);assert.match(creator,/ports.commit\(result,'create variable',current\)/);
  assert.match(creator,/ports.bind\(offer.pending/);assert.match(value,/\['', '0', 'false', 'no', 'off'\]/);
  for(const name of ['applyTextContentVariable','applyFontStyleVariable','applyComponentPropertyVariable','setNodeChoice'])assert.ok(complete.includes(name));
  assert.match(body('preferredVariableBindingCreationCollection'),/FigmigEditorUI\?\.variablesManagerCollectionId\?\./);
});
test('paint variable creation retains the existing canonical builder and atomic consumer handoff',()=>{
  const block=body('commitStyleVariableCreateDialog');assert.match(block,/createVariableDefinition\(definitionState, collection.id/);
  assert.match(block,/type: 'VARIABLE_ALIAS', id: aliasId/);assert.match(block,/replaceVariableDefinitionState\(created.state, \{ mirrorRealtime: false, invalidate: false \}\)/);
  assert.match(block,/colorVariableId: created.variable.id/);assert.equal([...source.matchAll(/function nextLocalVariableId\(/g)].length,1);
});
test('only the manager protocol remains in native UI state and every superseded owner is retired',()=>{
  const fields=[...stateSource.matchAll(/^    (variablesManager\w+):/gm)].map(match=>match[1]);assert.deepEqual(fields,['variablesManagerOpen']);
  for(const name of ['variablesManagerPopoverMarkup','createVariablesManagerCollection','createVariablesManagerVariable','commitVariablesManagerModeRename','beginVariablesManagerModeColumnResize'])assert.doesNotMatch(source,new RegExp(`function ${name}\\(`));
  assert.doesNotMatch(source,/data-design-variables-(?:mode-action|variable-action|create-type|mode-resize)/);
  assert.match(body('renderDesignFlyouts'),/nativeVariablesManager\?\.reconcile\(\)/);assert.match(body('renderDesignFlyouts'),/setDesignFlyoutHtml\(''\)/);
});
