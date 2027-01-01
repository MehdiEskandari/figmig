import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { parseAst } from 'rolldown/parseAst';

const serverSource = await readFile(
  new URL('../../converter_app/server.py', import.meta.url),
  'utf8',
);
const prototypeBuildSource = await readFile(
  new URL('../../../scripts/build-prototype-player.mjs', import.meta.url),
  'utf8',
);
const productionBuildSource = await readFile(
  new URL('../../../scripts/production/build-web.mjs', import.meta.url),
  'utf8',
);
const productionNginxSource = await readFile(
  new URL('../../../deploy/production/nginx.conf', import.meta.url),
  'utf8',
);
const productionVerifySource = await readFile(
  new URL('../../../scripts/production/verify-runtime.mjs', import.meta.url),
  'utf8',
);
const viewerHtml = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const viewerCss = await readFile(new URL('../viewer.css', import.meta.url), 'utf8');
const viewerLoader = await readFile(new URL('../viewer-loader.js', import.meta.url), 'utf8');
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');

function sourceBetween(source, startText, endText) {
  const start = source.indexOf(startText);
  const end = source.indexOf(endText, start + startText.length);
  assert.notEqual(start, -1, `${startText} must exist`);
  assert.notEqual(end, -1, `${endText} must exist`);
  return source.slice(start, end);
}

test('converter serves a dedicated Prototype player route and bundled module boundary', () => {
  assert.match(serverSource, /if path == "\/proto":[\s\S]*?_redirect\(self\._with_query\("\/proto\/", parsed\.query\)\)/);
  assert.match(serverSource, /if path\.startswith\("\/proto\/"\):[\s\S]*?prototype_relative_path = path\[len\("\/proto\/"\) :][\s\S]*?prototype_relative_path == "viewer-app\.js"/);
  assert.match(serverSource, /ensure_prototype_player_bundle\(\)[\s\S]*?"X-Figmig-Prototype-Runtime": "bundled"/);
  assert.match(serverSource, /VIEWER_ROOT \/ "viewer-app\.js"[\s\S]*?"X-Figmig-Prototype-Runtime": "source-fallback"/);
  assert.match(serverSource, /_serve_static\(VIEWER_ROOT, prototype_relative_path, default_name="index\.html"\)/);
});

test('Prototype runtime build collapses the source graph and production publishes /proto separately', () => {
  assert.match(prototypeBuildSource, /entryPoints: \['apps\/viewer_app\/viewer-app\.js'\]/);
  assert.match(prototypeBuildSource, /bundle: true/);
  assert.match(prototypeBuildSource, /format: 'esm'/);
  assert.match(prototypeBuildSource, /minify: true/);
  assert.match(prototypeBuildSource, /\.figmig-cache'[\s\S]*?'prototype-player'[\s\S]*?'viewer-app\.js'/);
  assert.match(productionBuildSource, /\{ source: 'apps\/viewer_app', route: 'design', kind: 'viewer' \}/);
  const stage = sourceBetween(productionBuildSource, 'async function stagePrototypeRoute()', 'async function copyVendorFile(');
  assert.match(stage, /walkFiles\(design\)/);
  assert.match(stage, /path\.join\(outputRoot, 'proto', path\.relative\(design, source\)\)/);
  assert.match(stage, /offline-service-worker\.js[\s\S]*?fs\.copyFile\(source, target\)/);
  assert.match(stage, /fs\.link\(source, target\)/);
  assert.match(productionBuildSource, /await stagePrototypeRoute\(\);[\s\S]*?publishStaticAssets\(outputRoot/);
  assert.match(productionNginxSource, /location = \/proto \{ return 308 \/proto\/; \}/);
  assert.match(productionNginxSource, /location \/proto\/ \{ try_files \$uri \$uri\/ \/proto\/index\.html; \}/);
  assert.match(productionVerifySource, /'\/proto\/'/);
  assert.match(productionVerifySource, /'\/proto\/viewer-app\.js\.map'/);
});

test('Prototype entry omits drawing vendors and the editor-only Codex bridge', () => {
  const drawRuntimeGate = sourceBetween(
    viewerHtml,
    "if (document.documentElement.dataset.figmigSurface !== 'prototype') {",
    '<script type="module" src="./viewer-app.js',
  );
  for (const sourceName of [
    'brush-presets.js',
    'pencil-presets.js',
    'paper-core.min.js',
    'paperjs-offset/dist/index.umd.js',
  ]) {
    assert.match(drawRuntimeGate, new RegExp(sourceName.replaceAll('.', '\\.')));
  }
  // The entry carries only an empty host. React loads Draw image controls
  // exclusively inside its editor-only mount; the real entry mount/port gate
  // is executed in quick-toolbar-bootstrap.test.mjs.
  assert.equal((viewerHtml.match(/id="editor-quick-toolbar-root"/g) || []).length, 1);
  assert.doesNotMatch(viewerHtml, /<img[^>]+(?:src|data-design-src)="assets\/toolbar-draw\//);
  assert.doesNotMatch(viewerHtml, /id="quick-toolbar"/);
  assert.match(drawRuntimeGate, /querySelectorAll\('img\[data-design-src\]'\)/);
  const bridgeGate = viewerHtml.slice(viewerHtml.indexOf('<script type="module" src="./viewer-app.js'));
  assert.match(bridgeGate, /dataset\.figmigSurface !== 'prototype'[\s\S]*?figmig-codex-bridge\.js/);
  assert.doesNotMatch(productionBuildSource, /'figmig-codex-bridge\.js'/);
});

test('entry surface is derived before CSS and propagated through every loader bootstrap', () => {
  assert.match(viewerHtml, /document\.documentElement\.dataset\.figmigSurface = surface;/);
  assert.match(viewerCss, /html\[data-figmig-surface="prototype"\]:not\(\[data-prototype-player-ready="true"\]\)/);
  assert.match(viewerLoader, /const viewerSurface = document\.documentElement\.dataset\.figmigSurface === 'prototype'/);
  assert.equal((viewerLoader.match(/surface: viewerSurface/g) || []).length, 3);
});

test('Prototype player skips editor rendering, mutation, uploads, and editor-only startup', () => {
  const renderOwner = sourceBetween(
    viewerSource,
    'function render(forceFit = false, canvasOptions = {})',
    'async function renderInitialBootstrapFrame',
  );
  assert.match(renderOwner, /if \(prototypePlayerSurface\)[\s\S]*?renderCanvas\(forceFit,[\s\S]*?skipInspector: true[\s\S]*?renderShareModal\(\)[\s\S]*?return;/);
  assert.match(viewerSource, /function viewerSessionAllowsMutation\(\)[\s\S]*?!prototypePlayerSurface/);
  assert.match(viewerSource, /if \(!prototypePlayerSurface\) \{\s*pasteUploadController\.attach\(\);/);
  assert.match(viewerSource, /if \(!prototypePlayerSurface\) \{[\s\S]*?initializeDocumentEditRequestUi\(\);[\s\S]*?initializeBranching\(\);/);
});

test('Prototype player prunes editor landmarks but retains the comments host', () => {
  const pruneOwner = sourceBetween(
    viewerSource,
    'function prunePrototypePlayerEditorShell()',
    'motionAuthoringTransactions = createNativeMotionAuthoring()',
  );
  assert.match(pruneOwner, /removePrototypePlayerEditorRoot\(el\.sidebar\)/);
  assert.match(pruneOwner, /removePrototypePlayerEditorRoot\(document\.getElementById\('editor-quick-toolbar-root'\)\)/);
  assert.match(pruneOwner, /child !== el\.viewerCommentsShell/);
  assert.match(pruneOwner, /dataset\.prototypePlayerEditorShell = 'pruned'/);
  assert.match(pruneOwner, /editorToolbars:/);
  assert.match(viewerSource, /prunePrototypePlayerEditorShell\(\);/);
});

test('Prototype Share close remains interactive outside the pointerless modal stack', () => {
  assert.match(
    viewerCss,
    /\.share-modal-close-button--prototype\s*\{[\s\S]*?pointer-events:\s*auto;/,
  );
});

test('Present launches the separate player and Open in editor returns to Design', () => {
  const presentOwner = sourceBetween(
    viewerSource,
    'function presentPrototypeEditorSelection()',
    'function beginPrototypeCanvasFlowStartingPointDrag',
  );
  assert.match(presentOwner, /prototypePresentFrameHref\(window\.location\.href, frame\)/);
  assert.match(presentOwner, /const presentWindow = window\.open\(presentHref, '_blank'\)/);
  assert.match(presentOwner, /presentWindow\.opener = null/);
  assert.match(presentOwner, /window\.location\.assign\(presentHref\)/);
  assert.match(viewerSource, /titleAction === 'open-editor'[\s\S]*?prototypePlayerSurface[\s\S]*?prototypeEditorHref\(window\.location\.href\)[\s\S]*?window\.location\.assign\(editorHref\)/);
});


test('actual player prune removes the React toolbar host and editor siblings while preserving shared comments and Share', () => {
  let declaration;
  function visit(node) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'FunctionDeclaration' && node.id?.name === 'prunePrototypePlayerEditorShell') declaration = viewerSource.slice(node.start, node.end);
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === 'object') visit(value);
    }
  }
  visit(parseAst(viewerSource)); assert.ok(declaration);
  const nodes = new Map(), removed = [];
  const node = id => {
    if (!nodes.has(id)) nodes.set(id, { id, isConnected: true, children: [], classList: { add() {} } });
    return nodes.get(id);
  };
  const el = Object.fromEntries(['appRoot', 'sidebar', 'keyboardShortcutsPanel', 'helpWidgetRoot', 'canvasScrollbarLayer', 'spotlightStatusBar', 'motionTimeline', 'inspector', 'inspectorScroll', 'viewerCommentsShell'].map(id => [id, node(id)]));
  el.inspector.children = [node('inspector-header'), el.inspectorScroll];
  el.inspectorScroll.children = [node('inspector-body'), el.viewerCommentsShell];
  const share = node('share-modal-root'), toolbar = node('editor-quick-toolbar-root');
  const document = { documentElement: { dataset: {} }, body: { dataset: {} }, getElementById: node, querySelectorAll: () => [...nodes.values()].filter(value => value.isConnected) };
  const prune = Function('prototypePlayerSurface', 'el', 'document', 'window', 'removePrototypePlayerEditorRoot', `${declaration}; return prunePrototypePlayerEditorShell;`)(true, el, document, { location: { search: '' } }, value => { if (value?.isConnected) { value.isConnected = false; removed.push(value.id); } });
  assert.equal(prune(), true);
  assert.equal(toolbar.isConnected, false);
  assert.ok(removed.includes('sidebar')); assert.ok(removed.includes('inspector-header')); assert.ok(removed.includes('inspector-body'));
  for (const id of ['editor-context-menu-root', 'editor-prototype-flow-carrier', 'editor-paint-editor-root', 'agent-setup-modal-root', 'editor-image-dialog-root', 'make-workspace-root']) assert.ok(removed.includes(id), id);
  assert.equal(el.inspectorScroll.isConnected, true); assert.equal(el.viewerCommentsShell.isConnected, true); assert.equal(share.isConnected, true);
  assert.equal(document.body.dataset.prototypePlayerEditorShell, 'pruned');
});
