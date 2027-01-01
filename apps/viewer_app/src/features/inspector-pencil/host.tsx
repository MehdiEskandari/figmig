import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore, type StoreApi } from 'zustand';
import type { PencilState } from './store';
import type { StrokeEdit } from '../inspector-stroke/store';
import type { StrokeFieldCallbacks } from '../inspector-stroke/components/atoms/StrokeField';
import { PencilSettings } from './components/organisms/PencilSettings';
import { InspectorPencil } from './components/organisms/InspectorPencil';
import { samePencilField } from './components/atoms/PencilField';

export function InspectorPencilHost({ store }: { store: StoreApi<PencilState> }) {
  const state = useStore(store, value => value), root = useRef<HTMLDivElement>(null), settings = useRef<HTMLDivElement>(null);
  const [placement, setPlacement] = useState({ left: 8, top: 8 });
  const drag = useRef<{ pointerId: number; target: HTMLElement; startX: number; startY: number; left: number; top: number; width: number; height: number } | null>(null);
  const token = state.token;
  useLayoutEffect(() => {
    if (!token || !state.ui.settingsOpen || !root.current) return;
    const doc = root.current.ownerDocument, win = doc.defaultView!, trigger = root.current.querySelector<HTMLElement>('[aria-label="Advanced stroke settings"]');
    const position = () => {
      const rect = trigger?.getBoundingClientRect();
      const inspectorLeft = doc.getElementById('inspector-body')?.getBoundingClientRect().left ?? rect?.left ?? win.innerWidth;
      const saved = store.getState().popoverPosition;
      setPlacement({ left: Math.max(12, Math.min(saved?.left ?? inspectorLeft - 240, win.innerWidth - 252)),
        top: Math.max(12, Math.min(saved?.top ?? (rect?.top ?? 160) - 148, win.innerHeight - 365)) });
    };
    const endDrag = (event?: PointerEvent) => {
      const current = drag.current;if (!current || event && event.pointerId !== current.pointerId) return;
      drag.current = null;
      try { if (current.target.hasPointerCapture(current.pointerId)) current.target.releasePointerCapture(current.pointerId); } catch {}
    };
    const move = (event: PointerEvent) => {
      const current = drag.current;if (!current || event.pointerId !== current.pointerId) return;
      const next = { left: Math.max(12, Math.min(current.left + event.clientX - current.startX, win.innerWidth - current.width - 12)),
        top: Math.max(12, Math.min(current.top + event.clientY - current.startY, win.innerHeight - current.height - 12)) };
      if (store.getState().movePopover(token, next)) { setPlacement(next);event.preventDefault(); } else endDrag();
    };
    const blur = () => endDrag();
    const close = (restore = false) => {
      if (store.getState().token === token && store.getState().changeUi(token, { settingsOpen: false, menu: null }) && restore && trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
    const outside = (event: PointerEvent) => {
      if (!(event.target as Element).closest?.('[data-inspector-stroke-choice-menu="true"]') && !settings.current?.contains(event.target as Node) && !trigger?.contains(event.target as Node)) close();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || store.getState().edit || store.getState().ui.menu || store.getState().token !== token) return;
      event.preventDefault();event.stopImmediatePropagation();close(true);
    };
    position();doc.addEventListener('pointerdown', outside);doc.addEventListener('keydown', escape, true);win.addEventListener('resize', position);
    doc.addEventListener('pointermove', move);doc.addEventListener('pointerup', endDrag);doc.addEventListener('pointercancel', endDrag);doc.addEventListener('lostpointercapture', endDrag);win.addEventListener('blur', blur);
    return () => {
      endDrag();doc.removeEventListener('pointerdown', outside);doc.removeEventListener('keydown', escape, true);win.removeEventListener('resize', position);
      doc.removeEventListener('pointermove', move);doc.removeEventListener('pointerup', endDrag);doc.removeEventListener('pointercancel', endDrag);doc.removeEventListener('lostpointercapture', endDrag);win.removeEventListener('blur', blur);
    };
  }, [store, token, state.ui.settingsOpen]);
  const edit = state.edit;
  const settingEdit: StrokeEdit | null = edit?.target.kind === 'setting' ? { ...edit, field: edit.target.field, kind: 'field' } : null;
  const callbacks: StrokeFieldCallbacks = {
    scrub: () => false,
    field(field, event) {
      if (!token) return false;
      const target = { kind: 'setting' as const, field }, current = store.getState().edit;
      const id = current && samePencilField(current.target, target) ? current.id : null;
      if (event.kind === 'focus') return store.getState().begin(token, target) !== null;
      if (event.kind === 'blur') { if (id !== null) store.getState().finish(token, id, 'blur');return; }
      if (event.kind === 'key') {
        if (!['Enter', 'Escape'].includes(event.event.key)) return false;
        if (id !== null) {
          const result = store.getState().finish(token, id, event.event.key === 'Enter' ? 'enter' : 'escape');
          if (result?.accepted) event.event.currentTarget.blur();
        }
        return true;
      }
      if (!('value' in event)) return false;
      const session = id ?? store.getState().begin(token, target);
      return session !== null && store.getState().input(token, session, event.value, event.kind === 'composition-start' || event.kind === 'input' && event.composing);
    },
  };
  return <><div ref={root} style={{ display: 'contents' }}><InspectorPencil store={store} state={state} /></div>
    {token && state.snapshot && state.ui.settingsOpen && createPortal(<div ref={settings} className={`design-flyout-popover design-stroke-settings-popover design-stroke-settings-popover--${state.snapshot.settings.mode.toLowerCase()}${state.snapshot.settings.mode === 'BRUSH' ? state.snapshot.settings.fields.length ? ' design-stroke-settings-popover--brush-scatter' : ' design-stroke-settings-popover--brush-stretch' : ''}`}
      data-editor-inspector-pencil-settings="react" data-allow-inspector-readonly-interaction="true" style={{ ...placement, position: 'fixed', width: 240, zIndex: 1000 }}>
      <PencilSettings settings={state.snapshot.settings} edit={settingEdit} callbacks={callbacks}
        dragHeader={event => {
          if (event.button !== 0 || event.target instanceof Element && event.target.closest('button, input, [role="combobox"]') || store.getState().token !== token) return;
          const rect = settings.current?.getBoundingClientRect();if (!rect) return;
          drag.current = { pointerId: event.pointerId, target: event.currentTarget, startX: event.clientX, startY: event.clientY,
            left: rect.left, top: rect.top, width: rect.width, height: rect.height };
          try { event.currentTarget.setPointerCapture(event.pointerId); } catch { drag.current = null;return; }
          event.preventDefault();event.stopPropagation();
        }}
        command={command => store.getState().command(token, command)} menu={state.ui.menu}
        changeMenu={menu => store.getState().changeUi(token, { menu })} close={() => {
          if (store.getState().changeUi(token, { settingsOpen: false, menu: null })) root.current?.querySelector<HTMLElement>('[aria-label="Advanced stroke settings"]')?.focus({ preventScroll: true });
        }} />
    </div>, document.body)}
  </>;
}
