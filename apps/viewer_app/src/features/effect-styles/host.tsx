import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useStore, type StoreApi } from 'zustand';
import type { EffectStylesState } from './store';
import { EffectStyleCatalog } from '../../components/molecules/EffectStyleCatalog';
import { EffectStyleForm } from '../../components/organisms/EffectStyleForm';
import { InspectorEffectsIcon } from '../../components/atoms/InspectorEffectsIcon';
import { PaintEditorIcon } from '../paint-editor/components/atoms/PaintEditorIcon';
import { EffectStyleIcon } from '../../components/atoms/EffectStyleIcon';

export interface EffectStylesHostPorts { anchor(): HTMLElement | null; openSettings(index: number, anchor: HTMLElement): void; openShader(index: number, anchor: HTMLElement): void; closeSettings(): void; ownsChild(element: Element, index: number): boolean; library(): void }
export function EffectStylesHost({ store, ports }: { store: StoreApi<EffectStylesState>; ports: EffectStylesHostPorts }) {
  const state = useStore(store, value => value), picker = useRef<HTMLDivElement>(null), form = useRef<HTMLDivElement>(null), returnTo = useRef<HTMLElement | null>(null);
  const [positions, setPositions] = useState<{ picker: CSSProperties; form: CSSProperties }>({ picker: {}, form: {} });
  const pendingChild = useRef<{ token: string; index: number; shader: boolean } | null>(null);
  useLayoutEffect(() => {
    const pending = pendingChild.current;if (!pending) return;pendingChild.current = null;
    if (pending.token !== state.token || pending.index !== state.childIndex) return;
    const anchor = form.current?.querySelector<HTMLElement>(`[data-design-menu-trigger="effect-settings-${pending.index}"]`);
    if (anchor) (pending.shader ? ports.openShader : ports.openSettings)(pending.index, anchor);
  }, [state.token, state.childIndex, state.snapshot, ports]);
  function closeForm() { ports.closeSettings();const target = returnTo.current;store.getState().closeForm();target?.isConnected && target.focus({ preventScroll: true }); }
  function close() { ports.closeSettings();store.getState().close();const anchor = ports.anchor();if (anchor?.isConnected) anchor.focus({ preventScroll: true }); }
  useLayoutEffect(() => {
    if (!state.token) return;const anchor = ports.anchor();if (!anchor?.isConnected) { store.getState().close();return; }
    const doc = anchor.ownerDocument, win = doc.defaultView!;
    const place = () => {
      const position = store.getState().place('picker', anchor.getBoundingClientRect());
      const rectangle = picker.current?.getBoundingClientRect(), formState = store.getState().form;
      setPositions({ picker: position || {}, form: rectangle && formState ? store.getState().place(formState.kind, rectangle) || {} : {} });
    };
    place();picker.current?.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true });
    const outside = (event: PointerEvent) => { const target = event.target as Element, index = store.getState().childIndex;
      if (!picker.current?.contains(target) && !form.current?.contains(target) && !anchor.contains(target)
        && !(index !== null && ports.ownsChild(target, index))) { ports.closeSettings();store.getState().close(); }
    };
    doc.addEventListener('pointerdown', outside, true);win.addEventListener('resize', place);
    return () => { doc.removeEventListener('pointerdown', outside, true);win.removeEventListener('resize', place); };
  }, [state.token, store, ports]);
  useLayoutEffect(() => {
    if (!state.token || !state.form || !picker.current) return;
    setPositions(previous => ({ ...previous, form: store.getState().place(state.form!.kind, picker.current!.getBoundingClientRect()) || {} }));
    if (state.form.kind === 'create' && state.form.addOpen) form.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
  }, [state.token, state.form?.kind, state.form?.kind === 'create' && state.form.expanded, state.form?.kind === 'create' && state.form.addOpen, state.snapshot?.rows.length, state.snapshot?.editor?.rows.length, store]);
  const formKind = state.form?.kind, formId = state.form?.kind === 'edit' ? state.form.styleId : null;
  useLayoutEffect(() => { if (formKind) { const input = form.current?.querySelector<HTMLInputElement>('input[aria-label="Name"]');input?.focus({ preventScroll: true });if (formKind === 'edit') input?.select(); } }, [formKind, formId]);
  if (!state.token || !state.snapshot) return null;
  const snapshot = state.snapshot;
  return createPortal(<div className="design-flyout-root" data-effect-styles-host="react" onClick={event => event.stopPropagation()} onPointerDown={event => event.stopPropagation()}
    onInput={event => event.stopPropagation()} onChange={event => event.stopPropagation()} onFocus={event => event.stopPropagation()} onBlur={event => event.stopPropagation()}
    onKeyDown={event => {
      event.stopPropagation();if (event.nativeEvent.isComposing) return;
      if (event.key === 'Escape') { event.preventDefault();const activeForm = store.getState().form;
        if (activeForm?.kind === 'create' && activeForm.addOpen) store.getState().addMenu();else if (activeForm) closeForm();else close();return;
      }
      if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key) || (event.target as HTMLElement).matches('input,textarea')) return;
      const container = (event.target as HTMLElement).closest('[role="menu"]') || picker.current;
      const buttons = [...(container?.querySelectorAll<HTMLButtonElement>('button:not([disabled])') || [])];if (!buttons.length) return;
      const index = buttons.indexOf(event.target as HTMLButtonElement), next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (event.key === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length;
      event.preventDefault();buttons[next]?.focus({ preventScroll: true });
    }}>
    <div ref={picker} className="design-flyout-popover design-dialog-popover design-text-styles-popover design-effect-styles-popover" style={positions.picker} role="dialog" aria-label="Effect styles">
      <div className="design-popover-header"><h2 className="design-popover-title">Effect styles</h2><div className="design-popover-header-actions">
        <button className="design-icon-button design-icon-button--ghost" type="button" aria-label="Team library" title="Team library" onClick={ports.library}><EffectStyleIcon name="teamLibrary" /></button>
        <button className="design-icon-button design-icon-button--ghost" type="button" aria-label="Create style" title="Create style" disabled={!snapshot.canCreate} data-design-style-picker-action="create-effect-style"
          onClick={event => { returnTo.current = event.currentTarget;ports.closeSettings();store.getState().create(); }}><InspectorEffectsIcon name="plus" /></button>
        <button className="design-icon-button design-icon-button--ghost" type="button" aria-label="Close" title="Close" onClick={close}><InspectorEffectsIcon name="close" /></button>
      </div></div><div className="design-popover-body design-popover-body--tight">
        <div className={`design-text-styles-search${state.search ? ' is-populated' : ''}`}><span className="design-text-styles-search-icon" aria-hidden="true"><PaintEditorIcon name="search" /></span>
          <input type="search" role="searchbox" aria-label="Search" placeholder="Search" value={state.search} data-design-effect-style-search autoComplete="off" spellCheck={false} onChange={event => store.getState().query(event.currentTarget.value)} />
          <button className="design-text-styles-search-clear" type="button" tabIndex={-1} aria-label="Clear search" onClick={() => { store.getState().query('');picker.current?.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true }); }}><EffectStyleIcon name="clearSearch" /></button>
        </div><EffectStyleCatalog rows={snapshot.styles} query={state.search} editable={snapshot.editable} apply={styleId => { ports.closeSettings();store.getState().command({ kind: 'apply', styleId }); }}
          edit={(styleId, anchor) => { returnTo.current = anchor;ports.closeSettings();store.getState().edit(styleId); }} />
      </div>
    </div>
    {state.form && <EffectStyleForm store={store} form={state.form} snapshot={snapshot} style={positions.form} formRef={form} close={closeForm}
      added={(index, shader) => { const token = store.getState().token;if (token && store.getState().armChild(index)) pendingChild.current = { token, index, shader }; }}
      settings={(index, anchor) => { if (store.getState().armChild(index)) ports.openSettings(index, anchor); }} />}
  </div>, document.body);
}
