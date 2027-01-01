import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const viewerRoot = path.dirname(fileURLToPath(import.meta.url));
const entryPath = path.join(viewerRoot, 'viewer-app.js');

const stalePathMatchers = [
  /^rendering\//,
  /^interactions\//,
  /^ui\//,
  /^modules\/(?:rendering|interactions|state|ui)\//,
  /^viewer-app-integrated\.js$/,
];

// SourceTextModule parses and links browser-style ESM without evaluating it.
// Evaluation is intentionally skipped because the viewer modules expect DOM globals.
const graphProbeSource = String.raw`
  import fs from 'node:fs';
  import path from 'node:path';
  import vm from 'node:vm';

  const entryPath = path.resolve(JSON.parse(process.argv[1]).entryPath);
  const modules = new Map();
  const edges = new Map();

  function moduleRequests(module) {
    if (Array.isArray(module.moduleRequests)) {
      return module.moduleRequests.map((request) => request.specifier);
    }
    return Array.from(module.dependencySpecifiers || []);
  }

  function resolveRelativeImport(specifier, importerPath) {
    if (!specifier.startsWith('.')) {
      throw new Error('Unsupported bare static import "' + specifier + '" in ' + importerPath);
    }
    const pathPart = specifier.split(/[?#]/, 1)[0];
    const targetPath = path.resolve(path.dirname(importerPath), pathPart);
    const stat = fs.statSync(targetPath, { throwIfNoEntry: false });
    if (!stat?.isFile()) {
      throw new Error('Static import "' + specifier + '" from ' + importerPath + ' does not resolve to a file');
    }
    if (!/\.(?:m?js)$/i.test(targetPath)) {
      throw new Error('Static import "' + specifier + '" from ' + importerPath + ' is not a JavaScript module');
    }
    return targetPath;
  }

  function getModule(modulePath) {
    const absolutePath = path.resolve(modulePath);
    if (modules.has(absolutePath)) {
      return modules.get(absolutePath);
    }
    const source = fs.readFileSync(absolutePath, 'utf8');
    const module = new vm.SourceTextModule(source, { identifier: absolutePath });
    modules.set(absolutePath, module);
    edges.set(absolutePath, moduleRequests(module).map((specifier) => ({
      specifier,
      target: resolveRelativeImport(specifier, absolutePath),
    })));
    return module;
  }

  try {
    const entryModule = getModule(entryPath);
    await entryModule.link((specifier, referencingModule) => {
      return getModule(resolveRelativeImport(specifier, referencingModule.identifier));
    });
    process.stdout.write(JSON.stringify({
      modules: Array.from(modules.keys()),
      edges: Array.from(edges, ([source, imports]) => ({ source, imports })),
    }));
  } catch (error) {
    process.stderr.write(error?.stack || String(error));
    process.exitCode = 1;
  }
`;

function readActiveModuleGraph() {
  const result = spawnSync(
    process.execPath,
    [
      '--no-warnings',
      '--experimental-vm-modules',
      '--input-type=module',
      '--eval',
      graphProbeSource,
      JSON.stringify({ entryPath }),
    ],
    {
      cwd: viewerRoot,
      encoding: 'utf8',
      maxBuffer: 4 * 1024 * 1024,
    },
  );

  assert.equal(
    result.status,
    0,
    `Active viewer module graph failed to parse or link:\n${result.stderr || result.stdout}`,
  );
  return JSON.parse(result.stdout);
}

function relativeViewerPath(modulePath) {
  return path.relative(viewerRoot, modulePath).split(path.sep).join('/');
}

function findCycle(graph) {
  const adjacency = new Map(graph.edges.map(({ source, imports }) => [
    source,
    imports.map(({ target }) => target),
  ]));
  const visited = new Set();
  const active = new Set();
  const stack = [];

  function visit(modulePath) {
    if (active.has(modulePath)) {
      const cycleStart = stack.indexOf(modulePath);
      return stack.slice(cycleStart).concat(modulePath);
    }
    if (visited.has(modulePath)) {
      return null;
    }
    visited.add(modulePath);
    active.add(modulePath);
    stack.push(modulePath);
    for (const dependencyPath of adjacency.get(modulePath) || []) {
      const cycle = visit(dependencyPath);
      if (cycle) {
        return cycle;
      }
    }
    stack.pop();
    active.delete(modulePath);
    return null;
  }

  return visit(entryPath);
}

test('active viewer module graph is parseable, linked, acyclic, and avoids stale trees', () => {
  const graph = readActiveModuleGraph();
  assert.ok(graph.modules.includes(entryPath), 'active graph must include viewer-app.js');

  for (const modulePath of graph.modules) {
    const relativePath = relativeViewerPath(modulePath);
    assert.ok(
      relativePath && relativePath !== '..' && !relativePath.startsWith('../'),
      `active module escapes apps/viewer_app: ${modulePath}`,
    );
    assert.ok(
      !stalePathMatchers.some((matcher) => matcher.test(relativePath)),
      `active viewer imports stale module: ${relativePath}`,
    );
  }

  const cycle = findCycle(graph);
  assert.equal(
    cycle,
    null,
    cycle ? `active viewer module cycle: ${cycle.map(relativeViewerPath).join(' -> ')}` : '',
  );
});

test('active literal design actions retain both surface and control ownership references', () => {
  const graph = readActiveModuleGraph();
  const source = graph.modules.map((modulePath) => readFileSync(modulePath, 'utf8')).join('\n');
  const actionNames = new Set(
    Array.from(source.matchAll(/data-design-action=["']([A-Za-z0-9_-]+)["']/g), (match) => match[1]),
  );

  // Migrated sections no longer emit delegated HTML actions. Pin retained
  // native owners explicitly instead of requiring obsolete actions by count.
  for (const action of ['set-stroke-width-profile',
    'set-effect-blend-mode', 'set-font-family', 'apply-document-style']) {
    assert.ok(actionNames.has(action), `retained native action ${action} must have a surface`);
  }
  for (const action of ['set-page-variable-mode', 'toggle-appearance-corners', 'toggle-appearance-visibility',
    'set-blend-mode', 'remove-blend-mode', 'set-appearance-variable-mode', 'detach-appearance-variable',
    'corner-radius', 'appearance-opacity', 'appearance-count', 'appearance-star-ratio']) {
    assert.equal(actionNames.has(action), false, `retired React-owned action ${action} must not emit native HTML`);
  }
  for (const actionName of actionNames) {
    const referenceCount = source.split(actionName).length - 1;
    assert.ok(
      referenceCount >= 2,
      `design action "${actionName}" has only one active reference; its surface or control owner is orphaned`,
    );
  }
});

test('viewer imports every page-order helper it uses directly', () => {
  const source = readFileSync(entryPath, 'utf8');
  const importMatch = source.match(/import\s*\{([^}]+)\}\s*from\s*['"]\.\/data\/page-order\.js['"]/);

  assert.ok(importMatch, 'viewer-app.js must statically import the page-order module');
  const importedNames = new Set(importMatch[1].split(',').map((name) => name.trim()).filter(Boolean));
  for (const helperName of [
    'sortPagesLikeFigma',
    'shouldUseVariablesPreviewPageOrder',
  ]) {
    assert.ok(importedNames.has(helperName), `viewer-app.js must import ${helperName}`);
  }
  assert.ok(!importedNames.has('normalizedPageOrderName'), 'viewer-app.js must not retain the unused direct normalization import');
});

test('viewer imports document-record helpers from their active owner', () => {
  const source = readFileSync(entryPath, 'utf8');
  const importMatch = source.match(/import\s*\{([^}]+)\}\s*from\s*['"]\.\/core\/document-records\.js['"]/);

  assert.ok(importMatch, 'viewer-app.js must statically import the document-record module');
  const importedNames = new Set(importMatch[1].split(',').map((name) => name.trim()).filter(Boolean));
  const exportedNames = [
    'cloneNodeRecord',
    'clonePageRecord',
    'documentRecordsEquivalent',
    'normalizedPageBounds',
    'persistenceSignature',
  ];
  for (const helperName of exportedNames) {
    assert.ok(importedNames.has(helperName), `viewer-app.js must import ${helperName}`);
    assert.doesNotMatch(source, new RegExp(`function\\s+${helperName}\\s*\\(`), `${helperName} must not be redefined inline`);
  }
  for (const helperName of exportedNames) {
    const callCount = source.match(new RegExp(`\\b${helperName}\\s*\\(`, 'g'))?.length || 0;
    assert.ok(callCount > 0, `viewer-app.js must still use ${helperName}`);
  }
});

test('document render mode initializes only after its controller exists', () => {
  const source = readFileSync(entryPath, 'utf8');
  const controllerIndex = source.indexOf('const documentRenderModeController = createDocumentRenderModeUtils(');
  const initializationIndex = source.indexOf('documentRenderMode = initialDocumentRenderMode();');

  assert.ok(controllerIndex >= 0, 'viewer must create the document render mode controller');
  assert.ok(initializationIndex > controllerIndex, 'render mode initialization must follow controller creation');
  assert.doesNotMatch(
    source,
    /let\s+documentRenderMode\s*=\s*initialDocumentRenderMode\s*\(/,
    'render mode must not call through a controller that is still in the temporal dead zone',
  );
  for (const helperName of [
    'normalizeDocumentRenderMode',
    'initialDocumentRenderMode',
    'persistDocumentRenderMode',
    'applyDocumentRenderMode',
  ]) {
    assert.doesNotMatch(
      source,
      new RegExp(`function\\s+${helperName}\\s*\\(`),
      `${helperName} must come directly from the extracted controller`,
    );
  }
});

test('controller factories do not read extracted bindings before initialization', () => {
  const source = readFileSync(entryPath, 'utf8');
  const toolbarControllerIndex = source.indexOf('} = createToolbarStateUtils({');
  const nodeTypeControllerIndex = source.indexOf('} = createNodeTypeUtils({');
  const sceneCoordinateControllerIndex = source.indexOf('} = createSceneCoordinateUtils({');
  const commentsDomainControllerIndex = source.indexOf('const commentsUi = createCommentsDomainController({');
  const zoomControllerIndex = source.indexOf('} = createZoomMenuUtils({');
  const profileControllerIndex = source.indexOf('} = createProfileMenuController({');
  const prototypeControllerIndex = source.indexOf('} = createPrototypeViewMenuController({');
  const sidebarMainControllerIndex = source.indexOf('} = createSidebarMainMenuUtils({');
  const sidebarProjectControllerIndex = source.indexOf('} = createSidebarProjectMenuUtils({');

  assert.ok(toolbarControllerIndex >= 0, 'viewer must create the toolbar state controller');
  assert.ok(nodeTypeControllerIndex > toolbarControllerIndex, 'node type controller must follow toolbar state initialization');
  assert.ok(sceneCoordinateControllerIndex >= 0, 'viewer must create the scene coordinate controller');
  assert.ok(commentsDomainControllerIndex > sceneCoordinateControllerIndex, 'Comments domain controller must follow scene coordinate initialization');
  assert.ok(zoomControllerIndex >= 0, 'viewer must create the zoom menu controller');
  assert.ok(profileControllerIndex > zoomControllerIndex, 'profile menu controller must follow zoom controller initialization');
  assert.ok(prototypeControllerIndex > profileControllerIndex, 'prototype menu controller must follow profile controller initialization');
  assert.ok(sidebarMainControllerIndex > prototypeControllerIndex, 'sidebar menus must follow peer menu initialization');
  assert.ok(sidebarProjectControllerIndex > sidebarMainControllerIndex, 'project menu controller must follow main menu initialization');
  const sidebarMainFactoryEnd = source.indexOf('\n    });', sidebarMainControllerIndex);
  assert.ok(sidebarMainFactoryEnd > sidebarMainControllerIndex, 'viewer must close the sidebar main menu factory call');
  const sidebarMainFactorySource = source.slice(sidebarMainControllerIndex, sidebarMainFactoryEnd);
  assert.match(
    sidebarMainFactorySource,
    /closeSidebarProjectMenu:\s*\(\.\.\.args\)\s*=>\s*closeSidebarProjectMenu\(\.\.\.args\)/,
    'the main menu must defer its project-menu callback until both controllers exist',
  );
  assert.doesNotMatch(
    sidebarMainFactorySource,
    /^\s*closeSidebarProjectMenu,\s*$/m,
    'the main menu factory must not eagerly read the later project-menu binding',
  );

  const profileFactoryEnd = source.indexOf('\n    });', profileControllerIndex);
  assert.ok(profileFactoryEnd > profileControllerIndex, 'viewer must close the profile menu factory call');
  const profileFactorySource = source.slice(profileControllerIndex, profileFactoryEnd);
  assert.match(
    profileFactorySource,
    /closePrototypeViewMenu:\s*\(\.\.\.args\)\s*=>\s*closePrototypeViewMenu\(\.\.\.args\)/,
    'the profile menu must defer its reciprocal prototype-menu callback',
  );

  const zoomFactoryEnd = source.indexOf('\n    });', zoomControllerIndex);
  assert.ok(zoomFactoryEnd > zoomControllerIndex, 'viewer must close the zoom menu factory call');
  const zoomFactorySource = source.slice(zoomControllerIndex, zoomFactoryEnd);
  for (const helperName of ['closeProfileMenu', 'closePrototypeViewMenu']) {
    assert.match(
      zoomFactorySource,
      new RegExp(`${helperName}:\\s*\\(\\.\\.\\.args\\)\\s*=>\\s*${helperName}\\(\\.\\.\\.args\\)`),
      `zoom menu must defer ${helperName} until peer controllers exist`,
    );
  }
});

test('zoom menu behavior has one active owner', () => {
  const source = readFileSync(entryPath, 'utf8');
  assert.doesNotMatch(source, /\blet\s+cachedZoomMenuKey\b/);
  for (const helperName of [
    'renderZoomMenu',
    'closeZoomMenu',
    'openZoomMenu',
    'toggleZoomMenu',
  ]) {
    assert.doesNotMatch(
      source,
      new RegExp(`function\\s+${helperName}\\s*\\(`),
      `${helperName} must come from zoom-menu-utils.js`,
    );
  }
});

test('profile menu behavior has one active owner', () => {
  const source = readFileSync(entryPath, 'utf8');
  for (const helperName of [
    'profileInitials',
    'profileAvatarHtml',
    'currentProfileIdentity',
    'realtimeProfileViewers',
    'renderProfileAvatars',
    'renderProfileMenu',
    'closeProfileMenu',
    'openProfileMenu',
    'toggleProfileMenu',
  ]) {
    assert.doesNotMatch(
      source,
      new RegExp(`function\\s+${helperName}\\s*\\(`),
      `${helperName} must come from profile-menu-controller.js`,
    );
  }
});

test('Comments have one typed UI owner, a native domain owner and a headless account service', async () => {
  const source = readFileSync(entryPath, 'utf8');
  const active = new Set(readActiveModuleGraph().modules.map(relativeViewerPath));
  for (const owner of ['comments-domain-controller', 'comments-native-owner', 'comments-react-adapter', 'comments-placement']) {
    assert.ok(active.has(`viewer-app/${owner}.js`), `${owner} must be linked into the active viewer`);
  }
  assert.equal(active.has('viewer-app/local-comments-panel.js'), false);
  // The small inverse-scale/placement and persisted emoji preference helpers
  // remain native. Their presence must not resurrect the retired UI controller.
  assert.ok(active.has('viewer-app/local-comment-controller.js'));
  assert.equal((source.match(/\bcreateCommentsDomainController\(/g) || []).length, 1);
  assert.match(source, /cancelCommentComposer, editComment, closeComment, deleteComment \} = commentsUi/);
  assert.doesNotMatch(source, /createLocalCommentController|createLocalCommentsPanel/);
  for (const helperName of [
    'commentComposeMarkup', 'commentMarkup', 'openCommentComposer', 'addCommentAt',
    'pageCommentCount', 'commentForId', 'commentTimestampLabel', 'commentComposerValue',
    'cancelCommentComposer', 'commitCommentComposer', 'editComment', 'closeComment', 'deleteComment',
  ]) {
    assert.doesNotMatch(source, new RegExp(`function\\s+${helperName}\\s*\\(`),
      `${helperName} must not duplicate the Comments domain or React owner`);
  }
  assert.doesNotMatch(source, /state\.(?:commentComposer|commentThreadReplyDraft|commentThreadMenuId|commentThreadReactionPickerId)\b/);
  assert.match(source, /state\.commentRegionDraft/);
  const loader = readFileSync(path.join(viewerRoot, 'viewer-loader.js'), 'utf8');
  assert.match(loader, /import\('\.\/viewer-app\/comments-account-service\.js'\)/);
  assert.match(loader, /const commentService = createCommentsAccountService\(/);
  const mount = loader.slice(loader.indexOf('function mountCommentsPanel('), loader.indexOf('// ── /M14.5'));
  assert.ok(mount.length > 0, 'the loader must retain its account service mount');
  assert.doesNotMatch(mount, /(?:innerHTML|insertAdjacentHTML|createElement)\s*\(?/);
  assert.match(mount, /publishCommentsPanel\?\./); assert.match(mount, /publishCommentsCanvas\?\./);

  const { createCommentsReactAdapter } = await import('./viewer-app/comments-react-adapter.js');
  const main = readFileSync(path.join(viewerRoot, 'src/main.tsx'), 'utf8');
  const methods = ['connectComments', 'publishCommentsPanel', 'publishCommentsCanvas', 'openCommentsComposer',
    'readCommentsComposer', 'isCommentsComposing', 'closeCommentsMenus', 'cancelCommentsComposer', 'handleCommentsEscape'];
  const calls = [], composer = { sessionId: 'captured' };
  const bridge = Object.fromEntries(methods.map(name => [name, (...args) => { calls.push([name, ...args]); return name === 'readCommentsComposer' ? composer : true; }]));
  const deps = { editorUi: bridge, getContext: () => ({ available: false }), getPanel: () => ({}), getCanvas: () => ({}),
    targetCurrent: () => false, validateCommand: () => false, executeCommand: () => false, uploadAttachment: async () => ({}) };
  for (const name of methods) {
    assert.match(main, new RegExp(`\\b${name}\\(`), `${name} must be implemented by the mounted React bridge`);
    assert.throws(() => createCommentsReactAdapter({ ...deps, editorUi: { ...bridge, [name]: undefined } }), /Comments could not load/,
      `An incomplete ${name} bridge must fail before connecting a second UI owner`);
  }
  assert.equal(calls.length, 0);
  const owner = createCommentsReactAdapter(deps);
  assert.equal(calls[0][0], 'connectComments');
  owner.publishPanel({ focusSearch: true }); owner.publishCanvas(); owner.openComposer(composer);
  assert.equal(owner.readComposer(), composer); assert.equal(owner.isComposing(), true);
  owner.closeMenus(); owner.cancelComposer({ keepSelection: false }); owner.handleEscape();
  assert.deepEqual(calls.map(value => value[0]), methods);
  assert.deepEqual(calls[1][1], { focusSearch: true });
  assert.deepEqual(calls[7][1], { keepSelection: false });
});

test('image dialogs use the typed UI owner while native pixels retain a separate operation owner', () => {
  const source = readFileSync(entryPath, 'utf8');
  const active = new Set(readActiveModuleGraph().modules.map(relativeViewerPath));
  assert.ok(active.has('viewer-app/image-dialog-react-adapter.js'));
  assert.ok(active.has('viewer-app/image-toolbar-operation-controller.js'));
  assert.equal(active.has('viewer-app/image-toolbar-dialog-controller.js'), false);
  for (const helperName of ['closeImageToolbarDialog', 'renderImageToolbarDialog']) {
    assert.doesNotMatch(source, new RegExp(`function\\s+${helperName}\\s*\\(`));
  }
  assert.doesNotMatch(source, /state\.imageToolbar(?:Dialog|PromptText|VectorMode|VectorColorCount|VectorThreshold)\b/);
  assert.match(source, /image-toolbar-operations\.js/);
  assert.doesNotMatch(source, /image-tools-paywall-controller/);
});

test('active inspector graph excludes unused duplicate panel modules', () => {
  const graph = readActiveModuleGraph();
  const activePaths = new Set(graph.modules.map(relativeViewerPath));
  const source = readFileSync(entryPath, 'utf8');

  assert.equal(activePaths.has('modules/inspector/prototype-panel.js'), false);
  assert.equal(activePaths.has('modules/inspector/code-panel.js'), false);
  assert.doesNotMatch(source, /\bcreatePrototypePanel\b/);
  assert.doesNotMatch(source, /\bcreateCodePanel\b/);
  assert.match(source, /renderPrototypePanel:\s*\(selectionTarget\)\s*=>\s*renderPrototypePanel\(selectionTarget\)/);
});

test('Appearance UI retirement retains the native document, compositing and canvas publication owners', () => {
  const active = new Set(readActiveModuleGraph().modules.map(relativeViewerPath));
  const source = readFileSync(entryPath, 'utf8');
  assert.ok(active.has('viewer-app/inspector-appearance-react-adapter.js'));
  assert.ok(active.has('viewer-app/inspector-appearance-record-plan.js'));
  assert.ok(active.has('viewer-app/inspector-appearance-transaction.js'));
  assert.equal(active.has('inspector/appearance-section.js'), false);
  assert.equal(existsSync(path.join(viewerRoot, 'inspector/appearance-section.js')), false);
  assert.doesNotMatch(source, /\b(?:createAppearanceSectionRenderer|getAppearanceSectionRenderer|appearanceIndividualCornersOpen|bindDesignAppearanceBlendMenuScroll)\b/);
  for (const retired of ['cornerRadiusInspectorPresentationLifecycle', 'opacityInspectorPresentationLifecycle',
    'inspectorOpacityPresentationAction', 'inspectorCornerRadiusPresentationAction',
    'beginLocalOpacityInspectorPresentationPreview', 'beginLocalCornerRadiusInspectorPresentationPreview',
    'finishOpacityInspectorPresentationInteraction', 'finishCornerRadiusInspectorPresentationInteraction',
    'prepareAppearanceOpacityPreview', 'updateAppearanceOpacityInteractive',
    'inlineFieldHasLiveCommittedAppearanceValue', 'scheduleLiveInlineAppearanceRefresh',
    'syncLocalCornerRadiusInspectorDom']) {
    assert.equal(new RegExp(`\\b${retired}\\b`).test(source), false, `retired UI owner ${retired}`);
  }
  for (const owner of ['designMaskSectionMarkup',
    'syncDocumentCornerRadiusInspectorDom', 'updateInteractiveInspectorSourceOpacity',
    'inspectorAppearanceOpacityPreviewOwnsNode', 'updateInteractiveInspectorPreviewOpacity',
    'finishNumericInspectorPresentationInteraction', 'setSelectionOpacityPercent']) {
    assert.equal(new RegExp(`function\\s+${owner}\\s*\\(`).test(source), true, `retained owner ${owner}`);
  }
  const numericController = readFileSync(path.join(viewerRoot, 'viewer-app/numeric-scrub-controller.js'), 'utf8');
  assert.doesNotMatch(numericController, /prepareAppearanceOpacityPreview|initialCornerRadii|appearance-opacity/);
  assert.doesNotMatch([...active].join('\n'), /(?:^|\/)testfixtures\//m);
});

test('Page core controls retain one React entrance with native command authority and no retired delegated mode owners', () => {
  const source = readFileSync(entryPath, 'utf8');
  const frame = readFileSync(path.join(viewerRoot, 'src/components/organisms/EditorInspectorFrame.tsx'), 'utf8');
  assert.match(frame, /id="editor-inspector-page-root"/);
  assert.match(source, /createInspectorPageReactAdapter/);assert.match(source, /data-inspector-react-slot="page"/);
  assert.match(source, /registerPaintEditorEngine\(\['pageBackground'\], nativePagePaintEditor\)/);
  assert.doesNotMatch(source, /\bpageBackgroundAnchor\b/);
  for (const name of ['toggleCurrentPageBackgroundVisibility', 'designPageVariableModeRowsMarkup', 'designPageVariableModeMenuMarkup',
    'designPageVariableModeSelectMenuMarkup', 'setCurrentPageVariableMode', 'focusPageVariableModeMenu', 'handlePageVariableModeMenuKeydown',
    'designPageUtilitySectionMarkup', 'designPageAgentsCalloutMarkup', 'designPageStyleChevronMarkup', 'designPageEffectStyleIconMarkup',
    'designPageGridStyleIconMarkup', 'selectPageTextStyleRow', 'designPageStyleSwatchMarkup', 'documentStyleRowNameMarkup', 'pageStyleCatalogRow',
    'designPageStyleTreeRowsMarkup', 'designPageStyleRowsMarkup', 'designPageTextStyleGroupRows', 'designPageColorStyleRows',
    'designPageEffectStyleRows', 'designPageGridStyleRows', 'designPageStyleQuestionMarkup', 'designPageStylesPanelMarkup',
    'expandedPageStyleFolderKeys', 'selectedPageTextStyleId', 'designPageAgentsCalloutDismissed']) {
    assert.doesNotMatch(source, new RegExp(`\\b${name}\\b`));
  }
  assert.doesNotMatch(source, /data-design-page-variable-remove|data-design-page-variable-collection/);
  for (const owner of ['pageBackgroundSyntheticPaint', 'pageVariableModeCollections', 'pageVariableModeEntries', 'updatePageRecord',
    'createNativeInspectorPage', 'createNativePagePaintEditor', 'createPageBackgroundHistorySnapshot',
    'createLocalHistorySnapshot', 'applyPersistedPageState']) assert.match(source, new RegExp(`function ${owner}\\(`));
});


test('Export has one retained React interface and guarded native records without retired renderer or delegated UI owners', () => {
  const active = new Set(readActiveModuleGraph().modules.map(relativeViewerPath));
  const source = readFileSync(entryPath, 'utf8');
  for (const module of ['viewer-app/inspector-export-react-adapter.js', 'viewer-app/inspector-export-command-plan.js',
    'viewer-app/inspector-export-record-install.js']) assert.ok(active.has(module), `native Export boundary ${module}`);
  assert.equal(active.has('inspector/export-section.js'), false);
  assert.equal(existsSync(path.join(viewerRoot, 'inspector/export-section.js')), false);
  for (const name of ['focusExportChoiceMenu', 'designPageExportSectionMarkup', 'getExportSectionRenderer',
    'inspectorExportSettingsOwner', 'displayExportSettingsForNode', 'updateExportOwnerSettings', 'updateExportOwnerSetting',
    'designExportConstraintLabel', 'designExportPreviewIsOpen', 'designExportAdvancedPopoverMarkup', 'designExportSectionMarkup',
    'addSelectedExportSetting', 'removeSelectedExportSetting', 'toggleSelectedExportPreview', 'commitExportPopoverField']) {
    assert.equal(new RegExp(`function\\s+${name}\\s*\\(`).test(source), false, `retired Export UI helper ${name}`);
  }
  const state = readFileSync(path.join(viewerRoot, 'state/create-state.js'), 'utf8');
  for (const name of ['designExportPreviewOpen', 'designPageExportPreviewOpen']) {
    assert.equal(new RegExp(`\\b${name}\\b`).test(source + state), false, `retired Export UI state ${name}`);
  }
  for (const owner of ['createNativeInspectorExport', 'selectedNodeExportSettings', 'runSelectedNodeExport',
    'createDefaultExportSetting', 'buildCurrentFrameExportPayload']) {
    assert.equal(new RegExp(`function\\s+${owner}\\s*\\(`).test(source), true, `retained native authority ${owner}`);
  }
  const frame = readFileSync(path.join(viewerRoot, 'src/components/organisms/EditorInspectorFrame.tsx'), 'utf8');
  assert.equal((frame.match(/id="editor-inspector-export-root"/g) || []).length, 1);
  const entry = readFileSync(path.join(viewerRoot, 'src/main.tsx'), 'utf8');
  assert.equal((entry.match(/\['editor-inspector-export-root', <InspectorExportHost/g) || []).length, 1);
  const host = readFileSync(path.join(viewerRoot, 'src/features/inspector-export/host.tsx'), 'utf8');
  assert.equal(/dangerouslySetInnerHTML/.test(host), false, 'React owns controls; the private native port owns preview SVG');
  const verifier = readFileSync(path.join(viewerRoot, '../../scripts/production/verify-web-dist.mjs'), 'utf8');
  for (const route of ['design', 'proto']) assert.ok(verifier.includes(`'${route}/inspector/export-section.js'`));
});

test('Comments rich text has one shipped React owner and retains the old renderer only as a test comparator',()=>{
 const html=readFileSync(path.join(viewerRoot,'index.html'),'utf8');
 const builder=readFileSync(path.join(viewerRoot,'../../scripts/production/build-web.mjs'),'utf8');
 const verifier=readFileSync(path.join(viewerRoot,'../../scripts/production/verify-web-dist.mjs'),'utf8');
 assert.equal(existsSync(path.join(viewerRoot,'comment-rich-text.js')),false);
 assert.doesNotMatch(html,/<script[^>]*src=["'][^"']*comment-rich-text\.js["']/);
 assert.doesNotMatch(builder.match(/const viewerRootScripts = new Set\(\[([\s\S]*?)\]\);/)?.[1]||'',/comment-rich-text/);
 for(const route of ['design','proto'])assert.ok(verifier.includes(`'${route}/comment-rich-text.js'`));
 for(const name of ['viewer-app.js','viewer-loader.js'])assert.doesNotMatch(readFileSync(path.join(viewerRoot,name),'utf8'),/FigmaCommentRichText/);
 const component=readFileSync(path.join(viewerRoot,'src/components/atoms/CommentsRichText.tsx'),'utf8');
 assert.match(component,/function CommentsRichText/);assert.doesNotMatch(component,/dangerouslySetInnerHTML/);
 assert.equal(existsSync(path.join(viewerRoot,'viewer-app/fixtures/comments-native-rich-text-baseline.cjs')),true);
 assert.match(builder,/fixtures\?/,'Production excludes fixture directories, including the native comparator');
});
