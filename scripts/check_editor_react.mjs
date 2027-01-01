import {checkVariableBindingCreation} from './editor-react-variable-binding-creation.mjs';
import {createSelectionColorsFixture,checkSelectionColors} from './editor-react-selection-colors.mjs';
import { createColorStyleEditorFixture, checkColorStyleEditor } from './editor-react-color-style-editor.mjs';
import { createVariablesManagerFixture, checkVariablesManager } from './editor-react-variables-manager.mjs';
import { checkVariablesManagerShell } from './editor-react-variables-manager-shell.mjs';
import { createInspectorFrameDimensionsFixture, checkInspectorFrameDimensions } from './editor-react-inspector-frame-dimensions.mjs';
import { createInspectorScaleFixture, checkInspectorScale } from './editor-react-inspector-scale.mjs';
import { createInspectorFramePresetsFixture, checkInspectorFramePresets } from './editor-react-inspector-frame-presets.mjs';
import { createInspectorTypographyFixture, checkInspectorTypography } from './editor-react-inspector-typography.mjs';
import { createInspectorGuidesFixture, checkInspectorGuides } from './editor-react-inspector-guides.mjs';
import { createInspectorExportSpecializedFixture, checkInspectorExportSpecialized, EXPORT_SPECIALIZED_MANIFEST } from './editor-react-inspector-export-specialized.mjs';
import { createInspectorEffectsFixture, checkInspectorEffects } from './editor-react-inspector-effects.mjs';
import { createEffectStylesFixture, checkEffectStyles } from './editor-react-effect-styles.mjs';
import { createInspectorExportFixture, checkInspectorExport } from './editor-react-inspector-export.mjs';
import { createInspectorExportOperationFixture, checkInspectorExportOperation } from './editor-react-inspector-export-operation.mjs';
import { createInspectorPageFixture, checkInspectorPage } from './editor-react-inspector-page.mjs';
import { createInspectorStrokeFixture, checkInspectorStroke } from './editor-react-inspector-stroke-checks.mjs';
import { createInspectorStrokeLayoutFixture, checkInspectorStrokeLayout } from './editor-react-inspector-stroke-layout.mjs';
import { createInspectorPencilFixture, checkInspectorPencil } from './editor-react-inspector-pencil.mjs';
import { checkEditorSettings } from './editor-react-settings-checks.mjs';
import { createMissingFontsFixture, captureMissingFonts } from './editor-react-fonts-capture.mjs';
import { checkMissingFonts } from './editor-react-fonts-checks.mjs';
import { captureBranching } from './editor-react-branching-capture.mjs';
import { checkBranchingShell } from './editor-react-branching-checks.mjs';
import { createSidebarFindFixture, captureSidebarFind } from './editor-react-find-capture.mjs';
import { checkSidebarFind } from './editor-react-find-checks.mjs';
import { createSidebarFixture, captureSidebar } from './editor-react-sidebar-capture.mjs';
import { checkSidebarShell } from './editor-react-sidebar-checks.mjs';
import { createLayersFixture, captureLayers } from './editor-react-layers-capture.mjs';
import { checkLayers } from './editor-react-layers-checks.mjs';
import { createAssetsFixture, captureAssets } from './editor-react-assets-capture.mjs';
import { checkAssets } from './editor-react-assets-checks.mjs';
import { createAgentsFixture, captureAgents } from './editor-react-agents-capture.mjs';
import { checkAgents } from './editor-react-agents-checks.mjs';
import { createContextMenuFixture, captureContextMenu } from './editor-react-context-menu-capture.mjs';
import { checkContextMenu } from './editor-react-context-menu-checks.mjs';
import { createSharingFixture, captureSharing } from './editor-react-sharing-capture.mjs';
import { checkSharing } from './editor-react-sharing-checks.mjs';
import { createQuickToolbarFixture, captureQuickToolbar } from './editor-react-quick-toolbar-capture.mjs';
import { checkQuickToolbar } from './editor-react-quick-toolbar-checks.mjs';
import { createInspectorFrameFixture, captureInspectorFrame } from './editor-react-inspector-frame-capture.mjs';
import { checkInspectorFrame } from './editor-react-inspector-frame-checks.mjs';
import { createInspectorPositionFixture, captureInspectorPosition } from './editor-react-inspector-position-capture.mjs';
import { checkInspectorPosition } from './editor-react-inspector-position-checks.mjs';
import { createInspectorLayoutFixture, captureInspectorLayout } from './editor-react-inspector-layout-capture.mjs';
import { extendInspectorLayoutFixture } from './editor-react-inspector-layout-extended.mjs';
import { extendInspectorLayoutCapabilitiesFixture } from './editor-react-inspector-layout-capabilities.mjs';
import { createInspectorLayoutPerformanceFixture, captureInspectorLayoutPerformance, LAYOUT_PERFORMANCE_MANIFEST } from './editor-react-inspector-layout-performance.mjs';
import { createInspectorAppearanceFixture, captureInspectorAppearance } from './editor-react-inspector-appearance-capture.mjs';
import { createInspectorAppearanceVariablesFixture, captureInspectorAppearanceVariables } from './editor-react-inspector-appearance-variables.mjs';
import { createInspectorAppearanceInteractionsFixture, captureInspectorAppearanceInteractions } from './editor-react-inspector-appearance-interactions.mjs';
import { createInspectorFillFixture, captureInspectorFill } from './editor-react-inspector-fill-capture.mjs';
import { createInspectorFillSpecializedFixture, captureInspectorFillSpecialized, FILL_SPECIALIZED_MANIFEST } from './editor-react-inspector-fill-specialized.mjs';
import { createInspectorVectorPointFixture, captureInspectorVectorPoints } from './editor-react-inspector-vector-point-capture.mjs';
import { createVectorToolbeltFixture, captureVectorToolbelts } from './editor-react-vector-toolbelt-capture.mjs';
import { checkVectorToolbelts } from './editor-react-vector-toolbelt-checks.mjs';
import { createCommentsFixture, captureComments } from './editor-react-comments-capture.mjs';
import { checkComments } from './editor-react-comments-checks.mjs';
import { checkFileHeader } from './editor-react-file-header-checks.mjs';
import { checkVersionHistoryShell } from './editor-react-version-history-checks.mjs';
import { captureHistorySettings } from './editor-react-history-settings-capture.mjs';
import { captureEditorSecondary } from './editor-react-secondary-capture.mjs';
import { checkProjectMenuShell } from './editor-react-project-menu-checks.mjs';
import { checkKeyboardShortcuts } from './editor-react-shortcuts-checks.mjs';
import { checkUrlImport } from './editor-react-url-import-checks.mjs';
import { checkPrototypeLaunch } from './editor-react-prototype-checks.mjs';
import { checkHelpShell } from './editor-react-help-checks.mjs';
import { checkProfileShell } from './editor-react-profile-checks.mjs';
import { checkMainMenuShell } from './editor-react-main-menu-checks.mjs';
import { captureEditorShell } from './editor-react-shell-checks.mjs';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = process.env.FIGMIG_EDITOR_WEB_ROOT;
const artifacts = path.resolve(repo, process.env.FIGMIG_EDITOR_ARTIFACTS || 'trash/editor-view-options-react-migration/source');
const baseline = process.env.FIGMIG_EDITOR_BASELINE;
const captureOnly = process.env.FIGMIG_EDITOR_CAPTURE_ONLY === '1';
const performanceFocus = process.env.FIGMIG_EDITOR_FOCUS_CHECK === 'inspector-layout-performance';
const exportSpecializedFocus = process.env.FIGMIG_EDITOR_FOCUS_CHECK === 'inspector-export-specialized';
const specializedFillFocus = process.env.FIGMIG_EDITOR_INSPECTOR_FILL_SPECIALIZED === '1'
  || process.env.FIGMIG_EDITOR_FOCUS_CHECK === 'inspector-fill-specialized';
if (performanceFocus) {
  assert.equal(process.env.FIGMIG_EDITOR_INSPECTOR_LAYOUT_PERFORMANCE, '1');
  assert.equal(captureOnly, false, 'Performance observation requires its dedicated focused run');
  assert.ok(!baseline, 'Performance reference uses WEB_ROOT, not baseline capture-only mode');
}
const createRuntimeLayoutFixture = () => {
  const extended = process.env.FIGMIG_EDITOR_INSPECTOR_LAYOUT_EXTENDED === '1';
  const capabilities = process.env.FIGMIG_EDITOR_INSPECTOR_LAYOUT_CAPABILITIES === '1';
  assert.ok(!capabilities || extended, 'Layout capability fixture requires its extended private fixture');
  const fixture = extended ? extendInspectorLayoutFixture(createInspectorLayoutFixture()) : createInspectorLayoutFixture();
  return capabilities ? extendInspectorLayoutCapabilitiesFixture(fixture) : fixture;
};
await mkdir(artifacts, { recursive: true });
const emitArtifact = async (name, value) => {
  assert.equal(path.basename(name), name, 'Editor artifacts must remain in their private output directory');
  await writeFile(path.join(artifacts, name), value);
};
const captureFillBaseline = async options => {
  const report = await captureInspectorFill({ ...options, expectReact: process.env.FIGMIG_EDITOR_INSPECTOR_FILL_REACT === '1',
    emitArtifact: (name, value) => emitArtifact(name, JSON.stringify(value, null, 2) + '\n') });
  await emitArtifact('inspector-fill-baseline.json', JSON.stringify(report, null, 2) + '\n');
};
const captureFillSpecialized = options => captureInspectorFillSpecialized({ ...options,
  emitArtifact: (name, value) => emitArtifact(name, JSON.stringify(value, null, 2) + '\n') });
const transform = (x, y) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y });
const frame = (id, x, y, color) => ({ id, pageId: 'page-1', parentId: 'page-1', type: 'FRAME', kind: 'FRAME', name: id, visible: true, opacity: 1, x, y, width: 300, height: 200, localWidth: 300, localHeight: 200, localTransform: transform(x, y), absoluteTransform: transform(x, y), childCount: 0, fills: [{ type: 'SOLID', opacity: 1, color }] });
const captureFixtures = {
  FIGMIG_EDITOR_FONTS_CAPTURE: createMissingFontsFixture,
  FIGMIG_EDITOR_FIND_CAPTURE: createSidebarFindFixture,
  FIGMIG_EDITOR_SIDEBAR_CAPTURE: createSidebarFixture,
  FIGMIG_EDITOR_LAYERS_CAPTURE: createLayersFixture,
  FIGMIG_EDITOR_ASSETS_CAPTURE: createAssetsFixture,
  FIGMIG_EDITOR_AGENTS_CAPTURE: createAgentsFixture,
  FIGMIG_EDITOR_CONTEXT_MENU_CAPTURE: createContextMenuFixture,
  FIGMIG_EDITOR_SHARING_CAPTURE: createSharingFixture,
  FIGMIG_EDITOR_QUICK_TOOLBAR_CAPTURE: createQuickToolbarFixture,
  FIGMIG_EDITOR_INSPECTOR_FRAME_CAPTURE: createInspectorFrameFixture,
  FIGMIG_EDITOR_INSPECTOR_POSITION_CAPTURE: createInspectorPositionFixture,
  FIGMIG_EDITOR_INSPECTOR_LAYOUT_CAPTURE: createRuntimeLayoutFixture,
  FIGMIG_EDITOR_INSPECTOR_APPEARANCE_CAPTURE: createInspectorAppearanceFixture,
  FIGMIG_EDITOR_INSPECTOR_FILL_CAPTURE: createInspectorFillFixture,
  FIGMIG_EDITOR_INSPECTOR_FILL_SPECIALIZED: createInspectorFillSpecializedFixture,
  FIGMIG_EDITOR_INSPECTOR_APPEARANCE_VARIABLES: createInspectorAppearanceVariablesFixture,
  FIGMIG_EDITOR_INSPECTOR_APPEARANCE_INTERACTIONS: createInspectorAppearanceInteractionsFixture,
  FIGMIG_EDITOR_INSPECTOR_VECTOR_POINT_CAPTURE: createInspectorVectorPointFixture,
  FIGMIG_EDITOR_VECTOR_TOOLBELT_CAPTURE: createVectorToolbeltFixture,
  FIGMIG_EDITOR_COMMENTS_CAPTURE: createCommentsFixture,
};
const captureFixture = Object.entries(captureFixtures).find(([flag]) => process.env[flag] === '1')?.[1]
  || (performanceFocus ? createInspectorLayoutPerformanceFixture : null)
  || (exportSpecializedFocus ? createInspectorExportSpecializedFixture : null)
  || (process.env.FIGMIG_EDITOR_FOCUS_CHECK === 'inspector-vector-point' ? createInspectorVectorPointFixture : null)
  || { layers: createLayersFixture, assets: createAssetsFixture, agents: createAgentsFixture, 'context-menu': createContextMenuFixture, sharing: createSharingFixture, 'quick-toolbar': createQuickToolbarFixture, 'variables-manager': createVariablesManagerFixture, 'variables-manager-shell': createVariablesManagerFixture, 'color-style-editor': createColorStyleEditorFixture, 'inspector-frame-dimensions': createInspectorFrameDimensionsFixture, 'inspector-scale': createInspectorScaleFixture, 'inspector-frame-presets': createInspectorFramePresetsFixture, 'inspector-frame': createInspectorFrameFixture, 'inspector-position': createInspectorPositionFixture, 'selection-colors': createSelectionColorsFixture, 'variable-binding-creation': createInspectorTypographyFixture, 'inspector-typography': createInspectorTypographyFixture, 'inspector-layout': createRuntimeLayoutFixture, 'inspector-fill': createInspectorFillFixture, 'inspector-stroke': createInspectorStrokeFixture, 'inspector-stroke-layout': createInspectorStrokeLayoutFixture, 'inspector-pencil': createInspectorPencilFixture, 'inspector-page': createInspectorPageFixture, 'inspector-export': createInspectorExportFixture, 'inspector-effects': createInspectorEffectsFixture, 'inspector-guides': createInspectorGuidesFixture, 'effect-styles': createEffectStylesFixture, 'inspector-export-operation': createInspectorExportOperationFixture, 'inspector-appearance': createInspectorAppearanceFixture, 'inspector-appearance-variables': createInspectorAppearanceVariablesFixture, 'inspector-appearance-interactions': createInspectorAppearanceInteractionsFixture, 'vector-toolbelt': createVectorToolbeltFixture, comments: createCommentsFixture }[process.env.FIGMIG_EDITOR_FOCUS_CHECK];
const manifest = captureFixture ? captureFixture() : { schemaVersion: 1, sourceFile: 'Editor React fixture', pages: [{ id: 'page-1', name: 'Page 1', nodeCount: 2, bounds: { x: 0, y: 0, w: 800, h: 600 }, topLevelIds: ['frame-a', 'frame-b'] }], nodes: [frame('frame-a', 0, 0, 'rgba(40, 120, 230, 1)'), frame('frame-b', 500, 400, 'rgba(240, 120, 80, 1)')], tree: null, imageMap: {}, fontFaceCss: '' };
const errors = [], missing = [], unexpected = [], checks = [];
async function waitForEditorReady(target) {
  await target.waitForFunction(() => {
    return document.body.classList.contains('viewer-loading-error')
      || document.body.classList.contains('viewer-ready');
  }, undefined, { timeout: 45000 });
  const bootError = await target.evaluate(() => document.body.classList.contains('viewer-loading-error')
    ? document.getElementById('viewer-loading-error')?.textContent?.trim() || 'Unknown viewer bootstrap error'
    : '');
  if (bootError) {
    // Keep evidence from the failing child before its own finally closes it.
    const label = `bootstrap-failure-${Date.now()}`;
    const diagnostics = await target.evaluate(() => ({
      path: location.pathname, manifest: new URL(location.href).searchParams.get('manifest'),
      readyState: document.readyState, elapsed: performance.now(),
      editorUiReady: !!window.FigmigEditorUI, bootstrapReady: typeof window.FigmaViewerApp?.bootstrapViewer === 'function',
      runtimeReady: !!window.FigmaViewerRuntime,
      scripts: [...document.scripts].map(node => ({ type: node.type, source: node.src ? new URL(node.src).pathname : 'inline' })),
      resources: performance.getEntriesByType('resource').sort((left, right) => right.duration - left.duration).slice(0, 20).map(entry => ({
        path: new URL(entry.name).pathname, duration: entry.duration, responseEnd: entry.responseEnd, bytes: entry.transferSize,
      })),
    }));
    await writeFile(path.join(artifacts, `${label}.json`), JSON.stringify({ bootError, diagnostics }, null, 2));
    await target.screenshot({ path: path.join(artifacts, `${label}.png`) });
  }
  assert.equal(bootError, '', `Editor bootstrap failed: ${bootError}`);
  await target.locator('#viewer-loading-skeleton').waitFor({ state: 'hidden', timeout: 45000 });
}
let legacyManifestProbes = 0;
const server = createServer(async (req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  if (pathname === '/fixture.json') { res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(manifest)); return; }
  if (pathname === EXPORT_SPECIALIZED_MANIFEST) { res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(createInspectorExportSpecializedFixture())); return; }
  if (pathname === '/fonts-fixture.json') { res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(createMissingFontsFixture())); return; }
  if (pathname === '/find-fixture.json') { res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(createSidebarFindFixture())); return; }
  if (pathname === '/layers-fixture.json') { res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(createLayersFixture())); return; }
  if (pathname === '/assets-fixture.json') { res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(createAssetsFixture())); return; }
  if (pathname === '/agents-fixture.json') { res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(createAgentsFixture())); return; }
  if (pathname === '/context-menu-fixture.json') { res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(createContextMenuFixture())); return; }
  if (pathname === '/sharing-fixture.json') { res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(createSharingFixture())); return; }
  if (pathname === '/quick-toolbar-fixture.json') { res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(createQuickToolbarFixture())); return; }
  if (pathname === '/inspector-frame-fixture.json') { res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(createInspectorFrameFixture())); return; }
  if (pathname === '/inspector-position-fixture.json') { res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(createInspectorPositionFixture())); return; }
  if (pathname === '/inspector-layout-fixture.json') { res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(createRuntimeLayoutFixture())); return; }
  if (pathname === LAYOUT_PERFORMANCE_MANIFEST) { res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(createInspectorLayoutPerformanceFixture())); return; }
  if (pathname === '/inspector-fill-fixture.json') { res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(createInspectorFillFixture())); return; }
  if (pathname === FILL_SPECIALIZED_MANIFEST) { res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(createInspectorFillSpecializedFixture())); return; }
  if (pathname === '/inspector-appearance-fixture.json') { res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(createInspectorAppearanceFixture())); return; }
  if (pathname === '/inspector-appearance-variables-fixture.json') { res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(createInspectorAppearanceVariablesFixture())); return; }
  if (pathname === '/inspector-appearance-interactions-fixture.json') { res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(createInspectorAppearanceInteractionsFixture())); return; }
  if (pathname === '/inspector-vector-point-fixture.json') { res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(createInspectorVectorPointFixture())); return; }
  if (pathname === '/vector-toolbelt-fixture.json') { res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(createVectorToolbeltFixture())); return; }
  if (pathname === '/comments-fixture.json') { res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(createCommentsFixture())); return; }
  // The fixture exercises the supported legacy-manifest fallback, not a generated transport descriptor.
  if (pathname === '/manifest.browser.json') { legacyManifestProbes++; res.writeHead(404, { 'Content-Type': 'application/json' }).end('{}'); return; }
  let relative;
  if (!root && pathname === '/favicon.svg') relative = 'apps/figmig-favicon.svg';
  else if (root) relative = `${root}${pathname}${pathname.endsWith('/') ? 'index.html' : ''}`;
  else {
    const route = pathname.split('/')[1];
    const owner = { design: 'apps/viewer_app', proto: 'apps/viewer_app', files: 'apps/files_app', fonts: 'apps/fonts', vendor: 'node_modules' }[route];
    if (owner) relative = `${owner}/${pathname.slice(route.length + 2) || 'index.html'}`;
  }
  if (!relative || pathname.includes('..')) { res.writeHead(404).end(); return; }
  try {
    let source = path.resolve(repo, relative);
    if (baseline && /^\/design\/(?:index.html)?$|^\/design\/(viewer-app.js|viewer-app\/zoom-menu-utils.js|state\/create-state.js)$/.test(pathname)) {
      source = path.join(repo, baseline, 'apps/viewer_app', pathname.slice(8) || 'index.html');
    }
    const contents = await readFile(source);
    const type = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.svg': 'image/svg+xml', '.png': 'image/png' }[path.extname(source)];
    res.writeHead(200, { 'Content-Type': type || 'application/octet-stream' }).end(contents);
  } catch { missing.push(pathname); res.writeHead(404).end(); }
});
let browser, context, page;
let failure = null;
try {
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true, channel: process.env.FIGMIG_QA_BROWSER_CHANNEL || 'chrome', args: ['--enable-unsafe-swiftshader'] });
  context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: 'dark', serviceWorkers: 'allow' });
  await context.addInitScript(() => {
    if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
    // Playwright's built-in blocker reads this getter even in opaque sandboxed
    // srcdoc frames, where it throws. Keep registration blocked in this fresh
    // fixture context without touching the Make iframe's security boundary.
    try {
      if (navigator.serviceWorker) navigator.serviceWorker.register = async () => {
        throw new Error('Service Worker registration blocked by the private Editor fixture');
      };
    } catch { /* Opaque sandbox origins cannot register a service worker. */ }
    window.FIGMIG_ENABLE_CODEX_BRIDGE = false;
    window.FIGMA_API_BASE = location.origin;
    sessionStorage.setItem('figma.viewer.auth', JSON.stringify({ access_token: 'editor-fixture-token', expires_at: Date.now() + 3600000 }));
  });
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) { unexpected.push(url.href); await route.abort(); return; }
    if (url.pathname.startsWith('/v1/')) { unexpected.push(url.pathname); await route.fulfill({ status: 404, json: {} }); return; }
    await route.continue();
  });
  context.on('page', child => child.on('pageerror', error => errors.push(error.message)));
  page = await context.newPage(); page.setDefaultTimeout(15000);
  const shot = name => page.screenshot({ path: path.join(artifacts, `${name}.png`), animations: 'disabled' });
  const trigger = page.locator('#inspector-zoom-trigger'), input = page.locator('#inspector-zoom-input'), menu = page.locator('#inspector-zoom-menu');
  const open = async () => { if (await menu.isHidden()) await trigger.click(); };
  await page.goto(performanceFocus
    ? `${origin}/design/?manifest=${LAYOUT_PERFORMANCE_MANIFEST}&audit=1`
    : exportSpecializedFocus ? `${origin}/design/?manifest=${EXPORT_SPECIALIZED_MANIFEST}&audit=1#page=page-1`
    : specializedFillFocus ? `${origin}/design/?manifest=${FILL_SPECIALIZED_MANIFEST}&audit=1#page=page-1`
    : `${origin}/design/?manifest=/fixture.json&restore-local-scene=0&audit=1`);
  await waitForEditorReady(page);
  assert.equal(await trigger.isEnabled(), true);
  await page.evaluate(() => document.fonts.ready);
  if (!baseline) assert.equal(await page.locator('[data-editor-view-options="react"]').count(), 1);
  checks.push('real editor bootstraps the selected fixture manifest with an enabled zoom control');
  await trigger.click(); await input.waitFor();
  await shot('zoom-menu');
  assert.equal(await input.evaluate(el => document.activeElement === el), true);
  assert.equal(await input.inputValue(), await trigger.innerText());
  checks.push('menu opening focuses the input and displays the current camera percent');
  await page.locator('[data-zoom-menu-submenu="pixel-preview"]').hover();
  await page.locator('#inspector-zoom-submenu-pixel-preview').waitFor(); await shot('pixel-preview');
  await page.locator('[data-zoom-menu-submenu="outlines"]').hover();
  await page.locator('#inspector-zoom-submenu-outlines').waitFor(); await shot('outlines');
  if (baseline || captureOnly) {
    checks.push('baseline main menu and both submenus captured');
    await page.locator('#inspector-present-trigger').click();
    await page.locator('#inspector-prototype-menu').waitFor(); await shot('prototype-menu');
    if (process.env.FIGMIG_EDITOR_SHELL_CAPTURE === '1') await captureEditorShell({ page, shot, checks });
    if (process.env.FIGMIG_EDITOR_SECONDARY_CAPTURE === '1') await captureEditorSecondary({ page, shot, checks });
    if (process.env.FIGMIG_EDITOR_HISTORY_SETTINGS_CAPTURE === '1') await captureHistorySettings({ page, shot, checks });
    if (process.env.FIGMIG_EDITOR_FONTS_CAPTURE === '1') await captureMissingFonts({ page, shot, checks });
    if (process.env.FIGMIG_EDITOR_BRANCHING_CAPTURE === '1') await captureBranching({ page, shot, checks });
    if (process.env.FIGMIG_EDITOR_FIND_CAPTURE === '1') await captureSidebarFind({ page, shot, checks });
    if (process.env.FIGMIG_EDITOR_SIDEBAR_CAPTURE === '1') await captureSidebar({ page, shot, checks });
    if (process.env.FIGMIG_EDITOR_LAYERS_CAPTURE === '1') await captureLayers({ page, shot, checks });
    if (process.env.FIGMIG_EDITOR_ASSETS_CAPTURE === '1') await captureAssets({ page, shot, checks });
    if (process.env.FIGMIG_EDITOR_AGENTS_CAPTURE === '1') await captureAgents({ page, shot, checks });
    if (process.env.FIGMIG_EDITOR_CONTEXT_MENU_CAPTURE === '1') await captureContextMenu({ page, shot, checks });
    if (process.env.FIGMIG_EDITOR_SHARING_CAPTURE === '1') await captureSharing({ page, shot, checks });
    if (process.env.FIGMIG_EDITOR_QUICK_TOOLBAR_CAPTURE === '1') await captureQuickToolbar({ page, shot, checks,
      expectReact: process.env.FIGMIG_EDITOR_DRAW_PAINT_REACT === '1' });
    if (process.env.FIGMIG_EDITOR_INSPECTOR_FRAME_CAPTURE === '1') await captureInspectorFrame({ page, shot, checks });
    if (process.env.FIGMIG_EDITOR_INSPECTOR_POSITION_CAPTURE === '1') await captureInspectorPosition({ page, shot, checks });
    if (process.env.FIGMIG_EDITOR_INSPECTOR_LAYOUT_CAPTURE === '1') await captureInspectorLayout({ page, shot, checks });
    if (process.env.FIGMIG_EDITOR_INSPECTOR_FILL_CAPTURE === '1') await captureFillBaseline({ page, shot, checks });
    if (process.env.FIGMIG_EDITOR_INSPECTOR_FILL_SPECIALIZED === '1') await captureFillSpecialized({ page, shot, checks });
    if (process.env.FIGMIG_EDITOR_INSPECTOR_APPEARANCE_CAPTURE === '1') await captureInspectorAppearance({ page, shot, checks });
    if (process.env.FIGMIG_EDITOR_INSPECTOR_APPEARANCE_VARIABLES === '1') await captureInspectorAppearanceVariables({ page, shot, checks });
    if (process.env.FIGMIG_EDITOR_INSPECTOR_APPEARANCE_INTERACTIONS === '1') await captureInspectorAppearanceInteractions({ page, shot, checks, emitArtifact });
    if (process.env.FIGMIG_EDITOR_INSPECTOR_VECTOR_POINT_CAPTURE === '1') await captureInspectorVectorPoints({ page, shot, checks });
    if (process.env.FIGMIG_EDITOR_VECTOR_TOOLBELT_CAPTURE === '1') await captureVectorToolbelts({ page, shot, checks });
    if (process.env.FIGMIG_EDITOR_COMMENTS_CAPTURE === '1') await captureComments({ page, shot, checks });
  } else if (process.env.FIGMIG_EDITOR_FOCUS_CHECK) {
    await page.keyboard.press('Escape');
    const focusedChecks = { settings: checkEditorSettings, history: checkVersionHistoryShell, header: checkFileHeader, fonts: checkMissingFonts, branching: checkBranchingShell, find: checkSidebarFind, sidebar: checkSidebarShell, layers: checkLayers, assets: checkAssets, agents: checkAgents, 'context-menu': checkContextMenu, sharing: checkSharing, 'quick-toolbar': checkQuickToolbar, 'variables-manager': checkVariablesManager, 'variables-manager-shell': checkVariablesManagerShell, 'color-style-editor': checkColorStyleEditor, 'inspector-frame-dimensions': checkInspectorFrameDimensions, 'inspector-scale': checkInspectorScale, 'inspector-frame-presets': checkInspectorFramePresets, 'inspector-frame': checkInspectorFrame, 'inspector-position': checkInspectorPosition, 'selection-colors': checkSelectionColors, 'variable-binding-creation': checkVariableBindingCreation, 'inspector-typography': checkInspectorTypography, 'inspector-layout': captureInspectorLayout, 'inspector-fill': captureFillBaseline, 'inspector-stroke': checkInspectorStroke, 'inspector-stroke-layout': checkInspectorStrokeLayout, 'inspector-pencil': checkInspectorPencil, 'inspector-page': checkInspectorPage, 'inspector-export': checkInspectorExport, 'inspector-effects': checkInspectorEffects, 'inspector-guides': checkInspectorGuides, 'effect-styles': checkEffectStyles, 'inspector-export-operation': checkInspectorExportOperation, 'inspector-appearance': captureInspectorAppearance, 'inspector-appearance-variables': captureInspectorAppearanceVariables, 'inspector-appearance-interactions': captureInspectorAppearanceInteractions, 'vector-toolbelt': checkVectorToolbelts, comments: checkComments };
    const focusedCheck = exportSpecializedFocus ? checkInspectorExportSpecialized : performanceFocus ? async ({ page, checks }) => {
      const report = await captureInspectorLayoutPerformance({ page,
        expectReact: process.env.FIGMIG_EDITOR_INSPECTOR_LAYOUT_REACT === '1', samples: 3,
        emitArtifact: async (name, value) => {
          assert.equal(path.basename(name), name, 'Performance artifacts must remain in their private output directory');
          await writeFile(path.join(artifacts, name), value);
        } });
      checks.push(`Private Layout performance observation saved ${report.trials.length} bounded trials; terminal records/pixels passed, sampled timing availability is qualified in layout-performance-summary.json`);
    } : process.env.FIGMIG_EDITOR_FOCUS_CHECK === 'inspector-fill-specialized' ? captureFillSpecialized
      : process.env.FIGMIG_EDITOR_FOCUS_CHECK === 'inspector-vector-point'
      ? options => captureInspectorVectorPoints({ ...options, expectReact: true })
      : focusedChecks[process.env.FIGMIG_EDITOR_FOCUS_CHECK];
    assert.ok(focusedCheck, 'unknown focused Editor check');
    await focusedCheck({ page, checks, shot, emitArtifact });
  } else {
    const outlines = page.locator('[data-zoom-menu-submenu="outlines"]');
    await outlines.focus(); await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('[data-zoom-submenu-toggle="show-outlines"]').evaluate(el => document.activeElement === el), true);
    await page.keyboard.press('ArrowLeft'); assert.equal(await outlines.evaluate(el => document.activeElement === el), true);
    await page.keyboard.press('Escape'); assert.equal(await menu.isHidden(), true); assert.equal(await trigger.evaluate(el => document.activeElement === el), true);
    checks.push('keyboard enters an already-hovered submenu and returns focus with Left/Escape');
    await open(); const previous = await input.inputValue(); await input.fill('17broken'); await input.press('Enter');
    assert.equal(await input.inputValue(), previous); assert.equal(await menu.isVisible(), true);
    await input.fill('125%'); await input.press('Enter');
    await page.waitForFunction(() => document.getElementById('zoom-value').textContent === '125%');
    assert.equal(await menu.isHidden(), true);
    assert.equal(await trigger.evaluate(el => document.activeElement === el), true);
    checks.push('invalid input preserves camera and valid percent commits through the engine');
    await open(); await input.fill('0'); await input.press('Enter');
    await page.waitForFunction(() => document.getElementById('zoom-value').textContent === '2%');
    await open(); await input.fill('99999'); await input.press('Enter');
    await page.waitForFunction(() => document.getElementById('zoom-value').textContent === '25600%');
    checks.push('engine retains 2% and 25600% camera limits');
    await open(); await page.locator('[data-zoom-menu-action="zoom-50"]').click();
    await page.waitForFunction(() => document.getElementById('zoom-value').textContent === '50%');
    await open(); await page.locator('[data-zoom-menu-action="zoom-in"]').click();
    await page.waitForFunction(() => document.getElementById('zoom-value').textContent === '57%');
    await open(); await page.locator('[data-zoom-menu-action="zoom-fit"]').click();
    const fit = await trigger.innerText(); assert.ok(Number.parseFloat(fit) > 1 && Number.parseFloat(fit) < 25600);
    await page.locator('#viewport').click({ position: { x: 350, y: 200 } });
    await page.keyboard.press('Shift+1'); assert.equal(await trigger.innerText(), fit);
    checks.push('preset, incremental zoom and menu/keyboard full-page fit stay synchronized');
    await open();
    for (const key of ['pixel-grid', 'snap-pixel-grid', 'layout-guides', 'rulers', 'multiplayer-cursors', 'property-labels', 'comments']) {
      const toggle = page.locator(`[data-zoom-menu-toggle="${key}"]`), before = await toggle.getAttribute('aria-checked');
      await toggle.click(); assert.equal(await toggle.getAttribute('aria-checked'), before === 'true' ? 'false' : 'true');
      assert.equal(await menu.isVisible(), true); await toggle.click();
    }
    checks.push('all seven view toggles update live engine state and leave the menu open');
    await page.locator('[data-zoom-menu-submenu="outlines"]').hover();
    for (const key of ['show-outlines', 'outlines-hidden-layers', 'outlines-object-bounds']) {
      const toggle = page.locator(`[data-zoom-submenu-toggle="${key}"]`), before = await toggle.getAttribute('aria-checked');
      await toggle.click(); assert.equal(await toggle.getAttribute('aria-checked'), before === 'true' ? 'false' : 'true'); await toggle.click();
    }
    await page.locator('[data-zoom-menu-submenu="pixel-preview"]').hover();
    for (const value of ['1x', '2x', 'disabled']) {
      const option = page.locator(`[data-zoom-submenu-value="${value}"]`); await option.click(); assert.equal(await option.getAttribute('aria-checked'), 'true');
      assert.equal(await page.locator('[data-zoom-submenu-choice="pixel-preview"][aria-checked="true"]').count(), 1);
    }
    checks.push('outline submenu and exclusive pixel-preview choices publish authoritative state');
    await page.locator('#viewport').click({ position: { x: 350, y: 200 } }); assert.equal(await menu.isHidden(), true);
    await open(); await page.keyboard.press('ArrowDown');
    assert.equal(await page.locator('[data-zoom-menu-action="zoom-in"]').evaluate(el => document.activeElement === el), true);
    await page.keyboard.press('End'); assert.equal(await page.locator('[data-zoom-menu-toggle="comments"]').evaluate(el => document.activeElement === el), true);
    await page.keyboard.press('Tab'); assert.equal(await menu.isHidden(), true);
    checks.push('outside click, keyboard item navigation and Tab close retain their own lifecycle');
    await page.setViewportSize({ width: 1024, height: 700 }); await open(); await shot('narrow-menu');
    await page.locator('[data-zoom-menu-submenu="outlines"]').hover();
    const bounds = await page.locator('#inspector-zoom-submenu-outlines').boundingBox(); assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 1024);
    checks.push('menu and positioned submenu remain reachable in a narrow editor window');
    await page.keyboard.press('Escape'); await page.setViewportSize({ width: 1440, height: 1000 });
    await page.locator('#inspector-present-trigger').click(); assert.equal(await page.locator('#inspector-prototype-menu').isVisible(), true);
    await open(); assert.equal(await page.locator('#inspector-prototype-menu').isHidden(), true);
    await page.locator('#inspector-present-trigger').click(); assert.equal(await menu.isHidden(), true);
    await page.locator('#viewport').click({ position: { x: 350, y: 200 } });
    checks.push('React zoom and the existing Prototype menu close one another');
    await page.locator('#viewport').click({ position: { x: 10, y: 100 } }); await page.keyboard.press('Escape');
    await page.keyboard.press('Meta+Backslash');
    await page.waitForFunction(() => document.body.classList.contains('ui-minimized'));
    await open(); await input.fill('100'); await input.press('Enter');
    await page.waitForFunction(() => document.getElementById('zoom-value').textContent === '100%');
    assert.equal(await page.locator('#inspector-toolbar-zoom-slot #editor-view-options-root').count(), 1);
    await page.keyboard.press('Meta+Backslash');
    await page.waitForFunction(() => !document.body.classList.contains('ui-minimized'));
    assert.equal(await page.locator('.inspector-zoom-slot--tabs #editor-view-options-root').count(), 1);
    await open(); await page.keyboard.press('Escape');
    checks.push('the same React root remains interactive when the engine moves it between normal and minimized toolbar slots');
    await checkPrototypeLaunch({ page, context, origin, shot, checks, enableFlow: () => { manifest.nodes[0].prototypeStartingPoint = { name: 'Flow A' }; } });
    await checkHelpShell({ page, checks, shot });
    await checkMainMenuShell({ page, checks, shot });
    await checkProfileShell({ page, checks, shot });
    await checkProjectMenuShell({ page, checks, shot });
    await checkFileHeader({ page, checks, shot });
    await checkKeyboardShortcuts({ page, checks, shot });
    await checkVersionHistoryShell({ page, checks, shot });
    if (process.env.FIGMIG_EDITOR_HISTORY_PREFIX_ONLY === '1') {
      checks.push('Diagnostic History run replays the exact full-suite prefix and stops after History; later Editor surfaces are not checked');
    } else {
    await checkBranchingShell({ page, checks, shot });
    await checkSidebarShell({ page, checks, shot });
    await checkEditorSettings({ page, checks, shot });
    await checkUrlImport({ page, checks, shot });
    // Font replacement changes document text. Use its own isolated manifest
    // rather than coupling subsequent checks to the two-frame history fixture.
    const fontsPage = await context.newPage();
    try {
      fontsPage.setDefaultTimeout(15000);
      await fontsPage.goto(`${origin}/design/?manifest=/fonts-fixture.json&restore-local-scene=0&audit=1`);
      await waitForEditorReady(fontsPage);
      await fontsPage.evaluate(() => document.fonts.ready);
      await checkMissingFonts({ page: fontsPage, checks, shot: name => fontsPage.screenshot({ path: path.join(artifacts, `${name}.png`), animations: 'disabled' }) });
    } finally { await fontsPage.close(); }
    const findPage = await context.newPage();
    try {
      findPage.setDefaultTimeout(15000);
      await findPage.goto(`${origin}/design/?manifest=/find-fixture.json&restore-local-scene=0&audit=1`);
      await waitForEditorReady(findPage);
      await findPage.evaluate(() => document.fonts.ready);
      await checkSidebarFind({ page: findPage, checks, shot: name => findPage.screenshot({ path: path.join(artifacts, `${name}.png`), animations: 'disabled' }) });
    } finally { await findPage.close(); }
    const layersPage = await context.newPage();
    const previousLayersCapture = process.env.FIGMIG_EDITOR_LAYERS_CAPTURE;
    try {
      // Explicitly authorize this helper only within the private fixture page;
      // its loopback/manifest marker/document-scope guards still run unchanged.
      process.env.FIGMIG_EDITOR_LAYERS_CAPTURE = '1';
      layersPage.setDefaultTimeout(15000);
      await layersPage.goto(`${origin}/design/?manifest=/layers-fixture.json&restore-local-scene=0&audit=1`);
      await waitForEditorReady(layersPage);
      await layersPage.evaluate(() => document.fonts.ready);
      await checkLayers({ page: layersPage, checks, shot: name => layersPage.screenshot({ path: path.join(artifacts, `${name}.png`), animations: 'disabled' }) });
    } finally {
      if (previousLayersCapture === undefined) delete process.env.FIGMIG_EDITOR_LAYERS_CAPTURE;
      else process.env.FIGMIG_EDITOR_LAYERS_CAPTURE = previousLayersCapture;
      await layersPage.close();
    }
    const assetsPage = await context.newPage();
    const previousAssetsCapture = process.env.FIGMIG_EDITOR_ASSETS_CAPTURE;
    try {
      process.env.FIGMIG_EDITOR_ASSETS_CAPTURE = '1';
      assetsPage.setDefaultTimeout(15000);
      await assetsPage.goto(`${origin}/design/?manifest=/assets-fixture.json&restore-local-scene=0&audit=1`);
      await waitForEditorReady(assetsPage);
      await assetsPage.evaluate(() => document.fonts.ready);
      await checkAssets({ page: assetsPage, checks, shot: name => assetsPage.screenshot({ path: path.join(artifacts, `${name}.png`), animations: 'disabled' }) });
    } finally {
      if (previousAssetsCapture === undefined) delete process.env.FIGMIG_EDITOR_ASSETS_CAPTURE;
      else process.env.FIGMIG_EDITOR_ASSETS_CAPTURE = previousAssetsCapture;
      await assetsPage.close();
    }
    const agentsPage = await context.newPage();
    const previousAgentsCapture = process.env.FIGMIG_EDITOR_AGENTS_CAPTURE;
    try {
      process.env.FIGMIG_EDITOR_AGENTS_CAPTURE = '1';
      agentsPage.setDefaultTimeout(15000);
      await agentsPage.goto(`${origin}/design/?manifest=/agents-fixture.json&restore-local-scene=0&audit=1`);
      await waitForEditorReady(agentsPage);
      await agentsPage.evaluate(() => document.fonts.ready);
      await checkAgents({ page: agentsPage, checks, shot: name => agentsPage.screenshot({ path: path.join(artifacts, `${name}.png`), animations: 'disabled' }) });
    } finally {
      if (previousAgentsCapture === undefined) delete process.env.FIGMIG_EDITOR_AGENTS_CAPTURE;
      else process.env.FIGMIG_EDITOR_AGENTS_CAPTURE = previousAgentsCapture;
      await agentsPage.close();
    }
    const contextMenuPage = await context.newPage();
    const previousContextMenuCapture = process.env.FIGMIG_EDITOR_CONTEXT_MENU_CAPTURE;
    try {
      process.env.FIGMIG_EDITOR_CONTEXT_MENU_CAPTURE = '1';
      contextMenuPage.setDefaultTimeout(15000);
      await contextMenuPage.goto(`${origin}/design/?manifest=/context-menu-fixture.json&restore-local-scene=0&audit=1`);
      await waitForEditorReady(contextMenuPage);
      await contextMenuPage.evaluate(() => document.fonts.ready);
      await checkContextMenu({ page: contextMenuPage, checks, shot: name => contextMenuPage.screenshot({ path: path.join(artifacts, `${name}.png`), animations: 'disabled' }) });
    } finally {
      if (previousContextMenuCapture === undefined) delete process.env.FIGMIG_EDITOR_CONTEXT_MENU_CAPTURE;
      else process.env.FIGMIG_EDITOR_CONTEXT_MENU_CAPTURE = previousContextMenuCapture;
      await contextMenuPage.close();
    }
    const sharingPage = await context.newPage();
    const previousSharingCapture = process.env.FIGMIG_EDITOR_SHARING_CAPTURE;
    try {
      process.env.FIGMIG_EDITOR_SHARING_CAPTURE = '1';
      sharingPage.setDefaultTimeout(15000);
      await sharingPage.goto(`${origin}/design/?manifest=/sharing-fixture.json&restore-local-scene=0&audit=1`);
      await waitForEditorReady(sharingPage);
      await sharingPage.evaluate(() => document.fonts.ready);
      await checkSharing({ page: sharingPage, checks, shot: name => sharingPage.screenshot({ path: path.join(artifacts, `${name}.png`), animations: 'disabled' }) });
    } finally {
      if (previousSharingCapture === undefined) delete process.env.FIGMIG_EDITOR_SHARING_CAPTURE;
      else process.env.FIGMIG_EDITOR_SHARING_CAPTURE = previousSharingCapture;
      await sharingPage.close();
    }
    const quickToolbarPage = await context.newPage();
    const previousQuickToolbarCapture = process.env.FIGMIG_EDITOR_QUICK_TOOLBAR_CAPTURE;
    try {
      process.env.FIGMIG_EDITOR_QUICK_TOOLBAR_CAPTURE = '1';
      quickToolbarPage.setDefaultTimeout(15000);
      await quickToolbarPage.goto(`${origin}/design/?manifest=/quick-toolbar-fixture.json&restore-local-scene=0&audit=1`);
      await waitForEditorReady(quickToolbarPage);
      await quickToolbarPage.evaluate(() => document.fonts.ready);
      await checkQuickToolbar({ page: quickToolbarPage, checks, shot: name => quickToolbarPage.screenshot({ path: path.join(artifacts, `${name}.png`), animations: 'disabled' }) });
    } finally {
      if (previousQuickToolbarCapture === undefined) delete process.env.FIGMIG_EDITOR_QUICK_TOOLBAR_CAPTURE;
      else process.env.FIGMIG_EDITOR_QUICK_TOOLBAR_CAPTURE = previousQuickToolbarCapture;
      await quickToolbarPage.close();
    }
    const inspectorFramePage = await context.newPage();
    const previousInspectorFrameCapture = process.env.FIGMIG_EDITOR_INSPECTOR_FRAME_CAPTURE;
    try {
      process.env.FIGMIG_EDITOR_INSPECTOR_FRAME_CAPTURE = '1';
      inspectorFramePage.setDefaultTimeout(15000);
      await inspectorFramePage.goto(`${origin}/design/?manifest=/inspector-frame-fixture.json&restore-local-scene=0&audit=1`);
      await waitForEditorReady(inspectorFramePage);
      await inspectorFramePage.evaluate(() => document.fonts.ready);
      await checkInspectorFrame({ page: inspectorFramePage, checks, shot: name => inspectorFramePage.screenshot({ path: path.join(artifacts, `${name}.png`), animations: 'disabled' }) });
    } finally {
      if (previousInspectorFrameCapture === undefined) delete process.env.FIGMIG_EDITOR_INSPECTOR_FRAME_CAPTURE;
      else process.env.FIGMIG_EDITOR_INSPECTOR_FRAME_CAPTURE = previousInspectorFrameCapture;
      await inspectorFramePage.close();
    }
    const commentsPage = await context.newPage();
    const previousCommentsCapture = process.env.FIGMIG_EDITOR_COMMENTS_CAPTURE;
    const previousCommentsGeometry = process.env.FIGMIG_EDITOR_COMMENTS_GEOMETRY;
    try {
      process.env.FIGMIG_EDITOR_COMMENTS_CAPTURE = '1';
      process.env.FIGMIG_EDITOR_COMMENTS_GEOMETRY = '1';
      commentsPage.setDefaultTimeout(15000);
      await commentsPage.goto(`${origin}/design/?manifest=/comments-fixture.json&audit=1`);
      await waitForEditorReady(commentsPage);
      await commentsPage.evaluate(() => document.fonts.ready);
      await checkComments({ page: commentsPage, checks, shot: name => commentsPage.screenshot({ path: path.join(artifacts, `${name}.png`), animations: 'disabled' }) });
    } finally {
      if (previousCommentsCapture === undefined) delete process.env.FIGMIG_EDITOR_COMMENTS_CAPTURE;
      else process.env.FIGMIG_EDITOR_COMMENTS_CAPTURE = previousCommentsCapture;
      if (previousCommentsGeometry === undefined) delete process.env.FIGMIG_EDITOR_COMMENTS_GEOMETRY;
      else process.env.FIGMIG_EDITOR_COMMENTS_GEOMETRY = previousCommentsGeometry;
      await commentsPage.close();
    }
    for (const [captureFlag, manifest, check] of [
      ['FIGMIG_EDITOR_INSPECTOR_POSITION_CAPTURE', '/inspector-position-fixture.json', checkInspectorPosition],
      ['FIGMIG_EDITOR_INSPECTOR_LAYOUT_CAPTURE', '/inspector-layout-fixture.json', options => captureInspectorLayout({ ...options, expectReact: true })],
      ['FIGMIG_EDITOR_INSPECTOR_APPEARANCE_CAPTURE', '/inspector-appearance-fixture.json', options => captureInspectorAppearance({ ...options, expectReact: true })],
      ['FIGMIG_EDITOR_INSPECTOR_APPEARANCE_VARIABLES', '/inspector-appearance-variables-fixture.json', options => captureInspectorAppearanceVariables({ ...options, expectReact: true })],
      ['FIGMIG_EDITOR_INSPECTOR_APPEARANCE_INTERACTIONS', '/inspector-appearance-interactions-fixture.json', captureInspectorAppearanceInteractions],
      ['FIGMIG_EDITOR_INSPECTOR_VECTOR_POINT_CAPTURE', '/inspector-vector-point-fixture.json', options => captureInspectorVectorPoints({ ...options, expectReact: true })],
      ['FIGMIG_EDITOR_INSPECTOR_FILL_SPECIALIZED', FILL_SPECIALIZED_MANIFEST, captureFillSpecialized],
    ]) {
      const positionPage = await context.newPage(), previousCapture = process.env[captureFlag];
      try {
        process.env[captureFlag] = '1';
        positionPage.setDefaultTimeout(15000);
        await positionPage.goto(`${origin}/design/?manifest=${manifest}&audit=1`);
        await waitForEditorReady(positionPage);
        await positionPage.evaluate(() => document.fonts.ready);
        await check({ page: positionPage, checks, emitArtifact, shot: name => positionPage.screenshot({ path: path.join(artifacts, `${name}.png`), animations: 'disabled' }) });
      } finally {
        if (previousCapture === undefined) delete process.env[captureFlag];
        else process.env[captureFlag] = previousCapture;
        await positionPage.close();
      }
    }
    }
  }
  assert.deepEqual(errors, []); assert.deepEqual(missing, []); assert.deepEqual(unexpected, []);
} catch (error) {
  failure = error.stack || String(error); process.exitCode = 1;
  console.error(failure);
  if (page) console.error(await page.evaluate(() => ({ focus: document.activeElement?.outerHTML.slice(0, 400), minimized: document.body.classList.contains('ui-minimized') })).catch(() => null));
  if (page) await page.screenshot({ path: path.join(artifacts, 'failure.png') }).catch(() => {});
} finally {
  const cleanupDetails = [];
  const closeOwnedResource = async (name, close, timeoutMs) => {
    const entry = { name, status: 'closing', startedAt: new Date().toISOString() };
    cleanupDetails.push(entry);
    await emitArtifact('cleanup-progress.json', JSON.stringify({ checks, errors, missing, unexpected,
      failure, browserConnected: browser?.isConnected() ?? false, cleanupDetails }, null, 2) + '\n');
    let timer;
    try {
      const result = await Promise.race([
        Promise.resolve().then(close).then(() => ({ status: 'closed' }),
          error => ({ status: 'error', error: error.stack || String(error) })),
        new Promise(resolve => { timer = setTimeout(() => resolve({ status: 'timeout', timeoutMs }), timeoutMs); }),
      ]);
      Object.assign(entry, result, { finishedAt: new Date().toISOString() });
    } finally {
      clearTimeout(timer);
    }
    await emitArtifact('cleanup-progress.json', JSON.stringify({ checks, errors, missing, unexpected,
      failure, browserConnected: browser?.isConnected() ?? false, cleanupDetails }, null, 2) + '\n');
  };
  // A stuck context close must not strand the owned browser, fixture listener,
  // or final evidence. A timeout remains a failing lifecycle check.
  if (context) await closeOwnedResource('browser-context', () => context.close(), 15000);
  if (browser) await closeOwnedResource('browser', () => browser.close(), 45000);
  if (server.listening) await closeOwnedResource('fixture-server', () => new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
    server.closeAllConnections();
  }), 5000);
  const cleanup = cleanupDetails.every(entry => entry.status === 'closed') ? 'closed' : 'failed';
  if (cleanup !== 'closed') {
    failure ||= 'Private Editor fixture cleanup did not complete; inspect cleanupDetails';
    process.exitCode = 1;
  }
  await writeFile(path.join(artifacts, 'result.json'), JSON.stringify({ checks, errors, missing, unexpected, legacyManifestProbes,
    webRoot: {mode:root?'artifact':'source',path:path.resolve(repo,root||'.')},
    failure, cleanup, cleanupDetails }, null, 2));
  console.log(JSON.stringify({ checks: checks.length, errors, missing, unexpected, legacyManifestProbes, failure, cleanup, cleanupDetails, artifacts }));
}
