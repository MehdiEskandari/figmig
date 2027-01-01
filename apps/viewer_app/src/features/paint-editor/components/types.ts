import type { CompositionEvent, FocusEvent, KeyboardEvent, PointerEvent, ReactNode } from 'react';
import type { PaintEditorCommand, PaintEditorControl, PaintEditorRequest } from '../engine-types';
import type { PaintEditorSnapshot, PaintEditorTab, PaintEditorUi } from '../presentation-types';

export type PaintEditorMenu = 'blend' | 'model' | 'gradient-type' | 'media-scale' | 'library-source' | 'swatch-source' | 'contrast-settings';
export type PaintEditorFieldEvent =
  | { readonly kind: 'focus' | 'blur'; readonly event: FocusEvent<HTMLInputElement> }
  | { readonly kind: 'input'; readonly value: string; readonly composing: boolean }
  | { readonly kind: 'composition-start' | 'composition-end'; readonly value: string; readonly event: CompositionEvent<HTMLInputElement> }
  | { readonly kind: 'key'; readonly event: KeyboardEvent<HTMLInputElement> };
export interface PaintEditorCallbacks {
  /** The scoped owner handles native acceptance and any consequent menu/focus
   * changes. Components never update UI after a possibly reentrant command. */
  command(command: PaintEditorCommand, anchor?: HTMLElement): void;
  request(request: PaintEditorRequest): void;
  updateUi(patch: Partial<PaintEditorUi>): void;
  selectTab(tab: PaintEditorTab): void;
  close(): void;
  key(event: KeyboardEvent<HTMLElement>): boolean;
  gradientStrip(event: PointerEvent<HTMLElement>): boolean;
  field(control: PaintEditorControl, event: PaintEditorFieldEvent): boolean | void;
  pointer(control: PaintEditorControl, event: PointerEvent<HTMLElement>): boolean;
  sliderKey(control: PaintEditorControl, event: KeyboardEvent<HTMLElement>): boolean;
  menuKey(menu: PaintEditorMenu, event: KeyboardEvent<HTMLElement>): boolean;
  drag(event: PointerEvent<HTMLElement>): boolean;
  description(id: string, phase: 'enter' | 'leave', event: PointerEvent<HTMLElement> | FocusEvent<HTMLElement>): void;
  /** Native window/file-dialog and nested definition hosts are outside the
   * presentation tree. The owner returns any resulting file via request(). */
  surface(action: 'create-definition' | 'upload-image' | 'upload-video'): void;
}
export interface PaintEditorDraft {
  readonly control: PaintEditorControl; readonly draft: string; readonly composing: boolean; readonly invalid: boolean;
}
export interface PaintEditorComponentProps {
  readonly snapshot: PaintEditorSnapshot;
  readonly callbacks: PaintEditorCallbacks;
  readonly edit?: PaintEditorDraft | null;
  readonly descriptionTooltip?: Readonly<{ styleId: string; left: number; top: number }> | null;
}
export interface PaintEditorPosition { readonly left: number; readonly top: number; readonly availableHeight: number }
export interface PaintEditorProps extends PaintEditorComponentProps {
  readonly position: PaintEditorPosition;
  /** Scoped host supplies already-owned nested editors, never HTML strings. */
  readonly nested?: ReactNode;
  readonly idPrefix?: string;
}
