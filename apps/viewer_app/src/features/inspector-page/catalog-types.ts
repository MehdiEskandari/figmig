export type PageStyleKind = 'text' | 'color' | 'effect' | 'grid';
export interface PageStyleRow {
  readonly id: string;
  readonly kind: PageStyleKind;
  readonly name: string;
  readonly fullName: string;
  readonly folderKey: string;
  readonly ancestors: readonly string[];
  readonly depth: number;
  readonly meta: string;
  readonly identityMeta: string;
  readonly accessibleName: string;
  readonly swatch: string;
  readonly effectKind: 'bottom' | 'right';
}
export interface PageStyleGroup {
  readonly kind: PageStyleKind;
  readonly title: string;
  readonly rows: readonly PageStyleRow[];
}
export type PageCatalogCommand = Readonly<{ kind: 'style-help' | 'agents-setup' }>
  | Readonly<{ kind: 'style-create'; styleKind: PageStyleKind }>
  | Readonly<{ kind: 'style-activate' | 'style-edit' | 'style-cancel-rename'; styleId: string }>
  | Readonly<{ kind: 'style-rename'; styleId: string; name: string }>;
