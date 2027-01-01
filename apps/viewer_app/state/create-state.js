/**
 * State factory for the Figmig viewer application.
 * Creates the initial application state from manifest data.
 */

import * as CONST from '../core/constants.js';
import { PROTOTYPE_ACCESSIBILITY_DEFAULTS } from '../viewer-app/prototype-accessibility-settings.js';

/**
 * Create initial application state
 * @param {Object} data - Manifest data
 * @param {Array} nodes - Node array
 * @param {Function} userVisiblePagesGetter - Function to get user-visible pages
 * @returns {Object} Initial state object
 */
export function createInitialState(data, nodes, userVisiblePagesGetter) {
  const userVisiblePages = userVisiblePagesGetter();

  return {
    // Core selection and navigation
    pageId: userVisiblePages[0]?.id || data.pages?.[0]?.id || null,
    selectedId: (() => {
      const firstPage = userVisiblePages[0] || data.pages?.[0] || null;
      return firstPage?.id || firstPage?.topLevelIds?.[0] || nodes[0]?.id || null;
    })(),
    selectedLayerTreeId: null,

    // Multi-selection for the layers panel (Figma parity). Ordered
    // list of layer-tree ids; always includes `selectedLayerTreeId`
    // as the primary/anchor. Empty or single => behaves like the old
    // single-select. `layerSelectionAnchorId` is the pivot for
    // Shift+click contiguous range selection.
    selectedLayerTreeIds: [],
    layerSelectionAnchorId: null,
    layerKeyboardNavigationActive: false,
    selectionHitCycle: null,

    // Tree expansion
    drawModeExpanded: new Set(),

    // Sidebar and inspector layout
    sidebarWidth: CONST.SIDEBAR_DEFAULT_WIDTH,
    inspectorWidth: CONST.INSPECTOR_DEFAULT_WIDTH,
    sidebarPagesHeight: CONST.SIDEBAR_PAGES_DEFAULT_HEIGHT,

    // Preview and hover
    showPreview: false,
    hoveredId: null,
    overlayMode: 'focus',

    // Persistent Agents domain records/preferences; transient UI lives in Zustand.
    agentsThreads: [],
    agentsHydrated: false,
    agentsMode: 'standard',
    agentsModel: 'gpt-5.6-sol',
    agentsEffort: 'medium',
    agentsMethod: 'adaptive',
    // Inspector tab state

    // Inspector sections
    designSectionsOpen: {
      header: true,
      position: true,
      autoLayout: true,
      layoutGrids: true,
      fill: true,
      blend: true,
      constraints: true,
      text: true,
      advanced: true,
    },

    // Inspector interaction
    numericScrub: null,
    suppressInlineFieldClick: false,
    componentVariantMultiEdit: false,
    componentVariantMultiEditSetId: '',
    componentVariantMultiEditSourceId: '',
    componentPropertyNameEdit: null,
    componentVariantValueEdit: null,
    componentNestedPropertyCollapsed: {},
    componentNestedPropertyHover: null,

    // Color picker state
    colorPickerDrag: null,
    colorPickerColorModel: 'hex',
    colorPickerModelMenuOpen: false,
    colorPickerBlendMenuOpen: false,
    colorPickerContrastOpen: false,
    colorPickerContrastDetailsOpen: false,
    colorPickerContrastSettingsOpen: false,
    colorPickerContrastCategory: 'auto',
    colorPickerContrastLevel: 'AA',
    colorPickerTab: 'custom',
    colorPickerActiveGradientStop: 0,
    colorPickerSwatchMenuOpen: false,
    colorPickerSwatchSet: 'page',
    colorPickerLibraryMenuOpen: false,
    colorPickerLibraryFilter: 'all',
    colorPickerLibraryScrollToSelection: false,
    colorPickerLibrariesGrid: false,
    colorPickerLibrarySearch: '',
    providerFillStyleViewerId: '',
    effectStyleEditorDraft: null,
    effectStyleCreateDraft: null,
    styleVariableCreateDialog: null,

    colorPickerGradientTypeMenuOpen: false,
    colorPickerGradientStopColorOpen: null,
    colorPickerGradientStopDrag: null,
    colorPickerGradientFieldScrub: null,
    colorPickerMediaAdjustScrub: null,
    colorPickerShaderPanelOpen: false,
    activeEffectShaderEditor: null,
    activeEffectSettingsOrigin: null,
    colorPickerShaderSearch: '',
    colorPickerShaderUpgradeOpen: false,
    colorPickerSuppressGradientStopClick: false,
    colorPickerSuppressOutsideCloseUntil: 0,
    gradientHandleDrag: null,
    imageToolbarMode: '',
    imageToolbarModePaint: null,
    imageToolbarCropDrag: null,
    imageToolbarSelectAreaRect: null,
    imageToolbarSelectAreaPath: null,
    imageToolbarSelectAreaDrag: null,

    // Paint and inspector mutation preview
    paintMutationPreview: null,
    paintMutationPreviewReadyCacheKey: '',
    inspectorMutationPreview: null,
    inspectorMutationPreviewMarkup: '',
    inspectorMutationPreviewEraserMarkup: '',
    inspectorMutationPreviewCanvasMarkup: '',
    inspectorMutationPreviewSelector: '',
    inspectorMutationPreviewElements: [],
    inspectorMutationPreviewReleaseFrames: 0,
    inspectorMutationPreviewReleaseTimer: 0,
    inspectorMutationPreviewReconcileTimer: 0,
    inspectorMutationPreviewReconcilePending: false,

    // Popover state
    colorPickerPopoverDrag: null,
    colorPickerPopoverPositions: {},
    strokeSettingsPopoverDrag: null,
    strokeSettingsPopoverPosition: null,
    variablePickerPopoverDrag: null,
    variablePickerPopoverPositions: {},

    // Inspector controls
    layerDrag: null,
    activeColorEditor: null,
    activeDesignMenu: null,
    designComponentConfigurationTarget: 'selected-variant',
    componentPropertyCreateDraft: null,
    designConvertSlotPreferredOpen: false,

    // Font and variable search
    designFontFamilySearch: '',
    designFontFamilySearchDirty: false,
    designFontFamilySearchSeed: '',
    designFontSet: 'ALL',
    designTextStyleSearch: '',
    designEffectStyleSearch: '',
    designVariableSearch: '',

    // Variables manager
    variablesManagerOpen: false,

    // Type settings
    designTypeSettingsTab: 'basics',
    designTypeSettingsPath: 'root',

    // Frame presets

    // Renaming state
    renamingStyleId: null,

    // Context menu
    contextMenu: null,

    // Pending actions
    pendingCenterNodeId: null,
    pendingScrollNodeId: null,

    // Visible tree
    visibleTreeIds: [],

    // Viewport/camera state
    viewport: {
      pageId: null,
      fitTargetKey: null,
      scale: 1,
      fitScale: 1,
      panX: 0,
      panY: 0,
    },

    // Interaction state
    dragging: null,
    moveMarquee: null,
    canvasScrollbarDrag: null,
    spacePanActive: false,

    // Tool state
    activeTool: 'move',
    activeMoveTool: 'move',
    scaleToolSession: null,
    activeFrameTool: 'frame',
    activeShape: 'rectangle',
    pendingImagePlacements: [],
    activePenTool: 'pen',
    activeTypeTool: 'text',
    activeToolbarMode: 'design',
    motionDurationMs: 2000,
    motionCurrentTimeMs: 0,
    motionZoomPercent: 100,
    motionLoop: false,
    motionAutoKeyframe: false,
    motionPlaying: false,
    motionKeyframes: {},
    motionValuesByNode: {},
    copiedSelectionPayload: null,
    copiedProperties: null,
    copiedAnimation: null,
    motionScenePreview: null,
    motionPreviewNode: null,
    activeDrawTool: '',
    drawColor: '#FFFFFF',
    drawOpacity: 1,
    drawPaint: null,
    drawToolPaints: {
      pen: null,
      brush: null,
      pencil: null,
    },
    drawPenSize: 1,
    drawBrushSize: 4,
    drawPencilSize: 2,
    drawBrushPreset: 'heist',
    drawPencilPreset: 'smooth',
    designPencilStrokeCap: 'ROUND',
    designPencilStrokeType: 'BASIC',
    designPencilStrokeStyleMode: 'SOLID',
    designPencilStrokeWidthProfile: 'UNIFORM',
    designPencilStrokeWidthProfileFlipped: false,
    designPencilStrokeJoin: 'ROUND',
    designPencilStrokeDashCap: 'NONE',
    designPencilDashPattern: [],
    designPencilDynamicFrequency: 75,
    designPencilDynamicWiggle: 30,
    designPencilDynamicSmoothen: 50,
    designPencilDynamicStartCap: 'NONE',
    designPencilDynamicEndCap: 'NONE',
    designPencilBrush: 'Heist',
    designPencilBrushDirection: 'FORWARD',
    designPencilBrushGap: 25,
    designPencilBrushWiggle: 0,
    designPencilBrushSizeJitter: 0,
    designPencilBrushAngularJitter: 95,
    designPencilBrushRotation: 45,
    designPencilStrokePaints: null,
    drawCursorPoint: null,
    drawCursorClientPoint: null,

    // Local objects (annotations, shapes, etc.)
    localObjects: [],
    activeLocalObjectId: null,
    localTextEditor: null,
    lastUsedTextToolTypography: null,
    draftObject: null,

    // Local interaction
    localDrag: null,
    localResize: null,
    localRadiusDrag: null,

    // Document interaction
    nodeDrag: null,
    documentNodePreview: null,
    structuralErasers: [],
    structuralEraserTimer: 0,
    nodeResize: null,
    nodeRotate: null,
    connectorEndpointDrag: null,

    // Vector editing
    vectorEditNodeId: null,
    localVectorEditObjectId: null,
    localVectorEditCompanionObjectIds: [],
    activeVectorEditTool: 'move',
    vectorPaintSelectedRegionKey: '',
    vectorLasso: null,
    vectorBendDrag: null,
    vectorBendSelectedSegmentIndex: -1,
    vectorCutMarkers: [],
    vectorShapeBuilderSelectedRegionKey: '',
    vectorShapeBuilderHoverRegionKey: '',
    vectorWidthDrag: null,
    vectorWidthHover: null,
    vectorWidthSelectedControl: null,
    strokeWidthProfileEditTargetId: '',
    selectedVectorPointIndices: [],
    vectorPointMirrorMode: 'NONE',
    documentVectorPointDrag: null,
    localPointDrag: null,
    localControlPointDrag: null,
    penHandleDrag: null,

    // Auto pan
    interactionEdgeAutoPan: null,

    // Comments
    comments: [],
    activeCommentId: null,
    commentRegionDraft: null,

    // Tool hints
    toolHintMessage: '',
    suppressSceneClick: false,

    // Persistence
    persistenceKey: '',
    localSceneStatus: 'empty',
    restoredSceneItemCount: 0,
    persistedDocumentChangeCount: 0,

    // UI chrome
    uiMinimized: false,
    viewportGesture: null,

    // Profile menu

    // Prototype controls
    prototypeDeviceValue: 'No device',
    prototypeInteractionEditor: null,
    prototypeMatchingInteractionSelection: null,
    prototypeConnectionDrag: null,
    prototypeConnectionSelection: null,
    prototypeViewMode: 'present',
    prototypePlaybackActive: false,
    prototypePlaybackFrameId: null,
    prototypePlaybackStartFrameId: null,
    prototypePlaybackHistory: [],
    prototypePlaybackSwaps: new Map(),
    prototypePlaybackOverlays: [],
    prototypePlaybackVariableValues: new Map(),
    prototypePlaybackVariableModes: new Map(),
    prototypePlaybackScaleMode: 'fill',
    prototypePlaybackContentScaling: 'fixed',
    prototypePlaybackOptionsOpen: false,
    prototypePlaybackAdvancedOptionsOpen: false,
    prototypePlaybackAccessibilityOpen: false,
    prototypePlaybackAccessibilityHydrated: false,
    prototypePlaybackAccessibilitySettings: {
      ...PROTOTYPE_ACCESSIBILITY_DEFAULTS,
    },
    prototypePlaybackTitleMenuOpen: false,
    prototypePlaybackMultiplayerOpen: false,
    prototypePlaybackSpotlightActive: false,
    prototypePlaybackFlowSidebarOpen: false,
    prototypePlaybackUiHidden: false,
    prototypePlaybackFigmaShortcuts: true,
    prototypePlaybackHintsOnClick: true,
    prototypePlaybackAvailableOffline: false,
    prototypePlaybackOfflineStatusOpen: false,
    prototypePlaybackOfflinePreparing: false,
    prototypePlaybackOfflineError: '',
    prototypePlaybackCommentsOpen: false,
    prototypePlaybackCommentPromptSeen: false,
    prototypePlaybackSavedState: null,
    prototypePlaybackHoveredNode: null,
    prototypePlaybackMouseBoundaryNode: null,
    prototypePlaybackLegacyMouseMoveSwapInstanceIds: new Set(),
    prototypePlaybackPointerStart: null,
    prototypePlaybackSuppressClick: false,

    // Native edit-access requester status; reviewer UI belongs to Sharing.
    editAccessRequest: null,
    editAccessRequestStatus: 'idle',
    editAccessRequestLoading: false,
    editAccessRequestSubmitting: false,


    // Sidebar menus

    // Help widget


    // Project state
    sidebarProjectStarred: false,
    sidebarFileColorProfile: 'srgb',

    // Zoom menu

    // View options
    showComments: true,
    showAnnotations: true,
    showPropertyLabels: false,
    showPixelGrid: true,
    pixelPreviewMode: 'disabled',
    snapToGeometry: true,
    snapToObjects: true,
    snapToPixelGrid: true,
    highlightLayersOnHover: true,
    showDimensionsOnObjects: true,
    flipObjectsWhileResizing: true,
    snapGuides: [],
    dragDropTargetId: null,
    showLayoutGuides: false,
    showMultiplayerCursors: true,
    showOutlines: false,
    outlinesIncludeHiddenLayers: true,
    outlinesIncludeObjectBounds: false,

    // Rulers and guides
    showRulers: false,
    rulerGuides: [],
    rulerGuideDrag: null,
    hoveredRulerGuideId: null,

    // Auto layout hover
    autoLayoutHover: null,
    autoLayoutGapDrag: null,
    autoLayoutPaddingDrag: null,

    // Missing fonts

    // Parity tracing
    parityTraceRenderReason: '',

    // Page switch
    pageSwitchSettling: false,
    pageSwitchSettlingPageId: '',
  };
}

/**
 * Create initial local history state
 * @returns {Object} Initial history object
 */
export function createLocalHistory() {
  return {
    undo: [],
    redo: [],
    applying: false,
    suppressRecordDepth: 0,
  };
}
