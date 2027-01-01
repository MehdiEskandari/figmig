import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore, type StoreApi } from 'zustand';
import { createInspectorFillDomController, type InspectorFillDomController, type InspectorFillDomView, type InspectorFillHostPorts } from '../inspector-fill/dom-controller';
import { InspectorFillAutocomplete } from '../inspector-fill/components/molecules/InspectorFillAutocomplete';
import { inspectorFillRowUi, type InspectorFillState } from '../inspector-fill/store';
import type { StrokeState } from './store';
import { createStrokeFieldController } from './field-controller';
import { createStrokePointerController } from './pointer-controller';
import { InspectorStroke } from './components/organisms/InspectorStroke';
import { StrokeSettings } from './components/molecules/StrokeSettings';

export function InspectorStrokeHost({ store, paints, ports }: {
  store: StoreApi<StrokeState>; paints: StoreApi<InspectorFillState>; ports: InspectorFillHostPorts;
}) {
  const root = useRef<HTMLDivElement>(null), popup = useRef<HTMLDivElement>(null), settings = useRef<HTMLDivElement>(null);
  const paintController = useRef<InspectorFillDomController | null>(null);
  const [paintView, setPaintView] = useState<InspectorFillDomView | null>(null);
  const [fields, setFields] = useState<ReturnType<typeof createStrokeFieldController> | null>(null);
  const [placement, setPlacement] = useState({ left: 8, top: 8 });
  const state = useStore(store, value => value), paint = useStore(paints, value => value);
  useLayoutEffect(() => {
    const element = root.current;if (!element) return;
    const controller = createInspectorFillDomController({ store: paints, root: element, popup: () => popup.current,
      document: element.ownerDocument, window: element.ownerDocument.defaultView!, ports, onView: setPaintView });
    paintController.current = controller;
    return () => { paintController.current = null;controller.dispose(); };
  }, [paints, ports]);
  useLayoutEffect(() => {
    const token = state.sectionToken, win = root.current?.ownerDocument.defaultView;if (!token || !win) { setFields(null);return; }
    const pointer = createStrokePointerController(store, token, win);
    const controller = createStrokeFieldController(store, token, pointer.begin);setFields(controller);
    return () => { pointer.dispose();controller.dispose(); };
  }, [store, state.sectionToken]);
  useLayoutEffect(() => {
    if (!state.ui.settingsOpen || !state.sectionToken) return;
    const token = state.sectionToken, doc = root.current!.ownerDocument, win = doc.defaultView!;
    const trigger = root.current?.querySelector<HTMLElement>('[aria-label="Stroke settings"]');
    const rect = trigger?.getBoundingClientRect();
    const position = () => setPlacement({ left: Math.max(8, Math.min((rect?.left ?? ports.inspectorBounds().right) - 268, win.innerWidth - 268)),
      top: Math.max(8, Math.min(rect?.top ?? 8, win.innerHeight - 430)) });
    position();
    const outside = (event: PointerEvent) => {
      if (!(event.target as Element).closest?.('[data-inspector-stroke-choice-menu="true"]') && !settings.current?.contains(event.target as Node) && !trigger?.contains(event.target as Node)
        && store.getState().sectionToken === token) store.getState().changeUi(token, { settingsOpen: false, menu: null });
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || store.getState().edit || store.getState().ui.menu || store.getState().sectionToken !== token) return;
      event.preventDefault();event.stopImmediatePropagation();
      if (store.getState().changeUi(token, { settingsOpen: false, menu: null }) && trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
    doc.addEventListener('pointerdown', outside);doc.addEventListener('keydown', escape, true);win.addEventListener('resize', position);
    return () => { doc.removeEventListener('pointerdown', outside);doc.removeEventListener('keydown', escape, true);win.removeEventListener('resize', position); };
  }, [store, ports, state.sectionToken, state.ui.settingsOpen]);
  const ready = !!fields && !!state.sectionToken && !!paint.sectionToken && paintView?.token === paint.sectionToken && !!paintController.current;
  const token = state.sectionToken;
  const command = (value: Parameters<StrokeState['command']>[1]) => { if (token) store.getState().command(token, value); };
  const changeUi = (value: Parameters<StrokeState['changeUi']>[1]) => { if (token) store.getState().changeUi(token, value); };
  return <><div ref={root} data-editor-inspector-stroke-host="react" style={{ display: 'contents' }}>
    {ready && <InspectorStroke snapshot={state.snapshot && { ...state.snapshot, rows: paint.snapshot?.rows || [] }} header={paint.snapshot?.header ?? null} ui={state.ui} edit={state.edit}
      fields={fields!} paints={paintController.current!.callbacks(paint.sectionToken!)} paintUi={inspectorFillRowUi(paint, 'inspector-stroke')}
      command={command} changeUi={changeUi} />}
  </div>{ready && createPortal(<div ref={popup} data-inspector-stroke-portals="true" style={{ display: 'contents' }}>
    {paint.autocomplete && paintView.autocomplete && <InspectorFillAutocomplete catalog={paint.autocomplete} active={paint.activeOption}
      position={paintView.autocomplete} prefix="inspector-stroke" onChoose={index => paintController.current?.chooseOption(paint.sectionToken!, index)} />}
    {state.snapshot?.settings && state.ui.settingsOpen && <div ref={settings} className="design-stroke-settings-popover"
      style={{ ...placement, position: 'fixed', width: 260, zIndex: 1000 }} data-allow-inspector-readonly-interaction="true">
      <StrokeSettings settings={state.snapshot.settings} edit={state.edit} callbacks={fields!} command={command} menu={state.ui.menu} changeMenu={menu => changeUi({ menu })}
        close={() => changeUi({ settingsOpen: false, menu: null })} />
    </div>}
  </div>,document.body)}</>;
}
