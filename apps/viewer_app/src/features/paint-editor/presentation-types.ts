export type PaintEditorCollection = 'fills' | 'strokes' | 'selectionColors' | 'pageBackground' | 'drawColor' | 'designPencilStrokes' | 'effects' | 'layoutGrids' | 'styleVariableDraft' | 'gradientStopColor';
export type PaintEditorTab = 'custom' | 'libraries';
export type PaintEditorColorModel = 'hex' | 'rgb' | 'css' | 'hsl' | 'hsb';
/** Read-only projection input. A canonical store may derive the open flags from
 * its single menu descriptor; they are not additional native mutable owners. */
export interface PaintEditorUi {
  readonly tab?: PaintEditorTab;
  readonly model?: PaintEditorColorModel;
  readonly blendMenuOpen?: boolean;
  readonly modelMenuOpen?: boolean;
  readonly contrastOpen?: boolean;
  readonly contrastDetailsOpen?: boolean;
  readonly contrastSettingsOpen?: boolean;
  readonly contrastCategory?: 'auto' | 'large-text' | 'normal-text' | 'graphics';
  readonly contrastLevel?: 'AA' | 'AAA';
  readonly activeGradientStop?: number;
  readonly gradientTypeMenuOpen?: boolean;
  readonly gradientStopColorOpen?: number | null;
  readonly mediaScaleMenuOpen?: boolean;
  readonly patternSourcePicking?: boolean;
  readonly librarySearch?: string;
  readonly libraryFilter?: string;
  readonly libraryMenuOpen?: boolean;
  readonly librariesGrid?: boolean;
  readonly swatchSet?: string;
  readonly swatchMenuOpen?: boolean;
  readonly shaderOpen?: boolean;
  readonly shaderSearch?: string;
  readonly shaderUpgradeOpen?: boolean;
  readonly providerStyleViewerId?: string;
  readonly styleEditorId?: string;
  readonly styleEditorDirty?: boolean;
  readonly definitionDraftOpen?: boolean;
  readonly definitionKind?: 'style' | 'variable';
  readonly definitionAliasPickerOpen?: boolean;
}
export interface PaintEditorOption {
  readonly value: string; readonly label: string; readonly selected: boolean; readonly enabled: boolean;
}
export interface PaintEditorField {
  readonly key: string; readonly value: string; readonly label: string; readonly enabled: boolean; readonly role: 'text' | 'spinbutton';
}
export interface PaintEditorVariableRow {
  readonly kind: 'variable'; readonly id: string; readonly group: string; readonly leaf: string;
  readonly color: string; readonly selected: boolean; readonly enabled: boolean;
}
export interface PaintEditorStyleRow {
  readonly kind: 'style'; readonly id: string; readonly group: string; readonly leaf: string; readonly color: string;
  readonly thumbnailUrl: string; readonly outlined: boolean; readonly description: string; readonly identityMeta: string;
  readonly accessibleName: string; readonly provider: boolean; readonly applicationStatus: string; readonly enabled: boolean;
  readonly selected: boolean; readonly navigation: 'view' | 'edit'; readonly viewing: boolean;
}
export interface PaintEditorProviderViewer {
  readonly id: string; readonly name: string; readonly description: string; readonly height: number;
  readonly missingImageResource: boolean; readonly preview: string;
  readonly rows: readonly Readonly<{ type: string; visible: boolean; opacityLabel: string; unresolvedVariable: boolean; hex: string; inert: true }>[];
}
export interface PaintEditorSnapshot {
  readonly target: Readonly<{ collection: PaintEditorCollection; sourceIndex: number; gradientStopIndex: number | null; createMissing: boolean }>;
  readonly editable: boolean; readonly interactive: boolean;
  readonly variant: Readonly<{ name: string; className: string; nestedGradientStop: boolean }>;
  readonly metrics: Readonly<{ width: number; height: number; bottomGap: number; gradientPanelHeight: number; gradientStopsListHeight: number }>;
  readonly tabs: readonly PaintEditorOption[]; readonly tab: PaintEditorTab; readonly body: PaintEditorTab;
  readonly create: Readonly<{ visible: boolean; enabled: boolean; collection: 'fills' | 'strokes' | 'selectionColors' | 'layoutGrids' }>;
  readonly paintType: Readonly<{ value: string; visible: boolean; options: readonly (PaintEditorOption & { readonly icon: string })[] }>;
  readonly blend: Readonly<{ visible: boolean; open: boolean; value: string; groups: readonly (readonly PaintEditorOption[])[] }>;
  readonly color: Readonly<{
    visible: boolean; value: string; opacity: number; hex: string; thumbColor: string;
    spectrum: Readonly<{ x: number; y: number; hueColor: string; thumbColor: string; enabled: boolean }>;
    hue: Readonly<{ value: number; min: number; max: number; fraction: number; enabled: boolean }>;
    alpha: Readonly<{ value: number; min: number; max: number; fraction: number; rgb: string; enabled: boolean }>;
    model: Readonly<{ value: PaintEditorColorModel; label: string; enabled: boolean; open: boolean; options: readonly PaintEditorOption[]; fields: readonly PaintEditorField[] }>;
    eyedropper: boolean;
  }>;
  readonly contrast: Readonly<{
    visible: boolean; open: boolean; detailsOpen: boolean; settingsOpen: boolean;
    foreground: string; background: string; foregroundHex: string; backgroundHex: string;
    ratio: number; ratioLabel: string; threshold: number; pass: boolean; category: string; level: string;
    autocorrect: boolean; categories: readonly PaintEditorOption[]; levels: readonly PaintEditorOption[];
  }>;
  readonly gradient: Readonly<{
    type: string; typeMenuOpen: boolean; types: readonly PaintEditorOption[]; activeStop: number;
    preview: string; add: boolean; reverse: boolean; rotate: boolean;
    stops: readonly Readonly<{ index: number; selected: boolean; nestedOpen: boolean; position: number; positionLabel: string; color: string; hex: string; opacity: number; opacityLabel: string; editable: boolean; remove: boolean }>[];
  }> | null;
  readonly media: Readonly<{
    kind: 'IMAGE' | 'VIDEO'; assetUrl: string; videoUrl: string; mediaName: string; previewLabel: string;
    scaleMode: string; scaleLabel: string; scaleMenuOpen: boolean; scaleOptions: readonly PaintEditorOption[];
    tileScale: Readonly<{ visible: boolean; value: number; enabled: boolean }>;
    filterStyle: string; rotation: number; rotate: boolean; uploadLabel: string; upload: boolean; makeImage: boolean; makeImageAction: 'unavailable-hint';
    adjustments: readonly Readonly<{ key: string; label: string; value: number; min: number; max: number; step: number; enabled: boolean }>[];
  }> | null;
  readonly pattern: Readonly<{
    assetUrl: string; color: string; sourcePicking: boolean; sourceEnabled: boolean; rendererSupported: false;
    tileTypes: readonly PaintEditorOption[]; fields: readonly PaintEditorField[]; anchors: readonly PaintEditorOption[];
  }> | null;
  readonly shader: Readonly<{
    open: boolean; title: string; query: string; rendererSupported: false; createVisible: boolean;
    createAction: 'upgrade-message'; agentsAction: 'hint'; upgradeOpen: boolean;
    presets: readonly Readonly<{ id: string; name: string; preview: string; previewSize: string; enabled: boolean }>[]; emptyText: string;
  }>;
  readonly swatches: Readonly<{
    visible: boolean; set: string; label: string; menuOpen: boolean;
    options: readonly (PaintEditorOption & { readonly separatorBefore: boolean })[];
    rows: readonly Readonly<{ hex: string; opacity: number; color: string; bordered: boolean; checker: boolean; usageCount: number | null; enabled: boolean }>[];
  }>;
  readonly libraries: Readonly<{
    query: string; sourceId: string; sourceLabel: string; sourceMenuOpen: boolean;
    sourceOptions: readonly (PaintEditorOption & { readonly separatorBefore: boolean })[];
    provider: boolean; providerControlWidth: number | null; selectedMenuOffset: number;
    grid: boolean; gridToggleVisible: boolean; gridRequested: boolean; gridToggleLabel: string;
    variableGroups: readonly Readonly<{ id: string; label: string; headingVisible: boolean; rows: readonly PaintEditorVariableRow[] }>[];
    styleRows: readonly PaintEditorStyleRow[]; styleHeadingVisible: boolean; emptyText: string; activeVariableId: string;
  }>;
  readonly nested: Readonly<{
    gradientStopColorOpen: number | null; providerViewer: PaintEditorProviderViewer | null;
    styleEditorId: string; styleEditorDirty: boolean; definitionDraftOpen: boolean;
    definitionKind: 'style' | 'variable'; definitionAliasPickerOpen: boolean;
  }>;
}
