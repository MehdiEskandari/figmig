import { createStore } from 'zustand/vanilla';
import type { PaintLocalStyleSnapshot } from '../paint-editor/nested-presentation-types';
import type { PaintNestedControl, PaintNestedCommand, PaintNestedEdit } from '../paint-editor/components/nested/types';
import type { PaintEditorPosition } from '../paint-editor/components/types';

export interface ColorStyleContext { readonly token: string; readonly revision: number; readonly editable: boolean; readonly available: boolean }
export interface ColorStyleOperation { isCurrent(): boolean }
export interface ColorStyleEngine {
  context(): ColorStyleContext;
  read(): Readonly<{ snapshot: PaintLocalStyleSnapshot; position: PaintEditorPosition }> | null;
  parse(control: PaintNestedControl, value: string): string | null;
  field(control: PaintNestedControl, value: string, operation: ColorStyleOperation): boolean;
  command(command: PaintNestedCommand, operation: ColorStyleOperation): boolean;
  close(restoreFocus?: boolean): void;
}
export interface ColorStyleState {
  scope: ColorStyleContext | null; snapshot: PaintLocalStyleSnapshot | null; position: PaintEditorPosition | null; edit: PaintNestedEdit | null;
  connect(engine: ColorStyleEngine): void; disconnect(): void; publish(): void;
  draft(control: PaintNestedControl, value: string, composing?: boolean): void;
  finish(retainInvalid?: boolean): boolean; cancel(): void; command(command: PaintNestedCommand): boolean; close(restoreFocus?: boolean): void;
}
export function createColorStyleEditorStore(report: (error: unknown) => void = error => console.warn('Color style operation failed',error)) {
  let engine: ColorStyleEngine | null = null, generation = 0, editOperation: ColorStyleOperation | null = null, writing = false, reading = false;
  const store = createStore<ColorStyleState>((set,get) => {
    function operation(owner: ColorStyleEngine, scope: ColorStyleContext) {
      const epoch = generation;
      return { isCurrent() { const now=owner.context();return engine === owner && generation === epoch && now.available
        && now.editable === scope.editable && now.token === scope.token && now.revision === scope.revision; } };
    }
    return { scope: null,snapshot: null,position: null,edit: null,
      connect(owner) { get().disconnect();engine=owner;generation++;get().publish(); },
      disconnect() { generation++;editOperation=null;engine=null;set({scope:null,snapshot:null,position:null,edit:null}); },
      publish() {
        if (writing || reading || !engine) return;
        const owner=engine, epoch=generation;reading=true;
        try {
          const scope=owner.context(), view=scope.available?owner.read():null;
          if (owner!==engine || epoch!==generation) return;
          if (!view || !scope.available) { get().cancel();set({scope,snapshot:null,position:null});return; }
          if (get().edit && (!scope.editable || !editOperation?.isCurrent())) get().cancel();
          set({scope,snapshot:view.snapshot,position:view.position});
        } catch(error) { report(error);if(owner===engine) get().disconnect(); }
        finally { reading=false; }
      },
      draft(control,value,composing=false) {
        const owner=engine, scope=get().scope;
        if (writing || reading || !owner || !scope?.editable || !scope.available || value.length>4096
          || !['style-metadata','style-paint'].includes(control.kind)) return;
        const previous=get().edit;
        if (JSON.stringify(previous?.control)!==JSON.stringify(control)) { get().finish();editOperation=operation(owner,owner.context()); }
        if (!editOperation?.isCurrent()) { get().cancel();return; }
        set({edit:{control,draft:value,composing,invalid:!composing && owner.parse(control,value)===null}});
      },
      finish(retainInvalid=false) {
        const owner=engine, edit=get().edit, op=editOperation;
        if (writing || reading || !owner || !edit || edit.composing) return false;
        if (!op?.isCurrent()) { get().cancel();return false; }
        if (owner.parse(edit.control,edit.draft)===null) { if(!retainInvalid)get().cancel();return false; }
        editOperation=null;set({edit:null});writing=true;
        try { return owner.field(edit.control,edit.draft,op); }
        catch(error) { report(error);return false; }
        finally { writing=false;get().publish(); }
      },
      cancel() { editOperation=null;set({edit:null}); },
      command(command) {
        if (writing || reading) return false;
        const owner=engine,epoch=generation;get().finish();
        if(!owner||engine!==owner||generation!==epoch)return false;
        const scope=owner.context();if(!scope.available)return false;
        if(command.kind==='style-close'){get().close();return true;}
        if(!scope.editable)return false;get().cancel();writing=true;
        try { return owner.command(command,operation(owner,scope)); }
        catch(error) { report(error);return false; }
        finally { writing=false;get().publish(); }
      },
      close(restoreFocus=true) {
        if(writing||reading)return;const owner=engine,epoch=generation;get().finish();
        if(engine!==owner||generation!==epoch)return;
        owner?.close(restoreFocus);if(engine===owner&&generation===epoch)get().disconnect();
      },
    };
  });return store;
}
export const colorStyleEditorStore = createColorStyleEditorStore();
