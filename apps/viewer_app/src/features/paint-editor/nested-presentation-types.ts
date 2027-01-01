import type { PaintEditorSnapshot } from './presentation-types';

/** Detached UI metadata only. Native draft/definition identity, source records,
 * consumer sets and transaction acknowledgments never enter these descriptors. */
export interface PaintLocalStyleRow {
  readonly sourceIndex: number;
  readonly type: string;
  readonly kindLabel: string;
  readonly solid: boolean;
  readonly hex: string;
  readonly preview: string;
  readonly opacityLabel: string;
  readonly visible: boolean;
  readonly editable: boolean;
}
export interface PaintLocalStyleSnapshot {
  readonly kind: 'local-style';
  readonly styleId: string;
  readonly name: string;
  readonly description: string;
  readonly preview: string;
  readonly width: 304;
  readonly height: number;
  readonly editable: boolean;
  readonly rows: readonly PaintLocalStyleRow[];
}
export interface PaintDefinitionRow {
  readonly sourceIndex: number;
  readonly type: string;
  readonly hex: string;
  readonly preview: string;
  readonly label: string;
  readonly colorInput: boolean;
  readonly opacityLabel: string;
  readonly visible: boolean;
  readonly editable: boolean;
}
export interface PaintDefinitionCollection {
  readonly id: string;
  readonly label: string;
  readonly selected: boolean;
  readonly enabled: boolean;
}
export interface PaintDefinitionSnapshot {
  readonly kind: 'definition';
  readonly collection: 'fills' | 'strokes' | 'layoutGrids';
  readonly tab: 'style' | 'variable';
  readonly name: string;
  readonly description: string;
  readonly editable: boolean;
  readonly preview: string;
  readonly width: 304;
  readonly extraRows: number;
  readonly rows: readonly PaintDefinitionRow[];
  readonly collections: readonly PaintDefinitionCollection[];
  readonly collectionLabel: string;
  readonly collectionMenuOpen: boolean;
  readonly alias: Readonly<{ id: string; label: string; color: string; shown: boolean }>;
  readonly direct: Readonly<{ color: string; hex: string; opacityLabel: string }>;
  readonly submitLabel: 'Create style' | 'Create variable';
}
export interface PaintDefinitionAliasRow {
  readonly id: string;
  readonly group: string;
  readonly leaf: string;
  readonly color: string;
  readonly selected: boolean;
  readonly enabled: boolean;
}
export type PaintDefinitionAliasSnapshot = Readonly<{
  kind: 'custom';
  picker: PaintEditorSnapshot;
}> | Readonly<{
  kind: 'libraries';
  editable: boolean;
  query: string;
  grid: boolean;
  gridRequested: boolean;
  gridToggleVisible: boolean;
  sourceMenuOpen: boolean;
  /** Native menu options dismiss only; they do not switch the local catalog. */
  sources: readonly Readonly<{ value: string; label: string; selected: boolean; separatorBefore: boolean; enabled: boolean }>[];
  groups: readonly Readonly<{ id: string; label: string; headingVisible: boolean; rows: readonly PaintDefinitionAliasRow[] }>[];
  emptyText: string;
}>;
