import type { CompositionEvent, FocusEvent, KeyboardEvent, MouseEvent, PointerEvent } from 'react';

export type InspectorPaintCollection = 'fills' | 'strokes';
export type InspectorPaintTarget = Readonly<{ collection: InspectorPaintCollection; sourceIndex: number }>;
export type InspectorPaintField = 'hex' | 'opacity';
export interface InspectorPaintRowSnapshot extends InspectorPaintTarget {
  readonly displayIndex: number;
  readonly type: string;
  readonly multi: boolean;
  readonly visible: boolean;
  readonly active: boolean;
  readonly autocompleteOpen: boolean;
  readonly carrier: 'media' | 'gradient' | 'variable' | 'solid';
  readonly valueLabel: string;
  readonly valueAriaLabel: string;
  readonly title: string;
  readonly preview: Readonly<{ color: string; background: string; assetUrl: string; placeholderIcon: 'paintVideo' | 'paintImage' | null }>;
  readonly binding: Readonly<{ id: string; label: string; displayLabel: string; suppressed: boolean; chipVisible: boolean; detachVisible: boolean }> | null;
  readonly hex: Readonly<{ present: boolean; value: string; enabled: boolean }>;
  readonly opacity: Readonly<{ present: boolean; mode: 'none' | 'picker' | 'input'; placement: 'inline' | 'trailing'; value: number | null; label: string; ariaLabel: string; scrubStep: number; min: number; max: number; enabled: boolean; scrubbable: boolean }>;
  readonly controls: Readonly<{ openEditor: boolean; toggleVisibility: boolean; remove: boolean; reorderVisible: boolean; reorder: boolean; detachVariable: boolean }>;
}
export interface InspectorFillHeaderSnapshot {
  readonly applyLabel: string;
  readonly addLabel: string;
  readonly addMode: 'append' | 'replace';
  readonly libraryOpen: boolean;
  readonly openLibrary: boolean;
  readonly add: boolean;
}
export interface InspectorFillSnapshot {
  readonly visible: boolean;
  readonly kind: 'absent' | 'empty' | 'rows' | 'mixed' | 'style';
  readonly title: string;
  readonly multi: boolean;
  readonly rows: readonly InspectorPaintRowSnapshot[];
  readonly header: InspectorFillHeaderSnapshot | null;
  readonly style: Readonly<{ name: string; color: string; background: string; sourceIndex: number | null; libraryOpen: boolean; openLibrary: boolean; remove: boolean }> | null;
  readonly exportVisibility: Readonly<{ label: string; title: string; checked: boolean; enabled: boolean }> | null;
  readonly disclosure: Readonly<{ defaultOpen: boolean; fixedOpen: boolean; forceClosed: boolean; semanticHeading: boolean }> | null;
  readonly replacementText: string;
}

/** Drafts are supplied by the scoped UI owner. Components never parse, commit or
 * cache native values. Event callbacks must validate the current captured scope. */
export interface InspectorPaintRowUi {
  readonly hexDraft?: string;
  readonly opacityDraft?: string;
  readonly composing?: InspectorPaintField | null;
  readonly autocompleteId?: string;
  readonly activeOptionId?: string;
  readonly dragging?: boolean;
  readonly dropPlacement?: 'before' | 'after' | null;
}
export type InspectorPaintCommand =
  | { readonly kind: 'open-editor' | 'toggle-visibility' | 'remove' | 'detach-variable'; readonly target: InspectorPaintTarget }
  | { readonly kind: 'open-library' | 'remove-style'; readonly collection: InspectorPaintCollection }
  | { readonly kind: 'add'; readonly collection: InspectorPaintCollection; readonly mode: 'append' | 'replace' }
  | { readonly kind: 'export-visibility'; readonly checked: boolean }
  | { readonly kind: 'disclosure'; readonly open: boolean };
export type InspectorPaintInputEvent =
  | { readonly kind: 'focus' | 'blur'; readonly event: FocusEvent<HTMLInputElement> }
  | { readonly kind: 'input'; readonly value: string; readonly composing: boolean }
  | { readonly kind: 'composition-start' | 'composition-end'; readonly value: string; readonly event: CompositionEvent<HTMLInputElement> }
  | { readonly kind: 'key'; readonly event: KeyboardEvent<HTMLInputElement> };
export interface InspectorPaintCallbacks {
  command(command: InspectorPaintCommand, event?: MouseEvent<HTMLElement>): void;
  /** Return true only when the owner handles a key and wants preventDefault.
   * Composition keys never reach this callback; all input keys stop global tools. */
  field(target: InspectorPaintTarget, field: InspectorPaintField, input: InspectorPaintInputEvent): boolean | void;
  /** The owner installs/retires pointer capture, document listeners, pointer lock,
   * cancellation and native transaction. Return true when it accepted the start. */
  scrub(target: InspectorPaintTarget, event: PointerEvent<HTMLElement>): boolean;
  reorder(target: InspectorPaintTarget, event: PointerEvent<HTMLElement> | KeyboardEvent<HTMLElement>): boolean;
}
export interface InspectorPaintRowProps {
  readonly row: InspectorPaintRowSnapshot;
  readonly ui?: InspectorPaintRowUi;
  readonly callbacks: InspectorPaintCallbacks;
}
