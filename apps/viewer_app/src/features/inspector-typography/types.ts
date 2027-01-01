export type TypographyMetricProperty = 'fontSize' | 'lineHeight' | 'letterSpacing';
export type TypographySettingsProperty = 'paragraphSpacing' | 'paragraphIndent' | 'listSpacing' | 'fontWeight' | 'fontSlant' | 'textDecorationThickness' | 'textDecorationOffset';
export type TypographyFieldProperty = TypographyMetricProperty | TypographySettingsProperty;
export type TypographyVariableProperty = TypographyMetricProperty | 'fontFamily' | 'fontStyle' | 'fontWeight' | 'paragraphSpacing' | 'paragraphIndent';
export type TypographyFontSet = 'ALL' | 'THIS_FILE' | 'POPULAR' | 'GOOGLE' | 'VARIABLE' | 'INSTALLED';
export interface TypographyMetricBinding {
  readonly menuId: string;
  readonly id: string;
  readonly active: boolean;
}
export interface TypographyMetricField {
  readonly property: TypographyMetricProperty;
  readonly display: string;
  readonly editorValue: string;
  readonly value: number | null;
  readonly min?: number;
  readonly binding: TypographyMetricBinding | null;
}
export interface TypographyStyleSummary {
  readonly name: string;
  readonly metric: string;
  readonly range: string;
}
/** Display values only. Records, paths, font resources and bindings stay native. */
export interface TypographySinglePresentation {
  readonly variant: 'single';
  readonly family: string;
  readonly missingFont: boolean;
  readonly fontStyle: string;
  readonly fontStyleBindingId: string;
  readonly style: TypographyStyleSummary | null;
  readonly fields: Readonly<Record<TypographyMetricProperty, TypographyMetricField>>;
  readonly horizontal: string;
  readonly vertical: 'TOP' | 'CENTER' | 'BOTTOM';
  readonly textOnPath: boolean;
  readonly pathFlipped: boolean;
}
export interface TypographyMixedPresentation {
  readonly variant: 'mixed';
  readonly fields: Readonly<Record<'lineHeight' | 'letterSpacing', TypographyMetricField>>;
  readonly horizontal: string;
  readonly vertical: string;
}
export type TypographyPresentation = TypographySinglePresentation | TypographyMixedPresentation;

export interface TypographyContext {
  readonly scopeKey: string;
  readonly pageId: string;
  readonly selectionKey: string;
  readonly available: boolean;
  readonly editable: boolean;
}
export interface TypographyOperation extends TypographyContext { isCurrent(): boolean }
export type TypographyMetricValue = number | string;
export type TypographyCommand =
  | { readonly kind: 'menu'; readonly id: string }
  | { readonly kind: 'align'; readonly property: 'textAlignHorizontal' | 'textAlignVertical'; readonly value: string }
  | { readonly kind: 'detach-style' | 'replace-mixed' | 'flip-path' | 'font-variables' }
  | { readonly kind: 'font-axes'; readonly anchor?: TypographyFontAnchor }
  | { readonly kind: 'history'; readonly direction: 'undo' | 'redo' };
export interface TypographySnapshot {
  readonly presentation: TypographyPresentation | null;
  readonly menuId: string;
  readonly settings?: TypographySettingsPresentation | null;
}
/** Explicit native ports. No document, style, font or binding records cross this boundary. */
export interface TypographyEngine {
  readonly draftCommitPolicy?: 'valid-only' | 'accepted-preview';
  context(): TypographyContext;
  read(): TypographySnapshot;
  parse(property: TypographyFieldProperty, raw: string): TypographyMetricValue | null;
  step(property: TypographyFieldProperty, raw: string, delta: number): TypographyMetricValue | null;
  begin(property: TypographyFieldProperty, kind: 'input' | 'scrub', operation: TypographyOperation): string | null;
  preview(token: string, value: TypographyMetricValue, operation: TypographyOperation): boolean;
  finish(token: string, phase: 'commit' | 'cancel', operation: TypographyOperation): boolean;
  execute(command: TypographyCommand, operation: TypographyOperation): boolean;
  fonts?: TypographyFontPorts;
  settings?: TypographySettingsPorts;
  variables?: TypographyPickerVariablePorts;
  styles?: TypographyStylePorts;
}
export interface TypographyStyleRow {
  readonly id: string; readonly kind: 'style' | 'preset'; readonly fullName: string;
  readonly name: string; readonly group: string; readonly metric: string;
  readonly active: boolean; readonly unavailable: boolean;
}
export interface TypographyStyleCatalog { readonly rows: readonly TypographyStyleRow[]; readonly hasDefinitions: boolean }
export interface TypographyStylePorts {
  open(operation: TypographyOperation): string | null;
  current(token: string, operation: TypographyOperation): boolean;
  read(token: string, query: string, operation: TypographyOperation): TypographyStyleCatalog | null;
  choose(token: string, id: string, kind: TypographyStyleRow['kind'], operation: TypographyOperation): boolean;
  create(token: string, metadata: { name: string; description: string }, operation: TypographyOperation): boolean;
  edit(token: string, id: string, placement: { left: number; bottom: number }, operation: TypographyOperation): boolean;
  library(token: string, operation: TypographyOperation): boolean;
  close(token: string, operation: TypographyOperation): void;
}
export interface TypographyStyleMenu {
  readonly trigger: 'typography-apply-styles' | 'typography-style-pill';
  readonly anchor: TypographyFontAnchor; readonly sequence: number;
  readonly query: string; readonly index: number; readonly catalog: TypographyStyleCatalog;
  readonly form: { name: string; description: string } | null;
}
export interface TypographyEdit {
  readonly property: TypographyFieldProperty;
  readonly draft: string;
  readonly invalid: boolean;
  readonly composing: boolean;
}
export interface TypographyScrub {
  readonly property: TypographyMetricProperty;
  readonly pointerId: number;
  readonly x: number;
  readonly start: string;
}
export type TypographyFontMenuKind = 'family' | 'style';
export interface TypographyFontAnchor { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number; readonly inspectorLeft: number }
export interface TypographyFontRow { readonly value: string; readonly label: string; readonly fontFamilyCss: string }
export interface TypographyFontQuery { readonly kind: TypographyFontMenuKind; readonly query: string; readonly dirty: boolean; readonly fontSet: TypographyFontSet }
export interface TypographyFontPorts {
  open(kind: TypographyFontMenuKind, operation: TypographyOperation): string | null;
  current(token: string, operation: TypographyOperation): boolean;
  read(query: TypographyFontQuery, operation: TypographyOperation): readonly TypographyFontRow[];
  choose(token: string, value: string, operation: TypographyOperation): boolean;
  close(token: string, operation: TypographyOperation): void;
}
export interface TypographyFontMenu extends TypographyFontQuery {
  readonly anchor: TypographyFontAnchor;
  readonly rows: readonly TypographyFontRow[];
  readonly index: number;
  readonly fontSetOpen: boolean;
  readonly fontSetIndex: number;
  readonly sequence: number;
}
export type TypographySettingsTab = 'basics' | 'details' | 'variable';
export interface TypographySettingsField { readonly property: TypographySettingsProperty; readonly editorValue: string; readonly value: number | null; readonly disabled: boolean; readonly mixed?: boolean }
export interface TypographySettingsChoice { readonly action: string; readonly property?: string; readonly value: string }
export interface TypographySettingsPresentation {
  readonly linked: boolean;
  readonly alignment: string;
  readonly decoration: string;
  readonly textCase: string;
  readonly listStyle: string;
  readonly verticalTrim: string;
  readonly truncation: string;
  readonly position: string;
  readonly numberStyle: string;
  readonly toggles: Readonly<Record<string, boolean>>;
  readonly features: Readonly<Record<string, boolean>>;
  readonly fields: Readonly<Record<TypographySettingsProperty, TypographySettingsField>>;
  readonly underline: { readonly style: string; readonly skipInk: boolean; readonly color: string; readonly label: string; readonly title: string; readonly ariaLabel: string };
  readonly preview: Readonly<Record<string, string | number>>;
  readonly paragraphUpgrade: boolean;
}
export interface TypographySettingsMenu { readonly anchor: TypographyFontAnchor; readonly tab: TypographySettingsTab; readonly path: 'root' | 'underline'; readonly sequence: number }
export interface TypographySettingsPorts {
  open(operation: TypographyOperation): string | null;
  current(token: string, operation: TypographyOperation): boolean;
  choose(token: string, choice: TypographySettingsChoice, operation: TypographyOperation): boolean;
  close(token: string, operation: TypographyOperation): void;
}
export type TypographyNumberVariableProperty = TypographyMetricProperty | 'fontWeight' | 'paragraphSpacing' | 'paragraphIndent';
export type TypographyPickerVariableProperty = TypographyNumberVariableProperty | 'fontStyle' | 'fontFamily';
export interface TypographyPickerVariableRow {
  readonly id: string; readonly name: string; readonly leaf: string; readonly collection: string;
  readonly value: string; readonly selected: boolean;
  readonly groupId?: string; readonly folder?: string; readonly unavailable?: boolean;
}
export interface TypographyPickerVariableCatalog {
  readonly rows: readonly TypographyPickerVariableRow[];
  readonly sets: readonly Readonly<{ id: string; label: string }>[];
  readonly activeId: string;
}
export interface TypographyPickerVariableQuery { readonly property: TypographyPickerVariableProperty; readonly query: string; readonly set: string }
export interface TypographyPickerVariableMenu extends TypographyPickerVariableQuery {
  readonly anchor: TypographyFontAnchor; readonly sequence: number; readonly catalog: TypographyPickerVariableCatalog;
  readonly index: number; readonly setOpen: boolean; readonly setIndex: number;
  readonly left: number; readonly top: number;
}
export interface TypographyPickerVariablePorts {
  open(property: TypographyPickerVariableProperty, operation: TypographyOperation): string | null;
  current(token: string, operation: TypographyOperation): boolean;
  read(token: string, query: TypographyPickerVariableQuery, operation: TypographyOperation): TypographyPickerVariableCatalog | null;
  choose(token: string, id: string, operation: TypographyOperation): boolean;
  create(token: string, operation: TypographyOperation): boolean;
  close(token: string, operation: TypographyOperation): void;
}
