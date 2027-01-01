import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

import { build } from 'esbuild';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { createAssetsContractHarness } from './assets-react-test-utils.mjs';
import { createAssetsReactAdapter } from './assets-react-adapter.js';
import { createCommentsDomainController } from './comments-domain-controller.js';
import { fileURLToPath } from 'node:url';
const { outputFiles } = await build({
  stdin: { contents: "export * from './src/features/keyboard-shortcuts/data'; export * from './src/features/keyboard-shortcuts/policy'; export * from './src/features/keyboard-shortcuts/store'; export {createCommentsStore} from './src/features/comments/store';", resolveDir: fileURLToPath(new URL('../', import.meta.url)) },
  bundle: true, write: false, platform: 'node', format: 'esm',
});
const { KEYBOARD_SHORTCUT_DEFAULT_LAYOUT_ID, KEYBOARD_SHORTCUT_LAYOUTS, KEYBOARD_SHORTCUT_TABS, keyboardShortcutEventMatchesBinding, keyboardShortcutRowPresentation, createKeyboardShortcutsStore, createCommentsStore } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const menuSource = readFileSync(new URL('./menu-data.js', import.meta.url), 'utf8');
const clipboardSource = readFileSync(new URL('./clipboard-controller.js', import.meta.url), 'utf8');
const viewerCss = readFileSync(new URL('../viewer.css', import.meta.url), 'utf8');
const cursorFiles = new Set(readdirSync(new URL('../cursors/', import.meta.url)));

const shortcutRows = (tab) => (tab.columns || [])
  .flat()
  .filter((item) => item?.label && item.type !== 'category');

test('shortcut drawer keeps the live Figma tab and row inventory', () => {
  assert.deepEqual(
    KEYBOARD_SHORTCUT_TABS.map(({ id }) => id),
    [
      'essential',
      'tools',
      'view',
      'zoom',
      'text',
      'shape',
      'selection',
      'cursor',
      'edit',
      'transform',
      'arrange',
      'components',
      'layout',
    ],
  );
  assert.deepEqual(
    Object.fromEntries(KEYBOARD_SHORTCUT_TABS.map((tab) => [tab.id, shortcutRows(tab).length])),
    {
      essential: 3,
      tools: 13,
      view: 12,
      zoom: 12,
      text: 13,
      shape: 12,
      selection: 14,
      cursor: 7,
      edit: 12,
      transform: 9,
      arrange: 12,
      components: 7,
      layout: 0,
    },
  );
  assert.equal(KEYBOARD_SHORTCUT_TABS.flatMap(shortcutRows).length, 126);
  assert.equal(
    KEYBOARD_SHORTCUT_TABS.flatMap((tab) => (tab.columns || []).flat())
      .filter((item) => item?.type === 'category').length,
    8,
  );
  for (const tab of KEYBOARD_SHORTCUT_TABS) {
    const labels = shortcutRows(tab).map(({ label }) => label);
    assert.equal(new Set(labels).size, labels.length, `${tab.id} has duplicate row labels`);
  }
});

test('layout picker keeps the exact live Figma choices and default', () => {
  assert.equal(KEYBOARD_SHORTCUT_DEFAULT_LAYOUT_ID, 'US_QWERTY');
  assert.deepEqual(
    KEYBOARD_SHORTCUT_LAYOUTS.map(({ label }) => label),
    [
      'Chinese',
      'Danish',
      'Finnish',
      'French AZERTY',
      'German QWERTZ',
      'Italian',
      'Japanese (Kana)',
      'Korean',
      'Norwegian',
      'Portuguese',
      'Spanish',
      'Spanish (Latin America)',
      'Swedish',
      'U.K. (Mac)',
      'U.K. (PC)',
      'U.S. Dvorak',
      'U.S. QWERTY',
      'Generic',
    ],
  );
  assert.equal(KEYBOARD_SHORTCUT_LAYOUTS.length, 18);
  assert.equal(KEYBOARD_SHORTCUT_LAYOUTS.every(({ rows }) => rows.length === 5), true);
});

test('every literal key resolver command is handled by the editor command runner', () => {
  const resolver = viewerSource.match(
    /function shortcutCommandForKeydown\(event\) \{([\s\S]*?)\n    \}\n\n    function runLayerNavigationShortcutCommand/,
  )?.[1] || '';
  const runner = viewerSource.match(
    /function runEditorShortcutCommand\(commandId, event = null\) \{([\s\S]*?)\n    \}\n\n    function shortcutCommandForKeydown/,
  )?.[1] || '';
  assert.notEqual(resolver, '', 'shortcut resolver source was not found');
  assert.notEqual(runner, '', 'shortcut runner source was not found');

  const commands = new Set(
    [...resolver.matchAll(/'([a-z][a-z0-9-]*\.[a-z0-9.-]+)'/g)].map((match) => match[1]),
  );
  const cases = new Set([...runner.matchAll(/case '([^']+)'/g)].map((match) => match[1]));
  assert.deepEqual([...commands].filter((command) => !cases.has(command)), []);
  assert.equal(commands.size >= 160, true);
});

test('typed shortcut feedback derives learned and animation state without replacing row contents', () => {
  const rowId = 'tools:move-tool:0:0', learned = new Set([rowId]);
  const first = keyboardShortcutRowPresentation(rowId, learned, { type: 'row', rowId, mode: 'first', nonce: 1 });
  assert.equal(first.learned, false); assert.equal(first.feedbackMode, 'first');
  const repeat = keyboardShortcutRowPresentation(rowId, learned, { type: 'row', rowId, mode: 'repeat', nonce: 2 });
  assert.equal(repeat.learned, true); assert.equal(repeat.feedbackMode, 'repeat'); assert.notEqual(first.nonce, repeat.nonce);
  assert.equal(keyboardShortcutRowPresentation(rowId, learned, null).learned, true);
  const rowsSource = readFileSync(new URL('../src/components/organisms/ShortcutColumns.tsx', import.meta.url), 'utf8');
  assert.match(rowsSource, /<ShortcutRow key=\{rowId\}/);
  assert.doesNotMatch(rowsSource, /innerHTML|dangerouslySetInnerHTML/);
});

test('React shortcut tab state keeps selection and keyboard focus coherent without a legacy renderer', () => {
  const store = createKeyboardShortcutsStore({ storage: null });
  store.getState().connect({ closeOtherMenus() {}, restoreHelpFocus() {}, isEditableTarget() { return false; }, shortcutCommand() { return ''; }, markFeedbackEvent() {} });
  store.getState().openPanel(); store.getState().selectTab('tools', { focusTab: true });
  assert.equal(store.getState().tab, 'tools'); assert.equal(store.getState().focus.id, 'tools');
  store.getState().navigateTab('End'); assert.equal(store.getState().tab, 'layout');
  const drawerSource = readFileSync(new URL('../src/components/organisms/KeyboardShortcutsDrawer.tsx', import.meta.url), 'utf8');
  assert.match(drawerSource, /<Fragment key=\{entry.id\}/);
  assert.match(drawerSource, /aria-selected=\{entry.id === state.tab\}/);
  assert.match(drawerSource, /tabIndex=\{entry.id === state.tab \? 0 : -1\}/);
  assert.doesNotMatch(drawerSource, /innerHTML|dangerouslySetInnerHTML/);
  assert.match(viewerCss, /\.keyboard-shortcuts-panel\s*\{[\s\S]*?isolation:\s*isolate;[\s\S]*?will-change:\s*opacity;/);
  store.getState().disconnect();
});

test('visibility shortcut has one mixed-selection-aware command owner', () => {
  assert.equal(
    viewerSource.match(/case 'selection\.toggle-visibility'/g)?.length || 0,
    1,
  );
  const start = viewerSource.indexOf("case 'selection.toggle-visibility':");
  const end = viewerSource.indexOf("case 'selection.toggle-lock':", start);
  assert.ok(start >= 0 && end > start);
  const commandOwner = viewerSource.slice(start, end);
  assert.match(commandOwner, /selectedSingleLocalVisibilityShortcutTarget\(\)/);
  assert.match(commandOwner, /toggleSelectedLocalVisibilityShortcut\(selectedLocal\)/);
  assert.match(commandOwner, /toggleSelectionVisibilityCommand\(\)/);
});

test('context-only shortcuts are wired at their document and local gesture paths', () => {
  assert.equal(keyboardShortcutEventMatchesBinding(
    { key: 'Alt', code: 'AltLeft', altKey: true, ctrlKey: false, shiftKey: false, metaKey: false },
    [{ type: 'key', label: '⌥', variant: 'single' }],
  ), false, 'modifier-only rows are learned by actual gesture owners');
  assert.match(viewerSource, /triggerKeyboardShortcutFeedbackForLabel\('selection', 'Deep select'\)/);
  assert.match(viewerSource, /triggerKeyboardShortcutFeedbackForLabel\('cursor', 'Deep select'\)/);
  assert.match(viewerSource, /'Deep select within rectangle'/);
  assert.match(viewerSource, /shortcutFeedbackFromCenter: false/);
  assert.match(viewerSource, /shortcutFeedbackProportional: false/);
  assert.match(viewerSource, /const cropImage = !multiResize && primaryResizeModifier && imageFillIndex >= 0/);
  assert.match(viewerSource, /const ignoreConstraints = primaryResizeModifier && !cropImage/);
  assert.match(viewerSource, /imageCropTransformForFixedSourceWorldRect/);
  const resize = viewerFunctionSource(viewerSource, 'updateNodeResize');
  assert.match(resize, /state\.nodeResize\.layoutResizeRootId && !ignoreConstraints[\s\S]*canvasResizeLayoutEntries\(/);
  assert.match(resize, /multiResize\s*\? \(ignoreConstraints\s*\? \[\]\s*:\s*\(multiResizeRootEntries \|\| \[\]\)\.flatMap/);
  assert.match(resize, /ignoreConstraints\s*\? \[\]\s*:\s*layoutEntries \?\? childConstraintResizeEntries\(/);

  assert.equal(
    (viewerSource.match(/altDuplicateRequested = event\.altKey === true/g) || []).length >= 2,
    true,
    'document and local Alt-duplicate paths must track the held modifier',
  );
  assert.match(viewerSource, /function restoreAltDuplicateNodeDragToOriginal\(dragState\)/);
  assert.match(viewerSource, /function restoreAltDuplicateLocalDragToOriginal\(dragState\)/);

  assert.match(viewerSource, /function swapSelectedComponentInstance\(sourceId\)/);
  assert.match(
    viewerSource,
    /function insertComponentInstanceFromBrowser\(sourceId, options = \{\}\)[\s\S]*?scenePointFromClient\([\s\S]*?stageRect\.left \+ stageRect\.width \/ 2/,
  );
  assert.doesNotMatch(viewerSource, /viewerCanvasCenterWorldPoint\(\)/);
  const entry={id:'source',nodeId:'source',kind:'standalone',name:'Source',variantIds:[],propNames:[],searchText:'source'};
  const h=createAssetsContractHarness({entries:[entry]}),insertions=[];
  const methods=['publishAssets','publishAssetsSelection','isAssetsActive','openAssetsSettings','openAssetsDetails','closeAssetsDetails','hasExpandedComponent','changeComponentDisclosure','cancelAssetsDrag','focusAssetsSearch'];
  const editorUi=Object.fromEntries(methods.map(name=>[name,()=>{}]));editorUi.connectAssets=engine=>h.state().connect(engine);
  createAssetsReactAdapter({getContext:()=>h.context,presentation:h.presentation,getSelection:h.engine.selection,insert:(id,options)=>{insertions.push([id,options]);return 'instance';},published(){},focusCanvas(){},editorUi});
  for(const file of ['AssetsResult','ComponentBrowserRow']){
    const uiSource=readFileSync(new URL(`../src/components/molecules/${file}.tsx`,import.meta.url),'utf8');
    const marker='onClick={event=>{event.stopPropagation();store.getState().insert(';
    const start=uiSource.indexOf(marker),end=uiSource.indexOf('}}',start);assert.ok(start>=0&&end>start,`${file} must keep an explicit insertion click owner`);
    const item={sourceId:'source',sourceVersion:h.presentation.sourceVersion('source')};
    const handler=new Function('store','item','row',`return ${uiSource.slice(start+'onClick={'.length,end+1)}`)(h.store,item,item);
    for(const altKey of [false,true]){let stopped=0;handler({altKey,stopPropagation:()=>stopped++});assert.equal(stopped,1);assert.deepEqual(insertions.at(-1),['source',{swapSelected:altKey}]);}
  }
  assert.equal(insertions.length,4,'Each actual React click owner dispatches exactly one native insertion or swap');
  assert.match(viewerSource, /document\.addEventListener\('keydown', updateVectorBendModifier, true\)/);
  assert.match(viewerSource, /document\.addEventListener\('keyup', updateVectorBendModifier, true\)/);
  assert.match(viewerSource, /activateVectorEditSubtool\(vectorBendModifierPreviousTool/);
});

test('Option measurement and Enter image editing use real editor modes with reset paths', () => {
  assert.match(viewerSource, /function devModeMeasurementEnabled\(\)/);
  assert.match(
    viewerSource,
    /state\.activeToolbarMode === 'design' && devModeMeasurementAltActive/,
  );
  assert.match(
    viewerSource,
    /if \(devModeMeasurementEnabled\(\)\) \{\s*updateDevModeMeasurementAtClientPoint/,
  );
  assert.match(
    viewerSource,
    /else if \(!nextActive\) \{\s*clearDevModeMeasurement\(\)/,
  );

  assert.match(
    viewerSource,
    /nodeHasVisibleImageFill\(selectedNode\(\)\)\) return 'image\.enter-edit'/,
  );
  assert.match(viewerSource, /case 'image\.enter-edit':/);
  assert.match(viewerSource, /enterImageToolbarMode\('crop'\)/);
  assert.match(
    viewerSource,
    /if \(event\.key === 'Escape' && state\.imageToolbarMode\)[\s\S]*closeImageToolbarMode/,
  );
});

test('annotation and paste-over shortcuts route to real persisted behavior', async () => {
  assert.match(viewerSource, /if \(noPrimary && !event\.altKey && !event\.shiftKey && key === 'y'\) return 'tool\.annotation'/);
  assert.match(viewerSource, /if \(noPrimary && !event\.altKey && event\.shiftKey && key === 'y'\) return 'view\.toggle-annotations'/);
  assert.match(viewerSource, /setActiveTool\('annotation'/);
  assert.doesNotMatch(
    viewerSource.match(/function activateAnnotationShortcutCommand\(\) \{([\s\S]*?)\n    \}/)?.[1] || '',
    /setActiveTool\('text'/,
  );
  await assertAnnotationCommandPersistence();
  assert.match(menuSource, /action: 'view\.toggle-annotations'/);
  assert.match(viewerCss, /--figma-cursor-comment: url\("\.\/cursors\/comment\.svg"\) 5 23, crosshair/);
  assert.match(viewerCss, /\.viewport\.is-vector-edit-bend[^}]*cursor: url\("\.\/cursors\/bend\.svg"\) 8 8, crosshair/);
  assert.doesNotMatch(
    viewerCss,
    /figma-cursor-(comment|hand-closed|pencil|scale|text)@|figma-vector-(bend|cut|lasso|paint|shape-builder)@/,
  );

  assert.match(viewerSource, /case 'clipboard\.paste-over-selection'/);
  assert.match(menuSource, /action: 'clipboard\.paste-over-selection'/);
  assert.match(clipboardSource, /mode === 'over-selection'/);
  assert.match(clipboardSource, /pasteOverTarget\.x/);
  assert.match(clipboardSource, /pasteOverTarget\.y/);
});

test('Ungroup preserves the promoted children as a multi-selection', () => {
  assert.match(
    viewerSource,
    /finalizeMixedHierarchyMutationSelection\(promotedKeys, affectedParentKeys\[0\] \|\| '', page, preferredKey\)/,
  );
  assert.match(
    viewerSource,
    /const refreshedPage = pageById\.get\(page\?\.id\) \|\| page;\s*const activeTree = buildLayerTreeForPage\(refreshedPage\)/,
  );
});

test('selection export rasterizes only selected branches', () => {
  assert.match(viewerSource, /const targetNodeIds = new Set\(target\.nodeIds \|\| \[\]\)/);
  assert.match(viewerSource, /exportSceneNodesForTarget\(sceneNodes, targetNodeIds,[\s\S]*nodeIsDescendantOf/);
  assert.match(
    viewerSource,
    /renderSceneDocumentMarkup\([\s\S]*?exportSceneNodes,/,
  );
});

test('every cursor URL used by the editor resolves to a shipped asset', () => {
  const references = [...viewerCss.matchAll(/\.\/cursors\/([^"\)]+)/g)].map((match) => match[1]);
  assert.equal(references.length > 0, true);
  assert.deepEqual(
    [...new Set(references)].filter((filename) => !cursorFiles.has(filename)),
    [],
  );
  for (const tool of ['lasso', 'paint', 'bend', 'cut', 'shape-builder']) {
    const start = viewerCss.indexOf(`.viewport.is-vector-edit-${tool} .scene-board,`);
    const end = viewerCss.indexOf('}', start);
    assert.notEqual(start, -1, `missing ${tool} cursor rule`);
    assert.ok(viewerCss.slice(start, end).includes(`cursor: url("./cursors/${tool}.svg") 8 8, crosshair;`));
  }
  for (const [tool, cursor] of Object.entries({ hand: 'grab', 'hand-closed': 'grabbing', scale: 'nwse-resize', pencil: 'crosshair', text: 'text' })) {
    assert.ok(viewerCss.includes(`--figma-cursor-${tool}: ${cursor};`));
  }
});


async function assertAnnotationCommandPersistence() {
  const store=createCommentsStore(),state={pageId:'page',comments:[],viewport:{scale:1},showComments:true,showAnnotations:false},writes=[],calls=[];
  const shortcut=viewerSource.match(/function activateAnnotationShortcutCommand\(\) \{([\s\S]*?)\n    \}/)?.[0];
  assert.ok(shortcut);const activate=Function('state','setActiveTool','flashToolHint',`return (${shortcut});`)(state,value=>calls.push(['tool',value]),()=>{});
  assert.equal(activate(),true);assert.deepEqual(calls,[['tool','annotation']]);assert.equal(state.showAnnotations,true);
  const editorUi={connectComments:engine=>store.getState().connect(engine),publishCommentsPanel:()=>store.getState().publishPanel(),publishCommentsCanvas:()=>store.getState().publishCanvas(),openCommentsComposer:seed=>store.getState().openComposer(seed),readCommentsComposer:()=>store.getState().composer,isCommentsComposing:()=>store.getState().isComposing(),closeCommentsMenus:()=>store.getState().closeMenus(),cancelCommentsComposer:options=>store.getState().cancelComposer(options),handleCommentsEscape:()=>store.getState().handleEscape()};
  let controller;const publish=()=>controller?.publish();
  controller=createCommentsDomainController({state,isReady:()=>true,hasHost:()=>true,getContext:()=>({scopeKey:'local-doc',pageId:'page',permissionKey:'owner',available:true,canCompose:true,canAttach:false,panelVisible:true,account:false,role:'owner'}),getService:()=>null,getApi:()=>null,currentPage:()=>({id:'page'}),scenePointFromClient:(x,y)=>({worldX:x+10,worldY:y+20}),sceneOffsetX:x=>x,sceneOffsetY:y=>y,sceneBounds:()=>({x:0,y:0,w:800,h:600}),annotationAnchorForRecord:()=>null,getViewportMetrics:()=>({anchorX:20,anchorY:20,viewportWidth:800,viewportHeight:600}),getCurrentAuthor:()=>({key:'me',name:'Me',avatarUrl:''}),getMentions:()=>[],getFrequentEmojis:()=>[],rememberEmoji(){},getPageLabel:()=> 'Page',getTimeLabel:()=>'',setComments:(records,options)=>{writes.push(options);state.comments=records;},syncServerSnapshot(){},normalizeServerComment:()=>null,publish,selectComment(){},setPanelOpen(){},setVisibility(){},confirmDelete(){},copyText:async()=>true,flashToolHint(){},measureSurface:()=>null,getRealtime:()=>null,editorUi,now:()=>100,random:()=>.1});
  assert.equal(controller.addAnnotationAt({clientX:30,clientY:40},{targetId:'frame',targetKind:'document',targetLabel:'Frame',targetOffsetX:5,targetOffsetY:6}),true);
  assert.equal(store.getState().composer.kind,'annotation');assert.equal(store.getState().composer.targetLabel,'Frame');store.getState().setComposerText('Captured annotation');
  assert.equal(await store.getState().submitComposer(),true);assert.equal(state.comments.length,1);
  const saved=state.comments[0];assert.equal(saved.kind,'annotation');assert.equal(saved.targetId,'frame');assert.equal(saved.anchorOffsetX,5);assert.equal(saved.anchorOffsetY,6);assert.equal(saved.x,40);assert.equal(saved.y,60);assert.equal(saved.text,'Captured annotation');
  assert.equal(writes.length,1);assert.notEqual(writes[0].history,false);assert.notEqual(writes[0].persist,false);assert.equal(store.getState().composer,null);store.getState().disconnect();
}
