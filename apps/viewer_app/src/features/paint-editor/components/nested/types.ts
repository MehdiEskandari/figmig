import type { CompositionEvent, FocusEvent, KeyboardEvent } from 'react';
import type { PaintEditorCallbacks, PaintEditorDraft, PaintEditorPosition } from '../types';
import type { PaintDefinitionAliasSnapshot, PaintDefinitionSnapshot, PaintLocalStyleSnapshot } from '../../nested-presentation-types';

export type PaintNestedControl =
  | { readonly kind: 'style-metadata' | 'definition-metadata'; readonly field: 'name' | 'description' }
  | { readonly kind: 'style-paint' | 'definition-paint'; readonly sourceIndex: number; readonly field: 'color' | 'opacity' }
  | { readonly kind: 'definition-value'; readonly field: 'color' | 'opacity' }
  | { readonly kind: 'alias-search' };
export type PaintNestedCommand =
  | { readonly kind: 'style-close' | 'style-delete' | 'style-add' | 'definition-close' | 'definition-submit' | 'definition-add' | 'definition-collection-toggle' | 'alias-close' | 'alias-detach' | 'alias-source-toggle' | 'alias-grid-toggle' }
  | { readonly kind: 'style-remove' | 'definition-remove' | 'definition-paint-open'; readonly sourceIndex: number }
  | { readonly kind: 'style-toggle' | 'definition-toggle'; readonly sourceIndex: number; readonly visible: boolean }
  | { readonly kind: 'definition-tab'; readonly tab: 'style' | 'variable' }
  | { readonly kind: 'definition-collection'; readonly id: string }
  | { readonly kind: 'alias-open' | 'alias-tab'; readonly tab: 'custom' | 'libraries' }
  | { readonly kind: 'alias-select'; readonly id: string }
  /** Existing source menu options only dismiss; external catalogs are not supplied. */
  | { readonly kind: 'alias-source-dismiss'; readonly sourceId: string };
export type PaintNestedSurface = 'local-style' | 'definition' | 'alias';
export type PaintNestedFieldEvent =
  | { readonly kind: 'focus' | 'blur'; readonly event: FocusEvent<HTMLInputElement | HTMLTextAreaElement> }
  | { readonly kind: 'input'; readonly value: string; readonly composing: boolean }
  | { readonly kind: 'composition-start' | 'composition-end'; readonly value: string; readonly event: CompositionEvent<HTMLInputElement | HTMLTextAreaElement> }
  | { readonly kind: 'key'; readonly event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement> };
export interface PaintNestedCallbacks {
  command(command: PaintNestedCommand): void;
  field(control: PaintNestedControl, event: PaintNestedFieldEvent): boolean | void;
  key(surface: PaintNestedSurface, event: KeyboardEvent<HTMLElement>): boolean;
  menuKey(menu: 'definition-collection' | 'alias-source', event: KeyboardEvent<HTMLElement>): boolean;
}
export interface PaintNestedEdit {
  readonly control: PaintNestedControl;
  readonly draft: string;
  readonly composing: boolean;
  readonly invalid: boolean;
}
export interface PaintNestedCommonProps {
  readonly callbacks: PaintNestedCallbacks;
  readonly edit?: PaintNestedEdit | null;
  readonly edits?: readonly PaintNestedEdit[];
  readonly idPrefix?: string;
}
export interface PaintLocalStyleProps extends PaintNestedCommonProps {
  readonly snapshot: PaintLocalStyleSnapshot;
  readonly position: PaintEditorPosition;
}
export interface PaintDefinitionProps extends PaintNestedCommonProps {
  readonly snapshot: PaintDefinitionSnapshot;
  /** Host preserves native viewport/extra-row clamping and owns live placement. */
  readonly position: PaintEditorPosition & { readonly extraHeight: number };
}
export type PaintDefinitionAliasProps = PaintNestedCommonProps & {
  readonly position: PaintEditorPosition;
  readonly customEdit?: PaintEditorDraft | null;
} & ({
  readonly snapshot: Extract<PaintDefinitionAliasSnapshot, {kind:'custom'}>;
  /** Custom must always have an actual captured draft engine/controller. */
  readonly customCallbacks: PaintEditorCallbacks;
} | {
  readonly snapshot: Extract<PaintDefinitionAliasSnapshot, {kind:'libraries'}>;
  readonly customCallbacks?: PaintEditorCallbacks;
});
