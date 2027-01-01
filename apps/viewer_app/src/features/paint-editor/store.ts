import { createStore } from 'zustand/vanilla';
import type { PaintEditorSnapshot, PaintEditorUi } from './presentation-types';
import type { PaintEditorCommand, PaintEditorCompletion, PaintEditorControl, PaintEditorEngine,
  PaintEditorFinish, PaintEditorOperation, PaintEditorRequest, PaintEditorTarget, PaintEditorValue,
  PaintDefinitionEngine, PaintDefinitionRead, PaintDefinitionResult, PaintDefinitionFocus } from './engine-types';

import type { PaintNestedControl, PaintNestedCommand } from './components/nested/types';

export interface PaintEditorEdit {
  readonly control: PaintEditorControl;
  readonly draft: string;
  readonly composing: boolean;
  readonly invalid: boolean;
  readonly pointerId: number | null;
}
export interface PaintEditorState {
  ready: boolean;
  /** A nested slice of this same Zustand owner; it reuses the normal picker
   * interaction protocol against a private native definition draft engine. */
  definitionCustom: PaintEditorState | null;
  definitionToken: string | null;
  definition: PaintDefinitionRead | null;
  definitionFocus: Readonly<{ token: string; sequence: number; target: PaintDefinitionFocus }> | null;
  definitionInput(token: string, control: PaintNestedControl, value: string, composing?: boolean): PaintDefinitionResult;
  definitionFieldKey(token: string, control: PaintNestedControl, event: Readonly<{key:string;shiftKey:boolean;isComposing:boolean}>): PaintDefinitionResult;
  definitionCommand(token: string, command: PaintNestedCommand): PaintDefinitionResult;
  closeDefinition(): void;
  editorToken: string | null;
  snapshot: PaintEditorSnapshot | null;
  nestedSnapshot: PaintEditorSnapshot | null;
  ui: PaintEditorUi;
  edit: PaintEditorEdit | null;
  pending: PaintEditorRequest['kind'] | null;
  connect(engine: PaintEditorEngine): void;
  disconnect(): void;
  open(target: PaintEditorTarget): boolean;
  close(): void;
  publish(): void;
  updateUi(patch: Partial<PaintEditorUi>): boolean;
  selectTab(tab: 'custom' | 'libraries'): boolean;
  begin(control: PaintEditorControl, pointerId?: number): boolean;
  setDraft(value: string, composing?: boolean): boolean;
  setComposing(composing: boolean): void;
  previewPointer(pointerId: number, value: PaintEditorValue): boolean;
  finish(reason: PaintEditorFinish, pointerId?: number): PaintEditorCompletion | null;
  execute(command: PaintEditorCommand, anchor?: HTMLElement): boolean;
  request(request: PaintEditorRequest): Promise<boolean>;
}
type Owner = { engine: PaintEditorEngine; token: string; epoch: number; abort: AbortController };
type DefinitionOwner = { engine: PaintEditorEngine; namespace: PaintDefinitionEngine; token: string };
type Interaction = { owner: Owner; token: string; pointerId: number | null };
/** Shared UI owner. Captured records, validation, history, native preview leases
 * and asynchronous write checkpoints stay behind PaintEditorEngine. No public
 * store value contains those records or a native request/file resource. */
type PaintEditorStoreOptions = { initialUi?: PaintEditorUi; report?: (error: unknown) => void };
function createPaintEditorState({ initialUi = {}, report = (error: unknown) => console.warn('Paint editor operation failed', error) }: PaintEditorStoreOptions,
  set: (patch: Partial<PaintEditorState>) => void, get: () => PaintEditorState): PaintEditorState {
  let engine: PaintEditorEngine | null = null, owner: Owner | null = null, interaction: Interaction | null = null;
  let definitionOwner: DefinitionOwner | null = null, definitionFocusSequence = 0;
  let epoch = 0, busy = false, publishing = false, publishPending = false;
  let pending: { owner: Owner; abort: AbortController } | null = null;
  const defaults = Object.freeze({ ...initialUi });
  return (() => {
    let customState: PaintEditorState | null = null, customOwner: DefinitionOwner | null = null;
    const sameDefinition = (candidate: DefinitionOwner) => definitionOwner === candidate && engine === candidate.engine
      && candidate.engine.definition === candidate.namespace;
    const liveDefinition = (candidate: DefinitionOwner) => sameDefinition(candidate)
      && candidate.namespace.isCurrent(candidate.token) && sameDefinition(candidate);
    function retireCustom() {
      const previous=customState;customState=null;customOwner=null;set({definitionCustom:null});previous?.disconnect();
    }
    function publishCustom(candidate: DefinitionOwner, view: PaintDefinitionRead) {
      if(view.alias?.kind!=='custom'||!candidate.namespace.captureCustom||!candidate.namespace.custom){if(customState)retireCustom();return;}
      if(customOwner!==candidate&&customState)retireCustom();
      if(customState){customState.publish();if(!liveDefinition(candidate))return;if(customState.editorToken)return;retireCustom();}
      const native=candidate.namespace.custom,ticket=candidate.namespace.captureCustom(candidate.token);
      if(!ticket||!liveDefinition(candidate)||candidate.namespace.custom!==native)return;
      customOwner=candidate;
      const patch=(value:Partial<PaintEditorState>)=>{if(customOwner!==candidate||!customState)return;customState={...customState,...value};set({definitionCustom:customState});};
      const initial=createPaintEditorState({initialUi:{tab:'custom',model:'hex'},report},patch,()=>customState||initial);
      customState=initial;set({definitionCustom:customState});customState.connect(native);
      if(customOwner!==candidate||!liveDefinition(candidate))return;
      customState.open({collection:'styleVariableDraft',index:0,captureToken:ticket});
    }
    function retireDefinition(reason: 'close' | 'replace' | 'retire' | 'disconnect') {
      const previous = definitionOwner;definitionOwner = null;retireCustom();
      set({ definitionToken: null, definition: null, definitionFocus: null });
      if (previous) try { previous.namespace.close(previous.token, reason); } catch (error) { report(error); }
    }
    function publishDefinition() {
      const candidate = definitionOwner;if (!candidate) return;
      try {
        if (!liveDefinition(candidate)) { if (definitionOwner === candidate) retireDefinition('retire');return; }
        const view = candidate.namespace.read(candidate.token);
        if (!sameDefinition(candidate)) return;
        if (!view || !liveDefinition(candidate)) { retireDefinition('retire');return; }
        set({ definition: view });publishCustom(candidate, view);
      } catch (error) { if (definitionOwner === candidate) { retireDefinition('retire');report(error); } }
    }
    function definitionAction(token: string, run: (candidate: DefinitionOwner) => PaintDefinitionResult): PaintDefinitionResult {
      return action(() => {
        const candidate = definitionOwner;
        if (!candidate || candidate.token !== token) return { accepted: false };
        try {
          if (!liveDefinition(candidate)) { publish();return { accepted: false }; }
          const result = run(candidate);
          if (!sameDefinition(candidate)) return { accepted: false };
          if (result.accepted && result.closed) { definitionOwner = null;retireCustom();set({ definitionToken: null, definition: null, definitionFocus: null });publish();return result; }
          if (!liveDefinition(candidate)) { publish();return { accepted: false }; }
          if (result.focus) set({ definitionFocus: Object.freeze({ token, sequence: ++definitionFocusSequence, target: result.focus }) });
          publish();return result;
        } catch (error) { if (sameDefinition(candidate)) { retireDefinition('retire');report(error); }return { accepted: false }; }
      }, { accepted: false });
    }
    function same(candidate: Owner) { return owner === candidate && engine === candidate.engine && epoch === candidate.epoch; }
    function live(candidate: Owner) {
      if (!same(candidate) || candidate.abort.signal.aborted) return false;
      try { return candidate.engine.isCurrent(candidate.token) && same(candidate); }
      catch (error) { if (same(candidate)) report(error);return false; }
    }
    function operation(candidate: Owner, signal = candidate.abort.signal, anchor?: HTMLElement): PaintEditorOperation {
      return Object.freeze({ editorToken: candidate.token, signal, ...(anchor ? { anchor } : {}), isCurrent: () => !signal.aborted && live(candidate) });
    }
    function cancelRequest() {
      const previous = pending;pending = null;set({ pending: null });previous?.abort.abort();
    }
    function retire(reason: 'close' | 'replace' | 'retire' | 'disconnect') {
      const previous = owner;owner = null;interaction = null;epoch++;
      set({ editorToken: null, snapshot: null, nestedSnapshot: null, edit: null, ui: defaults, pending: null });
      cancelRequest();previous?.abort.abort();
      if (previous) {
        try { previous.engine.close(previous.token, reason); } catch (error) { report(error); }
      }
    }
    function publishPaint() {
      const candidate = owner;if (!candidate) return;
      if (!live(candidate)) { if (same(candidate)) retire('retire');return; }
      try {
        let ui = get().ui;
        let view = candidate.engine.read(candidate.token, ui);
        if (!same(candidate)) return;
        if (!view || !live(candidate)) { retire('retire');return; }
        let nestedSnapshot: PaintEditorSnapshot | null = null;
        if (Number.isInteger(ui.gradientStopColorOpen) && candidate.engine.readNested) {
          nestedSnapshot = candidate.engine.readNested(candidate.token, ui, ui.gradientStopColorOpen!);
          if (!same(candidate)) return;
          if (!live(candidate)) { retire('retire');return; }
          if (!nestedSnapshot) {
            ui = Object.freeze({ ...ui, gradientStopColorOpen: null });
            view = candidate.engine.read(candidate.token, ui);
            if (!same(candidate)) return;
            if (!view || !live(candidate)) { retire('retire');return; }
          }
        }
        set({ snapshot: view, nestedSnapshot, ui });
      } catch (error) {
        if (same(candidate)) { retire('retire');report(error); }
      }
    }
    function publish() {
      if (busy) { publishPending = true;return; }
      if (publishing) return;
      publishing = true;
      try { publishPaint();publishDefinition(); }
      finally { publishing = false; }
    }
    function action<T>(run: () => T, fallback: T): T {
      if (busy) return fallback;
      busy = true;
      try { return run(); }
      finally { busy = false;if (publishPending) { publishPending = false;publish(); } }
    }
    function finish(reason: PaintEditorFinish, pointerId?: number): PaintEditorCompletion | null {
      const previous = interaction;
      if (!previous || pointerId !== undefined && previous.pointerId !== pointerId) return null;
      const terminalReason = get().edit?.composing ? 'cancel' : reason;
      interaction = null;set({ edit: null });
      let result: PaintEditorCompletion | null = null;
      try {
        // Native terminal must receive cancellation even after scope retirement;
        // its captured ownership decides rollback versus release-only.
        result = previous.owner.engine.finish(previous.owner.token, previous.token, terminalReason, operation(previous.owner));
      } catch (error) { if (same(previous.owner)) report(error); }
      publish();
      return result && same(previous.owner) ? result : null;
    }
    function perform(command: PaintEditorCommand, anchor?: HTMLElement) {
      const candidate = owner;if (!candidate || !live(candidate)) { publish();return false; }
      cancelRequest();
      if (interaction) {
        const completion = finish('blur');
        if (!completion?.accepted || !['committed', 'unchanged'].includes(completion.status) || !live(candidate)) return false;
      }
      try {
        const navigation = candidate.engine.navigation;
        const navigationCommand = command.kind === 'open-definition' || command.kind === 'edit-definition';
        const result = candidate.engine.execute(candidate.token, command,
          operation(candidate, candidate.abort.signal, navigationCommand ? anchor : undefined));
        const accepted = result === true || (typeof result === 'object' && result?.accepted === true);
        if (typeof result === 'object' && result?.closed !== undefined) {
          const collection = get().snapshot?.target.collection;
          const closeLibrary = collection === 'designPencilStrokes' && command.kind === 'library-selection'
            || collection === 'selectionColors' && (command.kind === 'detach-style'
              || command.kind === 'library-selection' && command.entryType === 'style');
          if (!accepted || result.closed !== true || !closeLibrary
            || result.ui || result.definitionToken || result.navigationToken || !live(candidate)) return false;
          // Clear the old owner before native Close republishes the accepted
          // stack. Reentrant publication may open a newer picker; preserve it.
          retire('close');publish();return true;
        }
        if (typeof result === 'object' && result?.navigationToken) {
          const ticket = result.navigationToken;let opened = false;
          try {
            if (!accepted || !navigationCommand || result.definitionToken || !anchor?.isConnected || !navigation
              || !live(candidate) || candidate.engine.navigation !== navigation
              || !navigation.isCurrent(ticket) || !live(candidate) || candidate.engine.navigation !== navigation) return false;
            // Opening is the intentional destination boundary. The native
            // receipt validates the new owner after any synchronous publication.
            opened = navigation.open(ticket, anchor) === true;
            if (opened && same(candidate)) retire('close');
            return opened;
          } finally {
            if (!opened) navigation?.close(ticket);
            publish();
          }
        }
        let adoptedDefinition = false;
        if (accepted && command.kind === 'create-definition' && typeof result === 'object' && result.definitionToken) {
          const namespace = candidate.engine.definition;
          if (namespace && same(candidate) && namespace.isCurrent(result.definitionToken) && same(candidate)) {
            retireDefinition('replace');
            if (same(candidate) && candidate.engine.definition === namespace && namespace.isCurrent(result.definitionToken) && candidate.engine.definition === namespace) {
              definitionOwner = { engine: candidate.engine, namespace, token: result.definitionToken };
              set({ definitionToken: result.definitionToken, definitionFocus: Object.freeze({ token: result.definitionToken,
                sequence: ++definitionFocusSequence, target: { kind: 'field' as const, control: { kind: 'definition-metadata' as const, field: 'name' as const } } }) });
              adoptedDefinition = true;
            } else namespace.close(result.definitionToken, 'retire');
          } else namespace?.close(result.definitionToken, 'retire');
        }
        if (accepted && live(candidate) && typeof result === 'object' && result.ui) {
          set({ ui: Object.freeze({ ...get().ui, ...result.ui }) });
        }
        publish();return accepted && (adoptedDefinition || live(candidate));
      } catch (error) { if (same(candidate)) report(error);publish();return false; }
    }
    return {
      ready: false, definitionCustom: null, definitionToken: null, definition: null, definitionFocus: null,
      definitionInput(token, control, value, composing = false) { return definitionAction(token, candidate => candidate.namespace.input(token, Object.freeze({ ...control }), value, { composing })); },
      definitionFieldKey(token, control, event) { return definitionAction(token, candidate => candidate.namespace.fieldKey(token, Object.freeze({ ...control }), Object.freeze({ ...event }))); },
      definitionCommand(token, command) { return definitionAction(token, candidate => candidate.namespace.command(token, Object.freeze({ ...command }))); },
      closeDefinition() { retireDefinition('close'); },
      editorToken: null, snapshot: null, nestedSnapshot: null, ui: defaults, edit: null, pending: null,
      connect(next) {
        if (engine === next) { publish();return; }
        retireDefinition('disconnect');retire('disconnect');engine = next;set({ ready: true });
      },
      disconnect() { retireDefinition('disconnect');retire('disconnect');engine = null;set({ ready: false }); },
      open(target) { const opened = action(() => {
        const host = engine;if (!host) return false;
        retireDefinition('replace');retire('replace');const generation = epoch;
        let token: string | null;
        try { token = host.open(Object.freeze({ ...target })); } catch (error) { if (engine === host) report(error);return false; }
        if (!token) return false;
        if (engine !== host || generation !== epoch) {
          try { host.close(token, 'retire'); } catch (error) { report(error); }
          return false;
        }
        const candidate: Owner = { engine: host, token, epoch, abort: new AbortController() };
        owner = candidate;
        if (!live(candidate)) { retire('retire');return false; }
        let ui = defaults;
        try { ui = Object.freeze({ ...defaults, ...host.initialUi?.(token) }); }
        catch (error) { if (same(candidate)) { retire('retire');report(error); }return false; }
        if (!live(candidate)) { if (same(candidate)) retire('retire');return false; }
        set({ editorToken: token, ui });publish();return true;
      }, false);return opened && !!owner && live(owner) && !!get().snapshot; },
      close() { retire('close'); },
      publish,
      updateUi(patch) {
        const candidate = owner;if (!candidate || !live(candidate)) { publish();return false; }
        // Draw's tab transition changes its native paint type. All tab entrances
        // must therefore use selectTab(), never a UI-only patch.
        if (patch.tab !== undefined && patch.tab !== get().ui.tab) return false;
        set({ ui: Object.freeze({ ...get().ui, ...patch }) });publish();return live(candidate);
      },
      selectTab(tab) { return action(() => {
        if (!perform({ kind: 'select-tab', tab })) return false;
        set({ ui: Object.freeze({ ...get().ui, tab }) });publish();return true;
      }, false); },
      begin(control, pointerId) { return action(() => {
        const candidate = owner;if (!candidate || !live(candidate)) { publish();return false; }
        cancelRequest();
        if (interaction) {
          const completion = finish('blur');
          if (!completion?.accepted || !['committed', 'unchanged'].includes(completion.status) || !live(candidate)) return false;
        }
        try {
          const started = candidate.engine.begin(candidate.token, Object.freeze({ ...control }), pointerId === undefined ? 'field' : 'pointer', operation(candidate));
        if (!started) { publish();return false; }
          if (!live(candidate)) {
            candidate.engine.finish(candidate.token, started.token, 'cancel', operation(candidate));publish();return false;
          }
          interaction = { owner: candidate, token: started.token, pointerId: pointerId ?? null };
          set({ edit: Object.freeze({ control: Object.freeze({ ...control }), draft: started.value, composing: false, invalid: false, pointerId: pointerId ?? null }) });
          return true;
        } catch (error) { if (same(candidate)) report(error);publish();return false; }
      }, false); },
      setDraft(value, composing = false) { return action(() => {
        const session = interaction, edit = get().edit;
        if (!session || !edit || session.pointerId !== null || !live(session.owner)) { publish();return false; }
        set({ edit: Object.freeze({ ...edit, draft: value, composing }) });
        if (composing) return true;
        try {
          const result = session.owner.engine.preview(session.owner.token, session.token, value, operation(session.owner));
          if (interaction !== session || !live(session.owner)) { publish();return false; }
          const accepted = result.valid && result.accepted;
          set({ edit: Object.freeze({ ...get().edit!, invalid: !result.valid,
            ...(accepted && result.control ? { control: Object.freeze({ ...result.control }) } : {}) }),
            ...(accepted && result.ui ? { ui: Object.freeze({ ...get().ui, ...result.ui }) } : {}) });
          publish();return accepted;
        } catch (error) { if (same(session.owner)) report(error);finish('cancel');return false; }
      }, false); },
      setComposing(composing) { const edit = get().edit;if (edit && edit.pointerId === null) set({ edit: Object.freeze({ ...edit, composing }) }); },
      previewPointer(pointerId, value) { return action(() => {
        const session = interaction;
        if (!session || session.pointerId !== pointerId || !live(session.owner)) { publish();return false; }
        try {
          const result = session.owner.engine.preview(session.owner.token, session.token, value, operation(session.owner));
          const accepted = result.valid && result.accepted && interaction === session && live(session.owner);
          if (accepted) set({
            ...(result.ui ? { ui: Object.freeze({ ...get().ui, ...result.ui }) } : {}),
            ...(result.control && get().edit ? { edit: Object.freeze({ ...get().edit!, control: Object.freeze({ ...result.control }) }) } : {}),
          });
          publish();return accepted;
        } catch (error) { if (same(session.owner)) report(error);finish('pointer-cancel', pointerId);return false; }
      }, false); },
      finish(reason, pointerId) { return action(() => finish(reason, pointerId), null); },
      execute(command, anchor) { return action(() => perform(command, anchor), false); },
      async request(request) {
        const candidate = owner;
        if (busy || !candidate || !live(candidate)) { publish();return false; }
        if (interaction) {
          const completion = action(() => finish('blur'), null);
          if (!completion?.accepted || !['committed', 'unchanged'].includes(completion.status) || !live(candidate)) return false;
        }
        cancelRequest();const job = { owner: candidate, abort: new AbortController() };pending = job;
        set({ pending: request.kind });
        try {
          const accepted = await candidate.engine.request(candidate.token, request, operation(candidate, job.abort.signal));
          return pending === job && !job.abort.signal.aborted && live(candidate) && accepted === true;
        } catch (error) { if (pending === job && live(candidate) && !job.abort.signal.aborted) report(error);return false; }
        finally { if (pending === job) { pending = null;set({ pending: null });publish(); } }
      },
    };
  })();
}
export function createPaintEditorStore(options: PaintEditorStoreOptions = {}) {
  return createStore<PaintEditorState>()((set,get)=>createPaintEditorState(options,set,get));
}
