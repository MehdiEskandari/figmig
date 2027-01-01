import { TextStyleEditor } from './components/organisms/TextStyleEditor';
import { ColorStyleEditor } from './components/organisms/ColorStyleEditor';
import { colorStyleEditorStore, type ColorStyleEngine } from './features/color-style-editor/store';
import { VariableDefinitionEditor } from './components/organisms/VariableDefinitionEditor';
import { variableDefinitionEditorStore, type VariableDefinitionEngine } from './features/variable-definition-editor/store';
import { VariablesManager } from './components/organisms/VariablesManager';
import { variablesManagerStore, type VariablesManagerEngine } from './features/variables-manager/store';
import {variableBindingCreationStore,type BindingCreationEngine} from './features/variable-binding-creation/store';
import {VariableBindingCreation} from './components/organisms/VariableBindingCreation';
import { textStyleEditorStore, textStyleTypographyStore, type TextStyleEditorEngine } from './features/text-style-editor/store';
import { InspectorGuidesHost } from './features/inspector-guides/host';
import { VectorToolbelts } from './components/organisms/VectorToolbelts';
import { vectorToolbeltStore } from './features/vector-toolbelt/store';
import type { VectorToolbeltEngine, VectorToolbeltKind, VectorToolbeltOpenOptions, VectorToolbeltCancelOptions } from './features/vector-toolbelt/types';
import { createInspectorGuidesStore } from './features/inspector-guides/store';
import type { GuidesEngine } from './features/inspector-guides/types';
import { InspectorExportHost } from './features/inspector-export/host';
import { createInspectorExportStore } from './features/inspector-export/store';
import type { ExportEngine } from './features/inspector-export/types';
import { InspectorEffectsHost } from './features/inspector-effects/host';
import { createInspectorEffectsStore } from './features/inspector-effects/store';
import type { EffectsEngine } from './features/inspector-effects/types';
import { createEffectStylesStore } from './features/effect-styles/store';
import type { EffectStylesEngine } from './features/effect-styles/types';
import { InspectorPageHost, InspectorPageAgentsHost } from './features/inspector-page/host';
import { createInspectorPageStore } from './features/inspector-page/store';
import { InspectorPrototypeHost } from './features/inspector-prototype/host';
import { createInspectorPrototypeStore } from './features/inspector-prototype/store';
import type { PrototypeEngine } from './features/inspector-prototype/types';
import { CanvasPrototypeFlows } from './components/organisms/CanvasPrototypeFlows';
import { canvasPrototypeFlowsStore } from './features/canvas-prototype-flows/store';
import type { CanvasPrototypeFlowsEngine } from './features/canvas-prototype-flows/types';
import { MotionTimelineHost, MotionInspectorHost } from './features/motion-timeline/host';
import { motionTimelineReactController } from './features/motion-timeline/controller';
import type { MotionTimelineEngine, MotionTimelineSnapshot } from './features/motion-timeline/types';
import { DevModeInspectorHost, DevModeReadyHost } from './features/dev-mode/host';
import { devModeReactController } from './features/dev-mode/controller';
import { devModeStore } from './features/dev-mode/store';
import type { DevModeEngine, DevModeSnapshot, DevModeUi } from './features/dev-mode/types';
import { PrototypePlayerHost, PrototypeInlinePreviewHost } from './features/prototype-player/host';
import { prototypePlayerReactController, type PlayerControllerPorts } from './features/prototype-player/controller';
import type { PlayerSlot } from './features/prototype-player/store';
import type { PrototypePlayerEngine, InlinePreviewEngine, PlayerSnapshot, InlinePreviewSnapshot } from './features/prototype-player/types';
import { createInspectorFramePresetsStore } from './features/inspector-frame-presets/store';
import { createInspectorScaleStore } from './features/inspector-scale/store';
import { createInspectorFrameDimensionsStore } from './features/inspector-frame-dimensions/store';
import type { FrameDimensionsEngine } from './features/inspector-frame-dimensions/types';
import { InspectorFrameDimensionsMenu } from './components/organisms/InspectorFrameDimensionsMenu';
import { InspectorScale } from './components/organisms/InspectorScale';
import type { ScaleEngine } from './features/inspector-scale/types';
import { InspectorFramePresets } from './components/organisms/InspectorFramePresets';
import type { FramePresetEngine } from './features/inspector-frame-presets/types';
import type { PageEngine } from './features/inspector-page/types';
import { InspectorPositionSection } from './components/organisms/InspectorPositionSection';
import { InspectorTypographySection } from './components/organisms/InspectorTypographySection';
import { inspectorTypographyStore } from './features/inspector-typography/store';
import type { TypographyEngine } from './features/inspector-typography/types';
import { PaintEditorHost } from './features/paint-editor/host';
import { createPaintEditorStore } from './features/paint-editor/store';
import { createPaintEditorHostBridge, type PaintEditorOpenOptions } from './features/paint-editor/host-bridge';
import { createPaintEditorEngineRouter } from './features/paint-editor/engine-router';
import type { PaintEditorEngine, PaintEditorFinish, PaintEditorTarget, PaintEditorCommand } from './features/paint-editor/engine-types';
import { InspectorFillHost, type InspectorFillHostPorts } from './features/inspector-fill/host';
import { InspectorStrokeHost } from './features/inspector-stroke/host';
import { InspectorPencilHost } from './features/inspector-pencil/host';
import { createInspectorPencilStore } from './features/inspector-pencil/store';
import type { PencilEngine } from './features/inspector-pencil/types';
import { createInspectorStrokeStore } from './features/inspector-stroke/store';
import type { StrokeEngine } from './features/inspector-stroke/types';
import { createInspectorFillStore } from './features/inspector-fill/store';
import { SelectionColorsHost } from './features/selection-colors/host';
import { createSelectionColorsStore } from './features/selection-colors/store';
import type { SelectionColorsEngine, SelectionColorsUi } from './features/selection-colors/engine-types';
import { createInspectorFillPaintLink } from './features/inspector-fill/paint-link';
import type { InspectorFillEngine, InspectorFillUi } from './features/inspector-fill/engine-types';
import { inspectorPositionStore } from './features/inspector-position/store';
import type { PositionEngine } from './features/inspector-position/types';
import { InspectorLayoutSection } from './components/organisms/InspectorLayoutSection';
import { inspectorLayoutStore } from './features/inspector-layout/store';
import type { LayoutEngine, LayoutUi, LayoutUiChange } from './features/inspector-layout/types';
import { InspectorAppearanceSection } from './components/organisms/InspectorAppearanceSection';
import { inspectorAppearanceStore } from './features/inspector-appearance/store';
import type { AppearanceEngine, AppearanceUi } from './features/inspector-appearance/types';
import { EditorInspectorFrame, PrototypeCommentsShell } from './components/organisms/EditorInspectorFrame';
import { selectionHeaderStore, type SelectionHeaderEngine } from './features/selection-header/store';
import { SelectionHeaderHost, InspectorMaskHost } from './components/organisms/SelectionHeaderHost';
import { createComponentInspectorStore } from './features/component-inspector/store';
import type { ComponentInspectorEngine } from './features/component-inspector/types';
import { ComponentInspectorHost } from './features/component-inspector/host';
import { inspectorFrameStore } from './features/inspector-frame/store';
import type { InspectorFrameEngine, InspectorUiPatch } from './features/inspector-frame/types';
import { ImageDialogs } from './components/organisms/ImageDialogs';
import { imageDialogStore } from './features/image-dialog/store';
import type { ImageDialogEngine, ImageDialogKind, ImageDialogOpenOptions, ImageDialogCloseOptions } from './features/image-dialog/types';
import { AssetsPanel } from './components/organisms/AssetsPanel';
import { SharingDialog } from './components/organisms/SharingDialog';
import { QuickToolbar } from './components/organisms/QuickToolbar';
import { quickToolbarStore } from './features/quick-toolbar/store';
import type { QuickToolbarEngine, ToolbarContext, ToolbarMenuName } from './features/quick-toolbar/types';
import { sharingStore } from './features/sharing/store';
import type { SharingEngine, SharingOpenOptions } from './features/sharing/types';
import { EditorContextMenu } from './components/organisms/EditorContextMenu';
import { editorContextMenuStore } from './features/context-menu/store';
import type { EditorContextMenuEngine, EditorContextMenuRequest } from './features/context-menu/types';
import { AgentsWorkspaceSidebar } from './components/organisms/AgentsWorkspaceSidebar';
import { AgentSetupDialog } from './components/organisms/AgentSetupDialog';
import { AgentsWorkspaceMake } from './components/organisms/AgentsWorkspaceMake';
import { agentsWorkspaceStore } from './features/agents-workspace/store';
import type { AgentsWorkspaceEngine, MakeSource } from './features/agents-workspace/types';
import { assetsStore } from './features/assets/store';
import type { AssetsEngine, ComponentDisclosureChange } from './features/assets/types';
import { LayersPanel } from './components/organisms/LayersPanel';
import { layersStore } from './features/layers/store';
import type { LayerDisclosureChange, LayerDisclosureOptions, LayerFieldPatch, LayersEngine } from './features/layers/types';
import { EditorSettingsModal } from './components/organisms/EditorSettingsModal';
import { SidebarFindPanel } from './components/organisms/SidebarFindPanel';
import { SidebarRailActions, SidebarModeStrip } from './components/organisms/SidebarNavigation';
import { SidebarPages } from './components/organisms/SidebarPages';
import { SidebarPanelChrome } from './components/organisms/SidebarPanelChrome';
import { SidebarPageContextMenu } from './components/organisms/SidebarPageContextMenu';
import { SidebarSizeHandle } from './components/molecules/SidebarSizeHandle';
import { sidebarStore } from './features/sidebar/store';
import type { SidebarEngine, SidebarMode, SidebarRenameOptions, SidebarTab, SidebarUi, SidebarUiPatchOptions } from './features/sidebar/types';
import { sidebarFindStore } from './features/sidebar-find/store';
import type { SidebarFindCloseOptions, SidebarFindEngine } from './features/sidebar-find/types';
import { MissingFontsDialog } from './components/organisms/MissingFontsDialog';
import { MissingFontsSidebar } from './components/organisms/MissingFontsSidebar';
import { missingFontsStore } from './features/missing-fonts/store';
import type { MissingFontsEngine } from './features/missing-fonts/types';
import { BranchingModal } from './components/organisms/BranchingModal';
import { branchingStore } from './features/branching/store';
import type { BranchingCommand, BranchingEngine, BranchingOpenOptions } from './features/branching/types';
import { editorSettingsStore } from './features/editor-settings/store';
import type { EditorSettingsConfiguration } from './features/editor-settings/types';
import { FileHeader } from './components/organisms/FileHeader';
import { fileHeaderStore } from './features/file-header/store';
import type { FileHeaderEngine, FileRenameCloseOptions } from './features/file-header/types';
import { VersionHistoryPanel } from './components/organisms/VersionHistoryPanel';
import { VersionHistoryDialog } from './components/organisms/VersionHistoryDialog';
import { versionHistoryStore } from './features/version-history/store';
import type { VersionHistoryEngine } from './features/version-history/types';
import { KeyboardShortcutsDrawer } from './components/organisms/KeyboardShortcutsDrawer';
import { keyboardShortcutsStore } from './features/keyboard-shortcuts/store';
import type { KeyboardShortcutsEngine, ShortcutOpenOptions } from './features/keyboard-shortcuts/types';
import { ProjectMenu } from './components/organisms/ProjectMenu';
import { projectMenuStore } from './features/project-menu/store';
import type { ProjectMenuEngine } from './features/project-menu/types';
import { UrlImportDialog } from './components/organisms/UrlImportDialog';
import { urlImportStore } from './features/url-import/store';
import type { UrlImportEngine } from './features/url-import/types';
import { HelpWidget } from './components/organisms/HelpWidget';
import { ProfileMenu } from './components/organisms/ProfileMenu';
import { MainMenu } from './components/organisms/MainMenu';
import { MainMenuTrigger } from './components/molecules/MainMenuTrigger';
import { helpMenuStore } from './features/help-menu/store';
import { profileMenuStore } from './features/profile-menu/store';
import { mainMenuStore } from './features/main-menu/store';
import type { HelpMenuEngine } from './features/help-menu/types';
import type { ProfileMenuEngine } from './features/profile-menu/types';
import type { MainMenuEngine } from './features/main-menu/types';
import { CommentsPanel } from './components/organisms/CommentsPanel';
import { CommentsCanvas } from './components/organisms/CommentsCanvas';
import { commentsStore } from './features/comments/store';
import type { CommentsEngine, CommentComposerSeed, CommentCancelOptions } from './features/comments/types';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { ViewOptionsMenu } from './components/organisms/ViewOptionsMenu';
import { PrototypeLaunchMenu } from './components/organisms/PrototypeLaunchMenu';
import { viewOptionsStore } from './features/view-options/store';
import { prototypeLaunchStore } from './features/prototype-launch/store';
import type { ViewOptionsEngine } from './features/view-options/types';
import type { PrototypeLaunchEngine } from './features/prototype-launch/types';

// The player prunes the editor inspector. Do not create detached React roots
// or attach editor menu listeners in player windows.
const isPlayer = document.documentElement.dataset.figmigSurface === 'prototype';
// Sharing and comment confirmations are shared with the prototype player.
const sharingEnabled = !!document.getElementById('share-modal-root');
const imageDialogEnabled = !isPlayer && !!document.getElementById('editor-image-dialog-root');
const quickToolbarEnabled = !isPlayer && !!document.getElementById('editor-quick-toolbar-root');
const vectorToolbeltEnabled = !isPlayer && !!document.getElementById('editor-vector-toolbelt-root');
const contextMenuEnabled = !isPlayer && !!document.getElementById('editor-context-menu-root');
const agentsRootIds = ['agents-sidebar-content', 'agent-setup-modal-root', 'make-workspace-root'] as const;
const agentsEnabled = !isPlayer && agentsRootIds.every(id => !!document.getElementById(id));
// The Inspector creates the shared panel host synchronously below. Read lazily
// when the native adapter connects; the player retains both Comments hosts.
const commentsHostsAvailable = () => !!document.getElementById('viewer-comments-shell')
  && !!document.getElementById('editor-comments-canvas-root');
const inspectorTypographyAvailable = () => !isPlayer && !!document.getElementById('editor-inspector-typography-root');
const inspectorPositionAvailable = () => !isPlayer && !!document.getElementById('editor-inspector-position-root');
const inspectorLayoutAvailable = () => !isPlayer && !!document.getElementById('editor-inspector-layout-root');
const inspectorAppearanceAvailable = () => !isPlayer && !!document.getElementById('editor-inspector-appearance-root');
const inspectorFillAvailable = () => !isPlayer && !!document.getElementById('editor-inspector-fill-root');
const selectionColorsAvailable = () => !isPlayer && !!document.getElementById('editor-inspector-selection-colors-root');
const inspectorStrokeAvailable = () => !isPlayer && !!document.getElementById('editor-inspector-stroke-root');
const inspectorPencilAvailable = () => !isPlayer && !!document.getElementById('editor-inspector-pencil-root');
const paintEditorAvailable = () => !isPlayer && !!document.getElementById('editor-paint-editor-root');
const paintEditorStore = createPaintEditorStore({ initialUi: { tab: 'custom', model: 'hex' } });
const emptyPaintDefinitionCustomUi = Object.freeze({});
const paintEditorRouter = createPaintEditorEngineRouter();
const paintEditorBridge = createPaintEditorHostBridge(paintEditorStore);
const inspectorFillStore = createInspectorFillStore();
const selectionColorsStore = createSelectionColorsStore();
const inspectorStrokeStore = createInspectorStrokeStore({ report: error => console.warn('Stroke interaction failed', error) });
const inspectorStrokePaintStore = createInspectorFillStore({ collection: 'strokes' });
const inspectorPencilStore = createInspectorPencilStore();
const inspectorPageStore = createInspectorPageStore();
const componentInspectorStore = createComponentInspectorStore();
const inspectorPrototypeStore = createInspectorPrototypeStore();
const inspectorPrototypeAvailable = () => !isPlayer && !!document.getElementById('editor-inspector-prototype-root');
const motionTimelineAvailable = () => !isPlayer && !!document.getElementById('motion-timeline')
  && !!document.getElementById('editor-inspector-motion-root');
const devModeAvailable = () => !isPlayer && !!document.getElementById('editor-inspector-dev-mode-root')
  && !!document.getElementById('editor-dev-ready-root');
const prototypePlayerAvailable = (slot: PlayerSlot) => !!document.getElementById(
  slot === 'player' ? 'editor-prototype-player-root' : 'editor-prototype-inline-preview-root',
);
const prototypePlayerRoots = new Map<PlayerSlot, HTMLElement>();
function mountPrototypePlayerHost(slot: PlayerSlot): boolean {
  const container = document.getElementById(slot === 'player'
    ? 'editor-prototype-player-root' : 'editor-prototype-inline-preview-root');
  if (!container) return false;
  if (prototypePlayerRoots.get(slot) === container) return true;
  const root = createRoot(container);
  flushSync(() => root.render(slot === 'player'
    ? <PrototypePlayerHost container={container} />
    : <PrototypeInlinePreviewHost container={container} />));
  prototypePlayerRoots.set(slot, container);
  return true;
}
const canvasPrototypeFlowsAvailable = () => !isPlayer && !!document.getElementById('editor-prototype-flow-root')
  && !!document.getElementById('editor-prototype-flow-carrier') && !!document.getElementById('editor-prototype-flow-camera');
const inspectorFramePresetsStore = createInspectorFramePresetsStore();
const inspectorFramePresetsAvailable = () => !isPlayer && !!document.getElementById('editor-inspector-frame-presets-root');
const inspectorScaleStore = createInspectorScaleStore();
const inspectorScaleAvailable = () => !isPlayer && !!document.getElementById('editor-inspector-scale-root');
const inspectorFrameDimensionsStore = createInspectorFrameDimensionsStore();
const inspectorFrameDimensionsAvailable = () => !isPlayer && !!document.getElementById('editor-inspector-frame-dimensions-root');
inspectorFrameDimensionsStore.subscribe(state => {
  document.querySelectorAll('#inspector-body [data-design-menu-trigger="frame-presets"]').forEach(trigger =>
    trigger.setAttribute('aria-expanded', String(!!state.menu)));
});
const inspectorPageAvailable = () => !isPlayer && !!document.getElementById('editor-inspector-page-root');
const inspectorExportStore = createInspectorExportStore();
const inspectorExportAvailable = () => !isPlayer && !!document.getElementById('editor-inspector-export-root');
const inspectorGuidesStore = createInspectorGuidesStore();
const inspectorGuidesAvailable = () => !isPlayer && !!document.getElementById('editor-inspector-guides-root');
const inspectorEffectsStore = createInspectorEffectsStore();
const effectStylesStore = createEffectStylesStore();
let effectStylesAnchor: HTMLElement | null = null;
const inspectorEffectsAvailable = () => !isPlayer && !!document.getElementById('editor-inspector-effects-root');
effectStylesStore.subscribe(() => { if (inspectorEffectsAvailable()) inspectorEffectsStore.getState().publish(); });
paintEditorStore.subscribe(() => {
  if (inspectorGuidesAvailable() && inspectorGuidesStore.getState().token !== null) inspectorGuidesStore.getState().publish();
  if (inspectorPencilAvailable() && inspectorPencilStore.getState().token !== null) inspectorPencilStore.getState().publish();
  if (inspectorEffectsAvailable() && inspectorEffectsStore.getState().token !== null) inspectorEffectsStore.getState().publish();
});
let inspectorStrokeNativePorts: InspectorFillHostPorts | null = null;
let strokeConnectionRevision = 0;
const inspectorStrokeHostPorts: InspectorFillHostPorts = {
  openPaintEditor(token, anchor, operation) {
    return inspectorStrokeAvailable() && !!inspectorStrokeNativePorts && operation.isCurrent()
      && inspectorStrokeNativePorts.openPaintEditor(token, anchor, operation);
  },
  inspectorBounds: () => inspectorStrokeNativePorts?.inspectorBounds() || { right: 0 },
};
const inspectorFillPaintLink = createInspectorFillPaintLink({
  store: paintEditorStore, readEntrance: paintEditorRouter.readEntrance,
  available: () => inspectorFillAvailable() && paintEditorAvailable(),
  publish: () => {
    if (inspectorFillAvailable() && inspectorFillStore.getState().ready) inspectorFillStore.getState().publish();
    if (inspectorStrokeAvailable() && inspectorStrokePaintStore.getState().ready) inspectorStrokePaintStore.getState().publish();
  },
});
let inspectorFillNativePorts: InspectorFillHostPorts | null = null;
let paintRegistrationRevision = 0, fillConnectionRevision = 0;
const inspectorFillHostPorts: InspectorFillHostPorts = {
  openPaintEditor(token, anchor, operation) {
    const ports = inspectorFillNativePorts;
    return inspectorFillAvailable() && !!ports && operation.isCurrent() && ports.openPaintEditor(token, anchor, operation);
  },
  inspectorBounds: () => inspectorFillNativePorts?.inspectorBounds() || { right: 0 },
};
function finishPaintEditor(reason: PaintEditorFinish = 'cancel', collections?: readonly PaintEditorTarget['collection'][]) {
  const state = paintEditorStore.getState(), active = paintEditorRouter.collection(state.editorToken);
  return paintEditorAvailable() && (!collections || active && collections.includes(active))
    ? state.finish(reason) : null;
}
function registerPaintEditorEngine(collections: readonly PaintEditorTarget['collection'][], engine: PaintEditorEngine) {
  if (!paintEditorAvailable()) return false;
  const revision = ++paintRegistrationRevision;
  const state = paintEditorStore.getState(), active = paintEditorRouter.collection(state.editorToken);
  if (active && collections.includes(active) && paintEditorRouter.registration(active) !== engine) {
    finishPaintEditor('cancel', collections);
    if (revision !== paintRegistrationRevision || paintEditorStore.getState().editorToken !== state.editorToken) return false;
    paintEditorStore.getState().close();
    if (revision !== paintRegistrationRevision || paintEditorStore.getState().editorToken) return false;
  }
  paintEditorRouter.register(collections, engine);
  if (!paintEditorStore.getState().ready) paintEditorStore.getState().connect(paintEditorRouter.engine);
  return true;
}
const editorUi = Object.freeze({
  connectSelectionHeader(engine: SelectionHeaderEngine) { if (!isPlayer) selectionHeaderStore.getState().connect(engine); },
  publishSelectionHeader() { if (!isPlayer) selectionHeaderStore.getState().publish(); },
  cancelSelectionHeaderInteractions() { selectionHeaderStore.getState().cancel(); },
  disconnectSelectionHeader() { selectionHeaderStore.getState().disconnect(); },
  connectComponentInspector(engine: ComponentInspectorEngine) { if (!isPlayer) componentInspectorStore.getState().connect(engine); },
  publishComponentInspector() { if (!isPlayer) componentInspectorStore.getState().publish(); },
  cancelComponentInspectorInteractions() { componentInspectorStore.getState().cancelInteractions(); },
  disconnectComponentInspector() { componentInspectorStore.getState().disconnect(); },
  configurePrototypePlayer(ports: PlayerControllerPorts) { prototypePlayerReactController.configure(ports); },
  connectPrototypePlayer(engine: PrototypePlayerEngine | InlinePreviewEngine, slot: PlayerSlot = 'player') {
    if (mountPrototypePlayerHost(slot)) prototypePlayerReactController.install(engine, slot);
  },
  publishPrototypePlayer(snapshot?: PlayerSnapshot | InlinePreviewSnapshot | null, slot: PlayerSlot = 'player') {
    if (prototypePlayerAvailable(slot)) prototypePlayerReactController.publish(snapshot, slot);
  },
  handlePrototypePlayerKeyboard(event: KeyboardEvent, slot: PlayerSlot = 'player') {
    return prototypePlayerAvailable(slot) && prototypePlayerReactController.handleKeyboard(event, slot);
  },
  settlePrototypePlayerBeforeTransition(slot?: PlayerSlot) { return prototypePlayerReactController.beforeTransition(slot); },
  cancelPrototypePlayerInteractions(slot?: PlayerSlot) { prototypePlayerReactController.cancel(slot); },
  disconnectPrototypePlayer(slot?: PlayerSlot) { prototypePlayerReactController.disconnect(slot); },
  revealPrototypePlayerChrome(autoHide = false) {
    return prototypePlayerAvailable('player') && prototypePlayerReactController.reveal(autoHide);
  },
  setPrototypePlayerChromeVisible(visible: boolean, autoHide = false) {
    if (!prototypePlayerAvailable('player')) return false;
    return visible ? prototypePlayerReactController.reveal(autoHide) : prototypePlayerReactController.store.getState().reveal(false);
  },
  showPrototypePlayerFeedback(kind: 'scale' | 'hide-ui' | 'copy', value: string, duration = 2000) {
    return prototypePlayerAvailable('player') && prototypePlayerReactController.feedback(kind, value, duration);
  },
  connectDevMode(engine: DevModeEngine) { if (devModeAvailable()) devModeReactController.install(engine); },
  publishDevMode(snapshot?: DevModeSnapshot | null) { if (devModeAvailable()) devModeReactController.publish(snapshot); },
  readDevModeUi() { return devModeStore.getState().ui; },
  changeDevModeUi(patch: Partial<DevModeUi>) { return !isPlayer && devModeStore.getState().changeUi(patch); },
  cancelDevModeInteractions() { if (!isPlayer) devModeReactController.cancel(); },
  disconnectDevMode() { if (!isPlayer) devModeReactController.disconnect(); },
  connectMotionTimeline(engine: MotionTimelineEngine) { if (motionTimelineAvailable()) motionTimelineReactController.install(engine); },
  publishMotionTimeline(snapshot: MotionTimelineSnapshot | null) { if (motionTimelineAvailable()) motionTimelineReactController.publish(snapshot); },
  cancelMotionTimelineInteractions() { if (!isPlayer) motionTimelineReactController.cancelInteractions(); },
  settleMotionTimelineBeforePointer() { return isPlayer || motionTimelineReactController.beforeTransition(); },
  readMotionTimelineInteraction() { return isPlayer ? null : motionTimelineReactController.interaction(); },
  disconnectMotionTimeline() { if (!isPlayer) motionTimelineReactController.disconnect(); },
  connectPaintEditor(engine: PaintEditorEngine) { return registerPaintEditorEngine(['drawColor'], engine); },
  registerPaintEditorEngine,
  publishPaintEditor() { if (paintEditorAvailable()) paintEditorStore.getState().publish(); },
  readPaintEditorUi() { return paintEditorStore.getState().ui; },
  readPaintEditorEntrance() {
    const token = paintEditorStore.getState().editorToken;
    return token ? paintEditorRouter.readEntrance(token) : null;
  },
  readPaintDefinitionCustomUi(nativeToken: string) {
    const custom = paintEditorStore.getState().definitionCustom;
    return custom && paintEditorRouter.ownsDefinitionCustomToken(custom.editorToken, nativeToken)
      ? custom.ui : emptyPaintDefinitionCustomUi;
  },
  isPaintEditorReady(collection?: PaintEditorTarget['collection']) { return paintEditorAvailable() && paintEditorStore.getState().ready && (collection ? paintEditorRouter.registered(collection) : paintEditorRouter.hasRegistrations()); },
  isPaintEditorOpen(collection?: PaintEditorTarget['collection']) { const state = paintEditorStore.getState();return !!state.editorToken && !!state.snapshot && (!collection || paintEditorRouter.collection(state.editorToken) === collection); },
  openPaintEditor(target: PaintEditorTarget, anchor: HTMLElement, options?: PaintEditorOpenOptions) { return paintEditorAvailable() && paintEditorBridge.open(target, anchor, options); },
  finishPaintEditor,
  closePaintEditor() { paintEditorStore.getState().close(); },
  executePaintEditor(command: PaintEditorCommand, collection: PaintEditorTarget['collection'], entranceKey: string) {
    const token = paintEditorStore.getState().editorToken, entrance = token && paintEditorRouter.readEntrance(token);
    return !!entrance && entrance.collection === collection && entrance.key === entranceKey
      && paintEditorStore.getState().execute(command);
  },
  disconnectPaintEditor(collections: readonly PaintEditorTarget['collection'][] = ['drawColor']) {
    const revision = ++paintRegistrationRevision, token = paintEditorStore.getState().editorToken;
    const active = paintEditorRouter.collection(token);
    if (active && collections.includes(active)) {
      finishPaintEditor('cancel', collections);
      if (revision !== paintRegistrationRevision || paintEditorStore.getState().editorToken !== token) return;
      paintEditorStore.getState().close();
      if (revision !== paintRegistrationRevision || paintEditorStore.getState().editorToken) return;
    }
    paintEditorRouter.unregister(collections);
  },
  connectInspectorStroke(engine: StrokeEngine, paints: InspectorFillEngine, ports: InspectorFillHostPorts) {
    const revision = ++strokeConnectionRevision;
    if (!inspectorStrokeAvailable()) {
      inspectorStrokeStore.getState().disconnect();inspectorStrokePaintStore.getState().disconnect();
      if (revision === strokeConnectionRevision) inspectorStrokeNativePorts = null;return;
    }
    inspectorStrokeNativePorts = ports;
    inspectorStrokePaintStore.getState().connect(paints);inspectorStrokeStore.getState().connect(engine);
  },
  connectInspectorPrototype(engine: PrototypeEngine) {
    if (inspectorPrototypeAvailable()) inspectorPrototypeStore.getState().connect(engine);
    else inspectorPrototypeStore.getState().disconnect();
  },
  publishInspectorPrototype() { if (inspectorPrototypeAvailable()) inspectorPrototypeStore.getState().publish(); },
  cancelInspectorPrototypeInteractions() { inspectorPrototypeStore.getState().cancelInteractions(); },
  disconnectInspectorPrototype() { inspectorPrototypeStore.getState().disconnect(); },
  connectCanvasPrototypeFlows(engine: CanvasPrototypeFlowsEngine) {
    if (canvasPrototypeFlowsAvailable()) canvasPrototypeFlowsStore.getState().connect(engine);
    else canvasPrototypeFlowsStore.getState().disconnect();
  },
  publishCanvasPrototypeFlows() { if (canvasPrototypeFlowsAvailable()) canvasPrototypeFlowsStore.getState().publish(); },
  cancelCanvasPrototypeFlows() { canvasPrototypeFlowsStore.getState().cancel(); },
  settleCanvasPrototypeFlowsBeforePointer() { return canvasPrototypeFlowsStore.getState().beforeDrag(); },
  disconnectCanvasPrototypeFlows() { canvasPrototypeFlowsStore.getState().disconnect(); },
  connectInspectorPage(engine: PageEngine) {
    if (inspectorPageAvailable()) inspectorPageStore.getState().connect(engine);
    else inspectorPageStore.getState().disconnect();
  },
  publishInspectorPage() { if (inspectorPageAvailable()) inspectorPageStore.getState().publish(); },
  cancelInspectorPageInteractions() { inspectorPageStore.getState().cancelInteractions(); },
  disconnectInspectorPage() { inspectorPageStore.getState().disconnect(); },
  connectInspectorFramePresets(engine: FramePresetEngine) {
    if (inspectorFramePresetsAvailable()) inspectorFramePresetsStore.getState().connect(engine);
    else inspectorFramePresetsStore.getState().disconnect();
  },
  publishInspectorFramePresets() { if (inspectorFramePresetsAvailable()) inspectorFramePresetsStore.getState().publish(); },
  disconnectInspectorFramePresets() { inspectorFramePresetsStore.getState().disconnect(); },
  connectInspectorScale(engine: ScaleEngine) {
    if (inspectorScaleAvailable()) inspectorScaleStore.getState().connect(engine);
    else inspectorScaleStore.getState().disconnect();
  },
  publishInspectorScale() { if (inspectorScaleAvailable()) inspectorScaleStore.getState().publish(); },
  cancelInspectorScaleInteractions() { inspectorScaleStore.getState().cancelInteractions(); },
  clearInspectorScaleTooltip() { inspectorScaleStore.getState().clearTooltip(); },
  disconnectInspectorScale() { inspectorScaleStore.getState().disconnect(); },
  connectInspectorFrameDimensions(engine: FrameDimensionsEngine) {
    if (!inspectorFrameDimensionsAvailable()) return false;
    inspectorFrameDimensionsStore.getState().connect(engine); return true;
  },
  publishInspectorFrameDimensions() { if (inspectorFrameDimensionsAvailable()) inspectorFrameDimensionsStore.getState().publish(); },
  openInspectorFrameDimensions(anchor: HTMLElement) { return inspectorFrameDimensionsAvailable() && inspectorFrameDimensionsStore.getState().open(anchor); },
  closeInspectorFrameDimensions() { inspectorFrameDimensionsStore.getState().close(); },
  isInspectorFrameDimensionsOpen() { return !!inspectorFrameDimensionsStore.getState().menu; },
  disconnectInspectorFrameDimensions() { inspectorFrameDimensionsStore.getState().disconnect(); },
  connectInspectorExport(engine: ExportEngine) {
    if (inspectorExportAvailable()) inspectorExportStore.getState().connect(engine);
    else inspectorExportStore.getState().disconnect();
  },
  publishInspectorExport() { if (inspectorExportAvailable()) inspectorExportStore.getState().publish(); },
  cancelInspectorExportInteractions() { inspectorExportStore.getState().cancelInteractions(); },
  disconnectInspectorExport() { inspectorExportStore.getState().disconnect(); },
  connectInspectorGuides(engine: GuidesEngine) { if (inspectorGuidesAvailable()) inspectorGuidesStore.getState().connect(engine); },
  publishInspectorGuides() { if (inspectorGuidesAvailable()) inspectorGuidesStore.getState().publish(); },
  cancelInspectorGuidesInteractions() { inspectorGuidesStore.getState().cancelInteractions(); },
  disconnectInspectorGuides() { inspectorGuidesStore.getState().disconnect(); },
  connectInspectorEffects(engine: EffectsEngine) {
    if (inspectorEffectsAvailable()) inspectorEffectsStore.getState().connect(engine);
    else inspectorEffectsStore.getState().disconnect();
  },
  publishInspectorEffects() { if (inspectorEffectsAvailable()) inspectorEffectsStore.getState().publish(); },
  cancelInspectorEffectsInteractions() { inspectorEffectsStore.getState().cancelInteractions();effectStylesStore.getState().close(); },
  disconnectInspectorEffects() { inspectorEffectsStore.getState().disconnect();effectStylesStore.getState().disconnect();effectStylesAnchor = null; },
  connectEffectStyles(engine: EffectStylesEngine) { if (inspectorEffectsAvailable()) effectStylesStore.getState().connect(engine); },
  publishEffectStyles() { if (inspectorEffectsAvailable()) effectStylesStore.getState().publish(); },
  isEffectStylesOpen() { return effectStylesStore.getState().token !== null; },
  openEffectStyles(anchor: HTMLElement) {
    if (!inspectorEffectsAvailable() || !anchor.isConnected) return false;
    effectStylesAnchor = anchor;return effectStylesStore.getState().open();
  },
  connectInspectorPencil(engine: PencilEngine) {
    if (inspectorPencilAvailable()) inspectorPencilStore.getState().connect(engine);
    else inspectorPencilStore.getState().disconnect();
  },
  publishInspectorPencil() { if (inspectorPencilAvailable()) inspectorPencilStore.getState().publish(); },
  cancelInspectorPencilInteractions() { inspectorPencilStore.getState().cancelInteractions(); },
  disconnectInspectorPencil() { inspectorPencilStore.getState().disconnect(); },
  publishInspectorStroke() {
    if (!inspectorStrokeAvailable()) return;
    inspectorStrokePaintStore.getState().publish();inspectorStrokeStore.getState().publish();
  },
  cancelInspectorStrokeInteractions() {
    const state = inspectorStrokeStore.getState(), token = state.sectionToken;
    if (token && state.edit) state.finish(token, state.edit.id, 'cancel');
    if (token) state.changeUi(token, { settingsOpen: false, menu: null });
    const paint = inspectorStrokePaintStore.getState(), paintToken = paint.sectionToken;
    if (paintToken && paint.edit) paint.finish(paintToken, paint.edit.id, 'cancel');
    if (paintToken && inspectorStrokePaintStore.getState().current(paintToken)) paint.closeAutocomplete(paintToken);
  },
  disconnectInspectorStroke() {
    const revision = ++strokeConnectionRevision;
    inspectorStrokeStore.getState().disconnect();inspectorStrokePaintStore.getState().disconnect();
    if (revision === strokeConnectionRevision) inspectorStrokeNativePorts = null;
  },
  connectSelectionColors(engine: SelectionColorsEngine) {
    if (selectionColorsAvailable()) selectionColorsStore.getState().connect(engine);
    else selectionColorsStore.getState().disconnect();
  },
  publishSelectionColors() { if (selectionColorsAvailable()) selectionColorsStore.getState().publish(); },
  readSelectionColorsUi(): SelectionColorsUi { return Object.freeze({...selectionColorsStore.getState().ui}); },
  isSelectionColorsReady() { return selectionColorsAvailable() && selectionColorsStore.getState().ready; },
  cancelSelectionColorsInteractions() {
    const state = selectionColorsStore.getState();
    if (state.sectionToken && state.edit) state.finish(state.sectionToken, state.edit.id, 'cancel');
  },
  disconnectSelectionColors() { selectionColorsStore.getState().disconnect(); },
  connectInspectorFill(engine: InspectorFillEngine, ports: InspectorFillHostPorts) {
    const revision = ++fillConnectionRevision;
    if (!inspectorFillAvailable()) { inspectorFillStore.getState().disconnect();if (revision === fillConnectionRevision) inspectorFillNativePorts = null;return; }
    inspectorFillStore.getState().connect(engine);if (revision === fillConnectionRevision) inspectorFillNativePorts = ports;
  },
  publishInspectorFill() { if (inspectorFillAvailable()) inspectorFillStore.getState().publish(); },
  readInspectorFillUi(): InspectorFillUi {
    const state = inspectorFillStore.getState();
    return inspectorFillAvailable() && state.sectionToken && state.current(state.sectionToken)
      ? Object.freeze({ ...state.ui }) : Object.freeze({ open: null, autocomplete: null });
  },
  readInspectorFillPaintUi: inspectorFillPaintLink.read,
  isInspectorFillReady() { return inspectorFillAvailable() && inspectorFillStore.getState().ready; },
  cancelInspectorFillInteractions() {
    if (!inspectorFillAvailable()) return;
    const state = inspectorFillStore.getState(), token = state.sectionToken;
    if (token && state.edit) state.finish(token, state.edit.id, 'cancel');
    if (token && inspectorFillStore.getState().current(token)) {
      inspectorFillStore.getState().showReorder(token, null);inspectorFillStore.getState().closeAutocomplete(token);
    }
  },
  disconnectInspectorFill() { const revision = ++fillConnectionRevision;inspectorFillStore.getState().disconnect();if (revision === fillConnectionRevision) inspectorFillNativePorts = null; },
  connectInspectorAppearance(engine: AppearanceEngine) { if (inspectorAppearanceAvailable()) inspectorAppearanceStore.getState().connect(engine); else inspectorAppearanceStore.getState().disconnect(); },
  publishInspectorAppearance() { if (inspectorAppearanceAvailable()) inspectorAppearanceStore.getState().publish(); },
  readInspectorAppearanceUi(): AppearanceUi { return inspectorAppearanceAvailable() ? inspectorAppearanceStore.getState().readUi() : Object.freeze({individualCornersOpen:false,menu:null}); },
  changeInspectorAppearanceUi(change: {individualCornersOpen?: boolean}) { return inspectorAppearanceAvailable() && inspectorAppearanceStore.getState().changeUi(change); },
  cancelInspectorAppearanceInteractions() { if (inspectorAppearanceAvailable()) inspectorAppearanceStore.getState().cancelInteractions(); },
  disconnectInspectorAppearance() { inspectorAppearanceStore.getState().disconnect(); },
  connectInspectorTextStyleEditor(engine: TextStyleEditorEngine) { if (!isPlayer) textStyleEditorStore.getState().connect(engine); },
  connectColorStyleEditor(engine: ColorStyleEngine) { if (!isPlayer && document.getElementById('editor-color-style-editor-root')) colorStyleEditorStore.getState().connect(engine); },
  publishColorStyleEditor() { if (!isPlayer) colorStyleEditorStore.getState().publish(); },
  disconnectColorStyleEditor() { colorStyleEditorStore.getState().disconnect(); },
  connectVariableDefinitionEditor(engine: VariableDefinitionEngine) { if (!isPlayer && document.getElementById('editor-variable-definition-editor-root')) variableDefinitionEditorStore.getState().connect(engine); },
  connectVariablesManager(engine: VariablesManagerEngine, options?: {collectionKey?: string; expanded?: boolean}) { if (!isPlayer && document.getElementById('editor-variables-manager-root')) variablesManagerStore.getState().connect(engine, options); },
  connectVariableBindingCreation(engine:BindingCreationEngine) {if(!isPlayer&&document.getElementById('editor-variable-binding-creation-root'))variableBindingCreationStore.getState().connect(engine);},
  publishVariableBindingCreation() {if(!isPlayer)variableBindingCreationStore.getState().publish();},
  disconnectVariableBindingCreation(expected?:BindingCreationEngine) {variableBindingCreationStore.getState().disconnect(expected);},
  publishVariablesManager() { if (!isPlayer) variablesManagerStore.getState().publish(); },
  disconnectVariablesManager(expected?: VariablesManagerEngine) { variablesManagerStore.getState().disconnect(expected); },
  finishVariablesManagerRename() { return variablesManagerStore.getState().finishRename(); },
  closeVariablesManagerMenus() { variablesManagerStore.getState().closeMenus(); },
  escapeVariablesManager() {
    const state = variablesManagerStore.getState();
    if (state.resizing) state.endResize(true);
    else if (state.draggingModeId) state.endDrag();
    else if (state.rename) state.cancelRename();
    else if (state.menu || state.contextMenu) state.closeMenus();
    else state.close();
  },
  variablesManagerCollectionId() { return variablesManagerStore.getState().selectedCollectionId; },
  publishVariableDefinitionEditor() { if (!isPlayer) variableDefinitionEditorStore.getState().publish(); },
  disconnectVariableDefinitionEditor(expected?: VariableDefinitionEngine) { variableDefinitionEditorStore.getState().disconnect(expected); },
  finishVariableDefinitionEditor() { return variableDefinitionEditorStore.getState().finish(); },
  focusVariableDefinitionName(id: string, isCurrent: () => boolean) {
    window.requestAnimationFrame(() => {
      if (!isCurrent() || variableDefinitionEditorStore.getState().snapshot?.id !== id) return;
      const input = document.querySelector<HTMLInputElement>('[data-variable-definition-editor-owner="react"] [data-variable-definition-field="name"]');
      input?.focus({ preventScroll: true });input?.select();
    });
  },
  publishInspectorTextStyleEditor() { if (!isPlayer) textStyleEditorStore.getState().publish(); },
  disconnectInspectorTextStyleEditor() { textStyleEditorStore.getState().disconnect(); },
  openInspectorTextStyleVariable(property: 'fontFamily' | 'fontStyle') {
    if (isPlayer) return false;
    const root = document.querySelector<HTMLElement>('[data-inspector-text-style-editor-root]');
    const trigger = root?.querySelector<HTMLElement>(property === 'fontFamily' ? '[data-design-menu-trigger="typography-font-family"]' : '[aria-label="Font style"]');
    if (!trigger) return false;
    const rect = trigger.getBoundingClientRect();
    return textStyleTypographyStore.getState().openVariables(property, { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, inspectorLeft: rect.left });
  },
  connectInspectorTypography(engine: TypographyEngine) { if (inspectorTypographyAvailable()) inspectorTypographyStore.getState().connect(engine); else inspectorTypographyStore.getState().disconnect(); },
  publishInspectorTypography() { if (inspectorTypographyAvailable()) inspectorTypographyStore.getState().publish(); },
  openInspectorTypographyStyles(trigger: 'typography-apply-styles' | 'typography-style-pill', anchor: { left: number; right: number; top: number; bottom: number; inspectorLeft: number }) {
    return inspectorTypographyAvailable() && inspectorTypographyStore.getState().openStyles(trigger, anchor);
  },
  readInspectorTypographyUi() {
    const state = inspectorTypographyStore.getState();
    return Object.freeze({ available: inspectorTypographyAvailable() && state.scope?.available === true,
      hasSettings: !!state.snapshot?.settings, editProperty: state.edit?.property || '',
      font: state.fonts ? Object.freeze({ kind: state.fonts.kind, sequence: state.fonts.sequence, index: state.fonts.index,
        count: state.fonts.rows.length, current: state.fontsCurrent(state.fonts.sequence) }) : null,
      settings: state.settings ? Object.freeze({ tab: state.settings.tab, path: state.settings.path,
        sequence: state.settings.sequence, current: state.settingsCurrent(state.settings.sequence) }) : null,
      variables: state.variables ? Object.freeze({ property: state.variables.property, sequence: state.variables.sequence,
        current: state.variablesCurrent(state.variables.sequence) }) : null,
      styles: state.styles ? Object.freeze({ sequence: state.styles.sequence, index: state.styles.index,
        count: state.styles.catalog.rows.length, creating: !!state.styles.form, current: state.stylesCurrent(state.styles.sequence) }) : null });
  },
  cancelInspectorTypographyInteractions() { if (inspectorTypographyAvailable()) inspectorTypographyStore.getState().cancelInteractions(); },
  disconnectInspectorTypography() { inspectorTypographyStore.getState().disconnect(); },
  connectInspectorPosition(engine: PositionEngine) { if (inspectorPositionAvailable()) inspectorPositionStore.getState().connect(engine); else inspectorPositionStore.getState().disconnect(); },
  publishInspectorPosition() { if (inspectorPositionAvailable()) inspectorPositionStore.getState().publish(); },
  readInspectorPositionUi() { return inspectorPositionAvailable() ? inspectorPositionStore.getState().readUi() : Object.freeze({constraintsPreviewOpen:false,menu:null}); },
  cancelInspectorPositionInteractions() { if (inspectorPositionAvailable()) inspectorPositionStore.getState().cancelInteractions(); },
  disconnectInspectorPosition() { inspectorPositionStore.getState().disconnect(); },
  connectInspectorLayout(engine: LayoutEngine) { if (inspectorLayoutAvailable()) inspectorLayoutStore.getState().connect(engine); else inspectorLayoutStore.getState().disconnect(); },
  publishInspectorLayout() { if (inspectorLayoutAvailable()) inspectorLayoutStore.getState().publish(); },
  readInspectorLayoutUi(): LayoutUi { return inspectorLayoutAvailable() ? inspectorLayoutStore.getState().readUi() : Object.freeze({panel:'section',paddingIndependent:false,pendingConstraint:null,menu:null}); },
  changeInspectorLayoutUi(change: LayoutUiChange) { return inspectorLayoutAvailable() && inspectorLayoutStore.getState().changeUi(change); },
  cancelInspectorLayoutInteractions() { if (inspectorLayoutAvailable()) inspectorLayoutStore.getState().cancelInteractions(); },
  disconnectInspectorLayout() { inspectorLayoutStore.getState().disconnect(); },
  connectComments(engine: CommentsEngine) {
    if (commentsHostsAvailable()) commentsStore.getState().connect(engine);
    else commentsStore.getState().disconnect();
  },
  publishCommentsPanel(options?: {focusSearch?:boolean;focusPanel?:boolean}) { if (commentsHostsAvailable()) commentsStore.getState().publishPanel(options); },
  publishCommentsCanvas() { if (commentsHostsAvailable()) commentsStore.getState().publishCanvas(); },
  openCommentsComposer(seed: CommentComposerSeed) { if (commentsHostsAvailable()) commentsStore.getState().openComposer(seed); },
  readCommentsComposer() { return commentsHostsAvailable() && commentsStore.getState().isComposing() ? commentsStore.getState().composer : null; },
  isCommentsComposing() { return commentsHostsAvailable() && commentsStore.getState().isComposing(); },
  closeCommentsMenus() { if (commentsHostsAvailable()) commentsStore.getState().closeMenus(); },
  cancelCommentsComposer(options?: CommentCancelOptions) { return commentsHostsAvailable() ? commentsStore.getState().cancelComposer(options) : Promise.resolve(false); },
  handleCommentsEscape() { return commentsHostsAvailable() && commentsStore.getState().handleEscape(); },
  // The canonical route is headless in the player; only its frame is Editor-only.
  connectInspectorFrame(engine: InspectorFrameEngine) { inspectorFrameStore.getState().connect(engine); },
  readInspectorUi() { return inspectorFrameStore.getState().readUi(); },
  changeInspectorUi(patch: InspectorUiPatch, options?: { notify?: boolean }) { return inspectorFrameStore.getState().changeUi(patch, options); },
  publishInspectorFrame() { inspectorFrameStore.getState().publish(); },
  publishInspectorFrameLayout() { inspectorFrameStore.getState().publishLayout(); },
  cancelInspectorFrameInteractions() { inspectorFrameStore.getState().cancelInteractions(); },
  connectImageDialog(engine: ImageDialogEngine) {
    if (imageDialogEnabled) imageDialogStore.getState().connect(engine);
    else imageDialogStore.getState().disconnect();
  },
  publishImageDialog() { if (imageDialogEnabled) imageDialogStore.getState().publish(); },
  openImageDialog(kind: ImageDialogKind, options?: ImageDialogOpenOptions) { return imageDialogEnabled && imageDialogStore.getState().open(kind, options); },
  closeImageDialog(options?: ImageDialogCloseOptions) { if (imageDialogEnabled) imageDialogStore.getState().close(options); },
  readImageDialogSession() { return imageDialogEnabled ? imageDialogStore.getState().session() : null; },
  connectQuickToolbar(engine: QuickToolbarEngine) {
    if (quickToolbarEnabled) quickToolbarStore.getState().connect(engine);
    else quickToolbarStore.getState().disconnect();
  },
  publishQuickToolbar() { if (quickToolbarEnabled) quickToolbarStore.getState().publish(); },
  connectVectorToolbelt(engine: VectorToolbeltEngine) {
    if (vectorToolbeltEnabled) vectorToolbeltStore.getState().connect(engine);
    else vectorToolbeltStore.getState().disconnect();
  },
  publishVectorToolbelt() { if (vectorToolbeltEnabled) vectorToolbeltStore.getState().publish(); },
  openVectorToolbelt(kind: VectorToolbeltKind, options?: VectorToolbeltOpenOptions) { return vectorToolbeltEnabled && vectorToolbeltStore.getState().open(kind, options); },
  cancelVectorToolbelt(options?: VectorToolbeltCancelOptions) { return vectorToolbeltEnabled && vectorToolbeltStore.getState().cancel(options); },
  confirmVectorToolbelt() { return vectorToolbeltEnabled && vectorToolbeltStore.getState().confirm(); },
  readVectorToolbeltSession() { return vectorToolbeltEnabled ? vectorToolbeltStore.getState().session() : null; },
  openQuickToolbarMenu(name: ToolbarMenuName, options?: { toggle?: boolean; focus?: boolean }) { return quickToolbarEnabled && quickToolbarStore.getState().openMenu(name, options); },
  closeQuickToolbarMenus(options?: { restore?: boolean; only?: 'toolbar' | 'draw' | 'vectorMore' | 'imageMore' | 'crop' }) { if (quickToolbarEnabled) quickToolbarStore.getState().closeMenus(options); },
  readQuickToolbarMenus() { return quickToolbarStore.getState().readMenus(); },
  publishQuickToolbarCropZoom(value: { context: ToolbarContext; zoom: number; scale: number }) { return quickToolbarEnabled && quickToolbarStore.getState().publishCropZoom(value); },
  connectSharing(engine: SharingEngine) {
    sharingStore.getState().connect(sharingEnabled ? engine : { ...engine,
      context: () => ({ scopeKey: '', pageId: '', permissionKey: '', available: false, prototype: isPlayer,
        documentId: '', workspaceId: '', projectId: '', canInvite: false, canReview: false, canManagePublic: false }),
    });
  },
  openSharing(options?: SharingOpenOptions) { return sharingEnabled && sharingStore.getState().show(options); },
  openSharingEmbed() { if (sharingEnabled) sharingStore.getState().showEmbed(); },
  openSharingMove() { if (sharingEnabled) sharingStore.getState().showMove(); },
  closeSharing(options?: { focusTrigger?: boolean }) { if (sharingEnabled) sharingStore.getState().close(options?.focusTrigger === true); },
  publishSharing() { if (sharingEnabled) sharingStore.getState().publish(); },
  isSharingOpen() { return sharingEnabled && sharingStore.getState().isOpen(); },
  refreshSharingRequests() { if (sharingEnabled) return sharingStore.getState().refreshRequests(); },
  getSharingPendingRequestCount() { return sharingEnabled ? sharingStore.getState().pendingRequestCount() : 0; },
  connectEditorContextMenu(engine: EditorContextMenuEngine) {
    // This UI has no player domain state. Missing hosts must not read native
    // context or retain native command callbacks through an unavailable owner.
    editorContextMenuStore.getState().connect(contextMenuEnabled ? engine : {
      context: () => ({ scopeKey: '', pageId: '', ownerKey: '', available: false }),
      children: () => [], execute: () => false, closed: () => {}, focusCanvas: () => {},
    });
  },
  openEditorContextMenu(request: EditorContextMenuRequest) { return contextMenuEnabled && editorContextMenuStore.getState().open(request); },
  closeEditorContextMenu(options?: { restoreFocus?: boolean }) { if (contextMenuEnabled) editorContextMenuStore.getState().close(options?.restoreFocus === true); },
  publishEditorContextMenu() { if (contextMenuEnabled) editorContextMenuStore.getState().publish(); },
  isEditorContextMenuOpen() { return contextMenuEnabled && editorContextMenuStore.getState().isOpen(); },
  connectAgentsWorkspace(engine: AgentsWorkspaceEngine) {
    // Unlike Layers disclosure, player boot needs no Agents domain reads.
    // A missing editor host must not trigger context/snapshot/service work.
    agentsWorkspaceStore.getState().connect(agentsEnabled ? engine : { ...engine,
      context: () => ({ scopeKey: '', pageId: '', available: false, sidebarActive: false, editable: false }),
    });
  },
  publishAgentsWorkspace() { if (agentsEnabled) agentsWorkspaceStore.getState().publish(); },
  isAgentsWorkspaceActive() { return agentsEnabled && agentsWorkspaceStore.getState().isActive(); },
  startAgentsChat() { if (agentsEnabled) agentsWorkspaceStore.getState().newChat(); },
  getAgentsView() { return agentsEnabled ? agentsWorkspaceStore.getState().getView() : 'chats'; },
  getAgentsActiveThreadId() { return agentsEnabled ? agentsWorkspaceStore.getState().activeThreadId : ''; },
  getAgentsDraft() { return agentsEnabled ? agentsWorkspaceStore.getState().draft : ''; },
  clearAgentsError() { if (agentsEnabled) agentsWorkspaceStore.getState().clearError(); },
  openAgentSetup(trigger?: HTMLElement | null) { if (agentsEnabled) agentsWorkspaceStore.getState().openSetup(trigger); },
  closeAgentSetup() { if (agentsEnabled) agentsWorkspaceStore.getState().closeSetup(); },
  openMakeWorkspace(source: MakeSource) { return agentsEnabled && agentsWorkspaceStore.getState().openMake(source); },
  closeMakeWorkspace() { if (agentsEnabled) agentsWorkspaceStore.getState().closeMake(); },
  // Prototype boot still needs per-page disclosure for native document readers.
  // Keep that state connected but permanently suppress editor projection/UI.
  connectAssets(engine: AssetsEngine) {
    assetsStore.getState().connect(isPlayer ? { ...engine, context: () => ({ ...engine.context(), mode: 'none' as const }) } : engine);
  },
  publishAssets() { if (!isPlayer) assetsStore.getState().publish(); },
  publishAssetsSelection() { if (!isPlayer) assetsStore.getState().publishSelection(); },
  isAssetsActive() { return !isPlayer && assetsStore.getState().isActive(); },
  focusAssetsSearch() { return !isPlayer && assetsStore.getState().focusSearch(); },
  openAssetsSettings() { return !isPlayer && assetsStore.getState().openSettings(); },
  openAssetsDetails(id: string) { return !isPlayer && assetsStore.getState().openDetails(id); },
  closeAssetsDetails(options?: { restoreFocus?: boolean }) { if (!isPlayer) assetsStore.getState().closeDetails(options?.restoreFocus !== false); },
  hasExpandedComponent(id: string) { return assetsStore.getState().hasExpanded(id); },
  changeComponentDisclosure(change: ComponentDisclosureChange, publish = true) { assetsStore.getState().changeDisclosure(change, !isPlayer && publish); },
  cancelAssetsDrag() { if (!isPlayer) assetsStore.getState().cancelDrag(); },
  connectLayers(engine: LayersEngine) {
    layersStore.getState().connect(isPlayer ? { ...engine, context: () => ({ ...engine.context(), active: false }) } : engine);
  },
  publishLayersTree() { if (!isPlayer) layersStore.getState().publishTree(); },
  publishLayersSelection() { if (!isPlayer) layersStore.getState().publishSelection(); },
  publishLayersFields(patches: readonly LayerFieldPatch[], options?: { queryAffected?: boolean }) { if (!isPlayer) layersStore.getState().publishFields(patches, options); },
  isLayersActive() { return !isPlayer && layersStore.getState().isActive(); },
  hasExpandedLayer(pageId: string, id: string) { return layersStore.getState().hasExpanded(pageId, id); },
  changeLayerDisclosure(change: LayerDisclosureChange, options?: LayerDisclosureOptions) { layersStore.getState().changeDisclosure(change, options); },
  restoreLayerDisclosure(entries: readonly (readonly [string, readonly string[]])[]) { layersStore.getState().restoreDisclosure(entries); },
  serializeLayerDisclosure() { return layersStore.getState().serializeDisclosure(); },
  pruneLayerDisclosurePages(ids: readonly string[]) { layersStore.getState().prunePages(ids); },
  beginLayerRename(id: string) { return !isPlayer && layersStore.getState().beginRename(id); },
  cancelLayerRename() { if (!isPlayer) layersStore.getState().cancelRename(); },
  isLayerRenaming(): string | null { return !isPlayer && layersStore.getState().isActive() ? layersStore.getState().rename?.id ?? null : null; },
  isLayersDragging() { return !isPlayer && layersStore.getState().isActive() && !!layersStore.getState().drag; },
  cancelLayersDrag() { if (!isPlayer) layersStore.getState().cancelDrag(); },
  connectSidebar(engine: SidebarEngine) { if (!isPlayer) sidebarStore.getState().connect(engine); },
  publishSidebar() { if (!isPlayer) sidebarStore.getState().publish(); },
  // Player boot still reads the sidebar's default scalars through native state
  // accessors, even though its editor roots and engine connection are skipped.
  getSidebarUi(): Readonly<SidebarUi> { return sidebarStore.getState().ui; },
  patchSidebarUi(patch: Partial<SidebarUi>, options?: SidebarUiPatchOptions) { if (!isPlayer) sidebarStore.getState().patchUi(patch, options); },
  setSidebarRoute(mode: SidebarMode, tab?: SidebarTab) { if (!isPlayer) sidebarStore.getState().setRoute(mode, tab); },
  beginPageRename(pageId: string) { if (!isPlayer) sidebarStore.getState().beginRename(pageId); },
  cancelPageRename(options?: SidebarRenameOptions) { if (!isPlayer) sidebarStore.getState().cancelRename(options); },
  isPageRenaming(): string | null { return isPlayer ? null : sidebarStore.getState().rename?.pageId ?? null; },
  closeSidebarPageMenu(focusPage = false) { if (!isPlayer) sidebarStore.getState().closeMenu(focusPage); },
  cancelSidebarInteractions() { if (!isPlayer) sidebarStore.getState().cancelInteractions(); },
  connectSidebarFind(engine: SidebarFindEngine) { if (!isPlayer) sidebarFindStore.getState().connect(engine); },
  publishSidebarFind() { if (!isPlayer) sidebarFindStore.getState().publish(); },
  openSidebarFind(options?: { returnFocus?: HTMLElement | null; direction?: 'previous' | 'next' }) {
    const origin = options?.returnFocus ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    return !isPlayer && sidebarFindStore.getState().openPanel(origin, options?.direction);
  },
  closeSidebarFind(options?: SidebarFindCloseOptions) { return !isPlayer && sidebarFindStore.getState().close(options); },
  isSidebarFindOpen() { return !isPlayer && sidebarFindStore.getState().isOpen(); },
  isSidebarFindVisible() { return !isPlayer && sidebarFindStore.getState().isVisible(); },
  connectBranching(engine: BranchingEngine) { if (!isPlayer) branchingStore.getState().connect(engine); },
  publishBranching() { if (!isPlayer) branchingStore.getState().publish(); },
  openBranching(options: BranchingOpenOptions) { if (!isPlayer) branchingStore.getState().open(options); },
  closeBranching(options?: { focusTrigger?: boolean }) { if (!isPlayer) branchingStore.getState().close(options); },
  executeBranching(command: BranchingCommand) { return isPlayer ? Promise.resolve(false) : branchingStore.getState().run(command); },
  connectMissingFonts(engine: MissingFontsEngine) { if (!isPlayer) missingFontsStore.getState().connect(engine); },
  publishMissingFonts() { if (!isPlayer) missingFontsStore.getState().publish(); },
  openMissingFonts() { if (!isPlayer) missingFontsStore.getState().openModal(document.activeElement instanceof HTMLElement ? document.activeElement : null); },
  closeMissingFonts(options?: { restoreFocus?: boolean }) { if (!isPlayer) missingFontsStore.getState().close(options); },
  isMissingFontsOpen() { return !isPlayer && missingFontsStore.getState().isOpen(); },
  connectEditorSettings(configuration: EditorSettingsConfiguration) { if (!isPlayer) editorSettingsStore.getState().connect(configuration); },
  openEditorSettings(tab?: string) { if (!isPlayer) void editorSettingsStore.getState().openModal(tab); },
  closeEditorSettings() { if (!isPlayer) editorSettingsStore.getState().close(); },
  isEditorSettingsOpen() { return !isPlayer && editorSettingsStore.getState().open; },
  connectFileHeader(engine: FileHeaderEngine) { if (!isPlayer) fileHeaderStore.getState().connect(engine); },
  publishFileHeader() { if (!isPlayer) fileHeaderStore.getState().publish(); },
  beginFileRename() { if (!isPlayer) fileHeaderStore.getState().beginRename(); },
  cancelFileRename(options?: FileRenameCloseOptions) { if (!isPlayer) fileHeaderStore.getState().cancelRename(options); },
  isFileRenaming() { return !isPlayer && fileHeaderStore.getState().renaming; },
  connectVersionHistory(engine: VersionHistoryEngine) { if (!isPlayer) versionHistoryStore.getState().connect(engine); },
  publishVersionHistory() { if (!isPlayer) versionHistoryStore.getState().publish(); },
  openVersionHistoryDialog(mode: 'add' | 'edit' = 'add', entryId = '') { if (!isPlayer) versionHistoryStore.getState().openDialog(mode, entryId); },
  closeVersionHistoryDialog(options?: { focusAdd?: boolean }) { if (!isPlayer) versionHistoryStore.getState().closeDialog(options); },
  closeVersionHistoryMenus() { if (!isPlayer) versionHistoryStore.getState().closeMenus(); },
  connectKeyboardShortcuts(engine: KeyboardShortcutsEngine) { if (!isPlayer) keyboardShortcutsStore.getState().connect(engine); },
  openKeyboardShortcuts(options?: ShortcutOpenOptions) { if (!isPlayer) keyboardShortcutsStore.getState().openPanel(options); },
  closeKeyboardShortcuts(options?: { focusTrigger?: boolean }) { if (!isPlayer) keyboardShortcutsStore.getState().close(options); },
  feedbackKeyboardShortcutForLabel(tabId: string, label: string) { return !isPlayer && keyboardShortcutsStore.getState().feedbackForLabel(tabId, label); },
  connectProjectMenu(engine: ProjectMenuEngine) { if (!isPlayer) projectMenuStore.getState().connect(engine); },
  publishProjectMenu() { if (!isPlayer) projectMenuStore.getState().publish(); },
  closeProjectMenu(options?: { focusTrigger?: boolean }) { if (!isPlayer) projectMenuStore.getState().close(options); },
  connectUrlImport(engine: UrlImportEngine) { if (!isPlayer) urlImportStore.getState().connect(engine); },
  publishUrlImport() { if (!isPlayer) urlImportStore.getState().publish(); },
  openUrlImport() { if (!isPlayer) urlImportStore.getState().openModal(document.activeElement instanceof HTMLElement ? document.activeElement : null); },
  closeUrlImport(options?: { focusTrigger?: boolean }) { if (!isPlayer) urlImportStore.getState().close(options); },
  connectHelpMenu(engine: HelpMenuEngine) { if (!isPlayer) helpMenuStore.getState().connect(engine); },
  closeHelpMenu(options?: { focusTrigger?: boolean }) { if (!isPlayer) helpMenuStore.getState().close(options); },
  connectProfileMenu(engine: ProfileMenuEngine) { if (!isPlayer) profileMenuStore.getState().connect(engine); },
  publishProfileMenu() { if (!isPlayer) profileMenuStore.getState().publish(); },
  closeProfileMenu(options?: { focusTrigger?: boolean }) { if (!isPlayer) profileMenuStore.getState().close(options); },
  connectMainMenu(engine: MainMenuEngine) { if (!isPlayer) mainMenuStore.getState().connect(engine); },
  publishMainMenu() { if (!isPlayer) mainMenuStore.getState().publish(); },
  closeMainMenu(options?: { focusTrigger?: boolean }) { if (!isPlayer) mainMenuStore.getState().close(options); },
  connectViewOptions(engine: ViewOptionsEngine) { if (!isPlayer) viewOptionsStore.getState().connect(engine); },
  publishViewOptions() { if (!isPlayer) viewOptionsStore.getState().publish(); },
  closeViewOptions(options?: { focusTrigger?: boolean }) { if (!isPlayer) viewOptionsStore.getState().close(options); },
  connectPrototypeLaunch(engine: PrototypeLaunchEngine) { if (!isPlayer) prototypeLaunchStore.getState().connect(engine); },
  publishPrototypeLaunch() { if (!isPlayer) prototypeLaunchStore.getState().publish(); },
  closePrototypeLaunch(options?: { focusTrigger?: boolean }) { if (!isPlayer) prototypeLaunchStore.getState().close(options); },
});
declare global { interface Window { FigmigEditorUI: typeof editorUi } }
window.FigmigEditorUI = editorUi;
// Populate permanent islands before collecting or mounting their child roots.
const inspectorRoot = document.getElementById('editor-inspector-frame-root');
if (inspectorRoot) {
  if (!isPlayer) inspectorRoot.dataset.editorInspectorFrame = 'react';
  const root = createRoot(inspectorRoot);
  flushSync(() => root.render(isPlayer ? <PrototypeCommentsShell /> : <EditorInspectorFrame />));
}
if (motionTimelineAvailable()) {
  const timeline = document.getElementById('motion-timeline')!;
  const inspector = document.getElementById('editor-inspector-motion-root')!;
  const timelineRoot = createRoot(timeline), motionInspectorRoot = createRoot(inspector);
  flushSync(() => {
    timelineRoot.render(<MotionTimelineHost container={timeline} />);
    motionInspectorRoot.render(<MotionInspectorHost container={inspector} />);
  });
}
if (devModeAvailable()) {
  const inspector = document.getElementById('editor-inspector-dev-mode-root')!;
  const ready = document.getElementById('editor-dev-ready-root')!;
  const inspectorDevRoot = createRoot(inspector), readyDevRoot = createRoot(ready);
  flushSync(() => {
    inspectorDevRoot.render(<DevModeInspectorHost container={inspector} />);
    readyDevRoot.render(<DevModeReadyHost container={ready} />);
  });
}
// Mount only after the Editor/player Inspector has installed its shared slot.
if (commentsHostsAvailable()) {
  for (const [id, component] of [
    ['viewer-comments-shell', <CommentsPanel />],
    ['editor-comments-canvas-root', <CommentsCanvas />],
  ] as const) {
    const host = document.getElementById(id);
    if (host) { const root = createRoot(host); flushSync(() => root.render(component)); }
  }
}
const sharingRoot = document.getElementById('share-modal-root');
if (sharingRoot) { const root = createRoot(sharingRoot); flushSync(() => root.render(<SharingDialog />)); }
if (!isPlayer) {
  for (const [id, component] of [
    ['editor-paint-editor-root', <PaintEditorHost store={paintEditorStore} ports={paintEditorBridge.ports} />],
    ['editor-inspector-selection-header-root', <SelectionHeaderHost portal={document.getElementById('editor-inspector-selection-header-portal')} />],
    ['editor-inspector-mask-root', <InspectorMaskHost />],
    ['editor-inspector-components-root', <ComponentInspectorHost store={componentInspectorStore} />],
    ['editor-inspector-fill-root', <InspectorFillHost store={inspectorFillStore} ports={inspectorFillHostPorts} portal={document.getElementById('editor-inspector-fill-portal')} />],
    ['editor-inspector-selection-colors-root', <SelectionColorsHost store={selectionColorsStore} />],
    ['editor-inspector-stroke-root', <InspectorStrokeHost store={inspectorStrokeStore} paints={inspectorStrokePaintStore} ports={inspectorStrokeHostPorts} />],
    ['editor-inspector-pencil-root', <InspectorPencilHost store={inspectorPencilStore} />],
    ['editor-inspector-page-root', <InspectorPageHost store={inspectorPageStore} />],
    ['editor-inspector-prototype-root', <InspectorPrototypeHost store={inspectorPrototypeStore} />],
    ['editor-prototype-flow-root', <CanvasPrototypeFlows store={canvasPrototypeFlowsStore} />],
    ['editor-inspector-frame-presets-root', <InspectorFramePresets store={inspectorFramePresetsStore} />],
    ['editor-inspector-scale-root', <InspectorScale store={inspectorScaleStore} />],
    ['editor-inspector-frame-dimensions-root', <InspectorFrameDimensionsMenu store={inspectorFrameDimensionsStore} />],
    ['editor-inspector-export-root', <InspectorExportHost store={inspectorExportStore} />],
    ['editor-inspector-guides-root', <InspectorGuidesHost store={inspectorGuidesStore} />],
    ['editor-inspector-effects-root', <InspectorEffectsHost store={inspectorEffectsStore} styles={effectStylesStore} stylesAnchor={() => effectStylesAnchor} library={() => effectStylesStore.getState().library()} />],
    ['editor-inspector-page-agents-root', <InspectorPageAgentsHost store={inspectorPageStore} />],
    ['editor-inspector-position-root', <InspectorPositionSection />],
    ['editor-inspector-typography-root', <InspectorTypographySection />],
    ['editor-text-style-editor-root', <TextStyleEditor />],
    ['editor-color-style-editor-root', <ColorStyleEditor />],
    ['editor-variables-manager-root', <VariablesManager />],
    ['editor-variable-binding-creation-root', <VariableBindingCreation />],
    ['editor-variable-definition-editor-root', <VariableDefinitionEditor />],
    ['editor-inspector-layout-root', <InspectorLayoutSection />],
    ['editor-inspector-appearance-root', <InspectorAppearanceSection portalHost={document.getElementById('editor-inspector-appearance-portal')} />],
    ['editor-quick-toolbar-root', <QuickToolbar />],
    ['editor-vector-toolbelt-root', <VectorToolbelts />],
    ['editor-image-dialog-root', <ImageDialogs />],
    ['editor-context-menu-root', <EditorContextMenu />],
    ['editor-sidebar-rail-root', <SidebarRailActions />],
    ['editor-sidebar-mode-root', <SidebarModeStrip />],
    ['editor-sidebar-pages-root', <SidebarPages />],
    ['editor-sidebar-panel-chrome-root', <SidebarPanelChrome />],
    ['editor-sidebar-width-root', <SidebarSizeHandle kind="width" />],
    ['editor-sidebar-page-menu-root', <SidebarPageContextMenu />],
    ['editor-sidebar-find-root', <SidebarFindPanel />],
    ['editor-layers-root', <LayersPanel />],
    ['editor-assets-root', <AssetsPanel />],
    ['agents-sidebar-content', <AgentsWorkspaceSidebar />],
    ['agent-setup-modal-root', <AgentSetupDialog />],
    ['make-workspace-root', <AgentsWorkspaceMake />],
    ['editor-branching-root', <BranchingModal />],
    ['missing-fonts-modal-root', <MissingFontsDialog />],
    ['editor-fonts-sidebar-root', <MissingFontsSidebar />],
    ['editor-settings-modal-root', <EditorSettingsModal />],
    ['editor-file-header-root', <FileHeader />],
    ['editor-version-history-root', <VersionHistoryPanel />],
    ['editor-version-history-dialog-root', <VersionHistoryDialog />],
    ['editor-keyboard-shortcuts-root', <KeyboardShortcutsDrawer />],
    ['editor-project-menu-root', <ProjectMenu />],
    ['url-import-modal-root', <UrlImportDialog />],
    ['editor-help-menu-root', <HelpWidget />],
    ['editor-profile-menu-root', <ProfileMenu />],
    ['editor-main-menu-root', <MainMenu />],
    ['editor-main-menu-rail-root', <MainMenuTrigger anchor="left-rail" />],
  ] as const) {
    if (!agentsEnabled && agentsRootIds.some(rootId => rootId === id)) continue;
    const container = document.getElementById(id);
    if (container) { const root = createRoot(container); flushSync(() => root.render(component)); }
  }
  const views = document.getElementById('editor-view-options-root');
  const prototype = document.getElementById('editor-prototype-launch-root');
  if (views) { const root = createRoot(views); flushSync(() => root.render(<ViewOptionsMenu />)); }
  if (prototype) { const root = createRoot(prototype); flushSync(() => root.render(<PrototypeLaunchMenu />)); }
}
