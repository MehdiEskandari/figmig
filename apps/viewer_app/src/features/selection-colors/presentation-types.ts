import type { CompositionEvent, FocusEvent, KeyboardEvent, MouseEvent } from 'react';

export type SelectionColorField = 'hex' | 'opacity';
export interface SelectionColorRowSnapshot {
  readonly key: string;
  /** Stable concrete usage identity keeps a controlled field mounted while
   * its own accepted preview changes the native palette key. */
  readonly id: string;
  readonly fallback: boolean;
  readonly binding: 'style' | 'variable' | null;
  readonly label: string;
  readonly title: string;
  readonly ariaLabel: string;
  readonly selectLabel: string;
  readonly variableId: string;
  readonly styleId: string;
  readonly active: boolean;
  readonly libraryOpen: boolean;
  readonly swatch: Readonly<{ background: string; opacity: number }>;
  readonly hex: Readonly<{ present: boolean; value: string; enabled: boolean }>;
  readonly opacity: Readonly<{ present: boolean; value: string; enabled: boolean }>;
  readonly controls: Readonly<{ picker: boolean; library: boolean; detach: boolean; select: boolean }>;
}
export interface SelectionColorsSnapshot {
  readonly title: string;
  readonly utility: boolean;
  readonly connector: boolean;
  readonly rows: readonly SelectionColorRowSnapshot[];
  readonly disclosure: Readonly<{ fixedOpen: boolean; defaultOpen: boolean; semanticHeading: boolean; headerActionsInsideToggle: boolean }>;
  readonly summary: Readonly<{ title: string | null; backgrounds: readonly string[]; moreCount: number }> | null;
}
export interface SelectionColorRowUi {
  readonly hexDraft?: string;
  readonly opacityDraft?: string;
  readonly composing?: SelectionColorField | null;
  readonly invalid?: SelectionColorField | null;
}
export type SelectionColorInputEvent =
  | Readonly<{ kind: 'focus' | 'blur'; event: FocusEvent<HTMLInputElement> }>
  | Readonly<{ kind: 'input'; value: string; composing: boolean }>
  | Readonly<{ kind: 'composition-start' | 'composition-end'; value: string; event: CompositionEvent<HTMLInputElement> }>
  | Readonly<{ kind: 'key'; event: KeyboardEvent<HTMLInputElement> }>;
export interface SelectionColorsCallbacks {
  disclose(open: boolean): void;
  command(key: string, kind: 'picker' | 'library' | 'detach' | 'select', event: MouseEvent<HTMLButtonElement>): void;
  field(key: string, field: SelectionColorField, input: SelectionColorInputEvent): boolean | void;
}
