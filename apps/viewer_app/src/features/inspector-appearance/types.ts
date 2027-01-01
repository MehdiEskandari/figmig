/** Node Appearance only. Position remains the owner of vector-point radius. */
export type AppearanceCorner = 'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight';
export type AppearanceNumericTarget = 'opacity' | 'cornerRadius' | AppearanceCorner | 'count' | 'starRatio' | 'smoothing';
export type AppearanceVariableProperty = 'opacity' | 'cornerRadius' | AppearanceCorner | 'visibility';
export type AppearanceRoute = 'node' | 'mixed' | 'mixed-text' | 'vector-point' | 'scale' | 'slice' | 'page' | 'tool' | 'player' | 'inactive';
export type AppearanceBlendMode =
  | 'PASS_THROUGH' | 'NORMAL' | 'DARKEN' | 'MULTIPLY' | 'PLUS_DARKER' | 'COLOR_BURN'
  | 'LIGHTEN' | 'SCREEN' | 'PLUS_LIGHTER' | 'COLOR_DODGE' | 'OVERLAY' | 'SOFT_LIGHT'
  | 'HARD_LIGHT' | 'DIFFERENCE' | 'EXCLUSION' | 'HUE' | 'SATURATION' | 'COLOR' | 'LUMINOSITY';

export interface AppearanceContext {
  /** Document/branch/actor identity; never a document record or access token. */
  readonly scopeKey: string;
  readonly pageId: string;
  /** Native retirement generation, including A → B → A page switches. */
  readonly pageRevision: number;
  /** Native selected identities and source versions, excluding owned previews. */
  readonly selectionKey: string;
  readonly available: boolean;
  readonly editable: boolean;
}
export interface AppearanceCommandContext extends AppearanceContext {
  isCurrent(): boolean;
}
export interface AppearanceBinding {
  readonly id: string;
  readonly name: string;
  readonly leaf: string;
  readonly fields: readonly string[];
  readonly detachable: boolean;
}
export interface AppearanceField {
  readonly target: AppearanceNumericTarget;
  readonly label: string;
  readonly icon: string;
  readonly row: 'main' | 'corners' | 'count';
  /** Percent units for opacity/starRatio; authored units for node corners. */
  readonly value: number | null;
  readonly display: string;
  readonly editorValue: string;
  readonly placeholder: string;
  readonly mixed: boolean;
  readonly editable: boolean;
  readonly scrubbable: boolean;
  /** Native handle start scalar; zero for missing mixed per-corner metadata. */
  readonly scrubValue: number | null;
  /** A single unequal-radius field sends deltas; its baseline stays native. */
  readonly scrubKind: 'value' | 'delta' | null;
  readonly manualEditOnValue: boolean;
  readonly min: number;
  readonly max: number | null;
  readonly step: number | null;
  readonly binding: AppearanceBinding | null;
}
export interface AppearanceVisibility {
  readonly visible: boolean;
  readonly mixed: boolean;
  /** The eye checkbox means hidden, matching the native UI. */
  readonly checked: boolean | 'mixed';
  readonly label: string;
  readonly title: string;
  readonly enabled: boolean;
  readonly variablePicker: boolean;
  readonly binding: AppearanceBinding | null;
}
export interface AppearanceBlend {
  readonly value: string;
  readonly label: string;
  readonly mixed: boolean;
  readonly applied: boolean;
  readonly header: 'apply' | 'remove';
  readonly row: boolean;
  readonly enabled: boolean;
}
export interface AppearanceModeRow {
  readonly collectionId: string;
  readonly collectionName: string;
  readonly modeId: string;
  readonly inheritedModeId: string;
  readonly label: string;
  readonly explicit: boolean;
  readonly removable: boolean;
  readonly enabled: boolean;
}
export interface AppearanceSnapshot {
  readonly visible: boolean;
  readonly title: 'Appearance';
  readonly multi: boolean;
  readonly mixedText: boolean;
  readonly fields: readonly AppearanceField[];
  readonly individualCorners: Readonly<{ supported: boolean; open: boolean; enabled: boolean }>;
  readonly smoothing: Readonly<{ percent: number; display: string; enabled: boolean }> | null;
  readonly visibility: AppearanceVisibility | null;
  readonly blend: AppearanceBlend | null;
  readonly applyVariableMode: boolean;
  readonly applyVariableProperty: boolean;
  readonly variableActionsEnabled: boolean;
  readonly modeRows: readonly AppearanceModeRow[];
}
export type AppearanceMenu =
  | { readonly kind: 'blend'; readonly source: 'header' | 'row' }
  | { readonly kind: 'smoothing' }
  | { readonly kind: 'visibility-variables' }
  | { readonly kind: 'variable-mode-main' }
  | { readonly kind: 'variable-mode'; readonly collectionId: string; readonly source: 'main' | 'row' };
export interface AppearanceUi {
  readonly individualCornersOpen: boolean;
  readonly menu: AppearanceMenu | null;
}
export interface AppearanceBlendOption {
  readonly value: AppearanceBlendMode;
  readonly label: string;
  readonly selected: boolean;
  readonly disabled: boolean;
}
export interface AppearanceModeOption {
  readonly value: string;
  readonly label: string;
  readonly selected: boolean;
  readonly disabled: boolean;
}
export type AppearanceMenuSnapshot =
  | { readonly kind: 'blend'; readonly source: 'header' | 'row'; readonly role: 'menu' | 'listbox';
      readonly label: string; readonly groups: readonly (readonly AppearanceBlendOption[])[] }
  | { readonly kind: 'variable-mode-main'; readonly role: 'menu'; readonly heading: 'Created in this file';
      readonly collections: readonly Readonly<{ id: string; name: string; applied: boolean; disabled: boolean }>[] }
  | { readonly kind: 'variable-mode'; readonly collectionId: string; readonly source: 'main' | 'row';
      readonly role: 'menu' | 'listbox'; readonly label: string; readonly activeIndex: number;
      readonly auto: AppearanceModeOption; readonly modes: readonly AppearanceModeOption[] }
  | null;
/** Visibility picker uses the existing native Boolean catalog/resolver. */
export interface AppearanceVisibilityCatalog {
  readonly rows: readonly Readonly<{ id: string; name: string; leaf: string; collectionId: string;
    collectionName: string; value: string; selected: boolean; folder?: string; sourceLibraryName?: string; disabled?: boolean }>[];
  readonly collections: readonly Readonly<{ id: string; name: string }>[];
  readonly sources?: readonly Readonly<{ id: string; name: string; divider?: boolean }>[];
  readonly detachable: boolean;
}
export type AppearanceCommand =
  | { readonly kind: 'toggle-visibility' }
  | { readonly kind: 'bind-visibility'; readonly variableId: string }
  | { readonly kind: 'detach-variable'; readonly property: AppearanceVariableProperty }
  | { readonly kind: 'remove-blend' }
  | { readonly kind: 'variable-mode'; readonly collectionId: string; readonly modeId: string | 'INHERIT' }
  | { readonly kind: 'open-variable-source'; readonly property: AppearanceVariableProperty; readonly variableId: string }
  | { readonly kind: 'apply-variable-property' }
  | { readonly kind: 'history'; readonly direction: 'undo' | 'redo' };
export type AppearanceNumericPreview =
  | { readonly kind: 'value'; readonly value: number }
  | { readonly kind: 'delta'; readonly value: number };

/** Detached terminal observation; unchanged is safe release, never a commit. */
export interface AppearanceCompletion {
  readonly status: 'active' | 'deferred' | 'committed' | 'cancelled' | 'unchanged' | 'released' | 'rejected';
  readonly acknowledged: boolean;
  readonly wrote: boolean;
}

/** All records, paths, scope checks, baseline radii and history cursors stay native.
 * A successful terminal call acknowledges native publication, not merely UI close.
 * Retired scope permits resource release only, never writes into a new selection.
 */
export interface AppearanceEngine {
  context(): AppearanceContext;
  read(ui: AppearanceUi): AppearanceSnapshot;
  menu(menu: AppearanceMenu): AppearanceMenuSnapshot;
  visibilityVariables(query: string, sourceId: string): AppearanceVisibilityCatalog;
  parse(value: string): number | null;
  format(target: AppearanceNumericTarget, value: number): string;
  begin(target: AppearanceNumericTarget, kind: 'input' | 'scrub' | 'range', context: AppearanceCommandContext): string | null;
  preview(token: string, value: AppearanceNumericPreview, context: AppearanceCommandContext): boolean;
  finish(token: string, phase: 'commit' | 'cancel', context: AppearanceCommandContext): boolean;
  completion(token: string): AppearanceCompletion | null;
  /** Opening a mixed blend menu reserves its native preview/history lifecycle. */
  beginBlend(context: AppearanceCommandContext): string | null;
  chooseBlend(token: string, mode: AppearanceBlendMode, context: AppearanceCommandContext): boolean;
  cancelBlend(token: string, context: AppearanceCommandContext): boolean;
  execute(command: AppearanceCommand, context: AppearanceCommandContext): boolean;
  uiChanged(ui: AppearanceUi, context: AppearanceCommandContext): void;
}
