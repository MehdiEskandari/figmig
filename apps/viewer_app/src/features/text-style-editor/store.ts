import { createStore } from 'zustand/vanilla';
import { createInspectorTypographyStore, sameTypographyScope } from '../inspector-typography/store';
import type { TypographyContext, TypographyEngine, TypographyOperation } from '../inspector-typography/types';

export interface TextStyleEditorView {
  readonly id: string; readonly name: string; readonly path: string; readonly description: string;
  readonly left: number; readonly top: number; readonly preview: Readonly<Record<string, string | number>>;
  readonly variableCreationOpen?: boolean;
}
export interface TextStyleEditorEngine {
  readonly typography: TypographyEngine;
  context(): TypographyContext;
  read(): TextStyleEditorView | null;
  field(field: 'name' | 'description', value: string, operation: TypographyOperation): boolean;
  move(left: number, top: number, operation: TypographyOperation): boolean;
  remove(operation: TypographyOperation): boolean;
  close(restoreFocus: boolean): void;
}
interface TextStyleEditorState {
  scope: TypographyContext | null; view: TextStyleEditorView | null;
  edit: { field: 'name' | 'description'; value: string; composing: boolean } | null;
  connect(engine: TextStyleEditorEngine): void; disconnect(): void; publish(): void;
  draft(field: 'name' | 'description', value: string, composing?: boolean): void;
  finish(): boolean; cancel(): void; move(left: number, top: number): boolean;
  remove(): boolean; close(restoreFocus?: boolean): void;
}
export function createTextStyleEditorStore(typography = createInspectorTypographyStore()) {
  let engine: TextStyleEditorEngine | null = null, epoch = 0, editOperation: TypographyOperation | null = null;
  return createStore<TextStyleEditorState>()((set, get) => {
    function operation(owner: TextStyleEditorEngine, scope: TypographyContext) {
      const generation = epoch;
      return { ...scope, isCurrent: () => engine === owner && epoch === generation
        && owner.context().available && sameTypographyScope(scope, owner.context()) };
    }
    return { scope: null, view: null, edit: null,
      connect(owner) { get().disconnect(); engine = owner; epoch++; typography.getState().connect(owner.typography); get().publish(); },
      disconnect() { epoch++; editOperation = null; engine = null; typography.getState().disconnect(); set({ scope: null, view: null, edit: null }); },
      publish() {
        const owner = engine, generation = epoch; if (!owner) return;
        typography.getState().publish(); const scope = owner.context(), view = scope.available ? owner.read() : null;
        if (engine !== owner || generation !== epoch) return;
        if (!view || !scope.available) { editOperation = null; set({ scope, view: null, edit: null }); return; }
        if (get().edit && (!scope.editable || !editOperation?.isCurrent())) { editOperation = null; set({ edit: null }); }
        set({ scope, view });
      },
      draft(field, value, composing = false) {
        const owner = engine, scope = get().scope;
        if (!owner || !scope?.editable || !scope.available || !['name', 'description'].includes(field) || value.length > 4096) return;
        if (get().edit?.field !== field) { get().finish(); editOperation = operation(owner, scope); }
        if (!editOperation?.isCurrent()) return;
        set({ edit: { field, value, composing } });
      },
      finish() {
        const owner = engine, edit = get().edit, op = editOperation; editOperation = null; set({ edit: null });
        if (!owner || !edit || edit.composing || !op?.isCurrent() || !owner.context().editable || edit.field === 'name' && !edit.value.trim()) return false;
        const accepted = owner.field(edit.field, edit.value, op); if (engine === owner) get().publish(); return accepted;
      },
      cancel() { editOperation = null; set({ edit: null }); },
      move(left, top) { const owner = engine, scope = get().scope; return !!owner && !!scope && owner.move(left, top, operation(owner, scope)); },
      remove() {
        const owner = engine, scope = get().scope;
        if (!owner || !scope?.editable) return false;
        get().cancel(); typography.getState().cancelInteractions(); return owner.remove(operation(owner, scope));
      },
      close(restoreFocus = true) {
        const owner = engine; get().finish(); typography.getState().finishEdit();
        if (engine === owner) { owner?.close(restoreFocus); if (engine === owner) get().disconnect(); }
      },
    };
  });
}
export const textStyleTypographyStore = createInspectorTypographyStore();
export const textStyleEditorStore = createTextStyleEditorStore(textStyleTypographyStore);
