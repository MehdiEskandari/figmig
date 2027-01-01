export type ShortcutTabId = 'essential' | 'tools' | 'view' | 'zoom' | 'text' | 'shape' | 'selection' | 'cursor' | 'edit' | 'transform' | 'arrange' | 'components' | 'layout';
export interface ShortcutKeyBinding { type: 'key'; label: string; variant: 'single' | 'multi' }
export interface ShortcutTextBinding { type: 'text'; text: string }
export type ShortcutBinding = ShortcutKeyBinding | ShortcutTextBinding;
export interface ShortcutItem { type?: 'row'; id?: string; label: string; bindings: readonly ShortcutBinding[]; description?: string; icon?: string }
export interface ShortcutCategory { type: 'category'; label: string }
export interface ShortcutTab { id: ShortcutTabId; label: string; kind: 'essential' | 'standard' | 'layout'; title?: string; columns?: readonly (readonly (ShortcutItem | ShortcutCategory)[])[] }
export interface KeyboardLayout { id: string; label: string; rows: readonly (readonly { label?: string; width: number; blank?: boolean }[])[] }
export interface ShortcutRow { rowId: string; item: ShortcutItem; columnIndex: number; itemIndex: number }
export type ShortcutFeedback = { type: 'row'; rowId: string; mode: 'first' | 'repeat'; nonce: number }
  | { type: 'tab-complete'; tabId: ShortcutTabId; rows: readonly { rowId: string; rowDelay: number; keyDelay: number }[]; nonce: number };
export interface ShortcutKeyEvent { key: string; code: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean; repeat?: boolean }
export interface KeyboardShortcutsEngine {
  closeOtherMenus(): void;
  restoreHelpFocus(): void;
  isEditableTarget(target: EventTarget | null): boolean;
  shortcutCommand(event: KeyboardEvent): string;
  markFeedbackEvent(event: KeyboardEvent, commandId: string): void;
}
export interface ShortcutOpenOptions { tabId?: string; focus?: 'tab' | 'picker' | 'panel' }
export type ShortcutFocusTarget = 'tab' | 'picker' | 'option' | 'panel';
export interface ShortcutRowPresentation { feedbackMode: '' | 'first' | 'repeat' | 'trail'; rowDelay: number | null; baseKeyDelay: number | null; learned: boolean; nonce: number }
