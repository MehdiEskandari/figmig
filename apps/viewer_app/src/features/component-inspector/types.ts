export type ComponentKind = 'component' | 'component-set' | 'variant' | 'instance';
export type PropertyType = 'VARIANT' | 'TEXT' | 'BOOLEAN' | 'INSTANCE_SWAP' | 'SLOT' | 'TEXT_DATA' | 'BOOL' | 'SYMBOL_ID' | 'NUMBER' | 'FLOAT' | 'STRING';
export interface ComponentOption { readonly id: string; readonly name: string; readonly active?: boolean }
export interface ComponentProperty {
  readonly id: string; readonly name: string; readonly type: PropertyType; readonly value: string; readonly label: string;
  readonly checked: boolean; readonly author: boolean; readonly summary: boolean; readonly editableDefinition: boolean;
  readonly options: readonly ComponentOption[]; readonly booleanValues: Readonly<{ trueValue: string; falseValue: string }> | null;
  readonly variantValues: readonly Readonly<{ value: string; count: number }>[];
  readonly path: string; readonly variable: string; readonly canBind: boolean;
  readonly variables: readonly Readonly<{ id: string; name: string; value: string }>[];
}
export interface ComponentGroup { readonly path: string; readonly name: string; readonly source: string; readonly collapsed: boolean; readonly properties: readonly ComponentProperty[] }
export interface ComponentConfiguration { readonly target: 'component-set' | 'selected-variant'; readonly name: string; readonly description: string; readonly html: string; readonly link: string }
export interface ComponentInspectorSnapshot {
  readonly editable: boolean; readonly kind: ComponentKind; readonly title: string; readonly layerName: string;
  readonly multiEdit: boolean; readonly description: string; readonly conflict: boolean;
  readonly properties: readonly ComponentProperty[]; readonly groups: readonly ComponentGroup[];
  readonly configurations: readonly ComponentConfiguration[];
  readonly documentation: Readonly<{ description: string; link: string }> | null;
  readonly swap: Readonly<{ familyName: string; candidates: readonly ComponentOption[] }>;
  readonly pages: readonly Readonly<{ id: string; name: string; symbols: readonly ComponentOption[] }>[];
  readonly exposures: readonly Readonly<{ id: string; name: string; checked: boolean; mixed: boolean }>[];
}
export interface ComponentDraft {
  readonly type: 'VARIANT' | 'TEXT' | 'BOOLEAN' | 'INSTANCE_SWAP' | 'SLOT'; readonly name: string; readonly value: string | boolean;
  readonly symbolId: string; readonly preferredSymbolIds: readonly string[]; readonly description: string;
  readonly minimumLayers: string; readonly maximumLayers: string;
  readonly onlyPreferredInstances: boolean; readonly displayEmpty: boolean; readonly fillCounterAxis: boolean;
}
export type ComponentMenu = Readonly<{ kind: 'create' | 'exposure' | 'configuration' | 'documentation' | 'swap' }>
  | Readonly<{ kind: 'edit'; id: string }> | Readonly<{ kind: 'values' | 'variables'; id: string; path: string }>;
export type ComponentIntent = Readonly<{ kind: 'title'; value: string }>
  | Readonly<{ kind: 'property'; id: string; path: string; type: PropertyType; value: string; checked: boolean }>
  | Readonly<{ kind: 'rename'; id: string; value: string }> | Readonly<{ kind: 'delete'; id: string }>
  | Readonly<{ kind: 'select-variants'; id: string; value: string }>
  | Readonly<{ kind: 'create'; draft: ComponentDraft }>
  | Readonly<{ kind: 'expose'; id: string; checked: boolean }>
  | Readonly<{ kind: 'configuration'; target: ComponentConfiguration['target']; field: 'description' | 'link'; value: string; text?: string }>
  | Readonly<{ kind: 'swap'; id: string }>
  | Readonly<{ kind: 'variable'; id: string; path: string; variableId: string }>
  | Readonly<{ kind: 'action'; action: 'multi-edit' | 'matching' | 'add-variant' | 'main' | 'select-set' | 'more' }>;
export interface ComponentOperation { readonly sectionToken: string; readonly signal: AbortSignal; isCurrent(): boolean }
export interface ComponentInspectorEngine {
  capture(): string | null; isCurrent(token: string): boolean; read(token: string): ComponentInspectorSnapshot | null;
  execute(token: string, intent: ComponentIntent, operation: ComponentOperation, anchor?: HTMLElement): boolean;
  draft(token: string, type: ComponentDraft['type']): ComponentDraft | null;
  validate(token: string, draft: ComponentDraft): string;
  hover(token: string, path: string | null): void;
  release(token: string): void; dispose(): void;
}
