import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { useStore, type StoreApi } from 'zustand';
import type { GuidesState } from '../../features/inspector-guides/store';
import { InspectorGuideIcon } from '../atoms/InspectorGuideIcon';
import { InspectorGuideVariableField } from '../molecules/InspectorGuideVariableField';

const errors = { name: 'Enter a variable name.', duplicate: 'A variable with that name already exists in this collection.',
  value: 'Enter a valid number.', collection: 'Choose a writable collection.',
  retired: 'The original selection is no longer available.', binding: 'This guide’s variable binding cannot be changed.' };

export function InspectorGuideVariableCreate({ store, token, anchor }: {
  store: StoreApi<GuidesState>; token: string; anchor: HTMLElement | null;
}) {
  const form = useStore(store, value => value.variableCreation), root = useRef<HTMLElement>(null);
  const [style, setStyle] = useState<CSSProperties>({});
  const id = form?.id;
  const current = () => store.getState().token === token && store.getState().variableCreation?.id === id;
  const focusCollection = () => {
    if (current()) root.current?.querySelector<HTMLElement>('[data-variable-binding-create-collection-toggle]')?.focus({ preventScroll: true });
  };
  function close() {
    if (!id || !store.getState().closeVariableCreation(token, id)) return;
    if (store.getState().token === token && !store.getState().variableCreation && anchor?.isConnected) anchor.focus({ preventScroll: true });
  }
  function commit() {
    if (!id || store.getState().commitVariableCreation(token, id)) return;
    const error = store.getState().variableCreation?.error;
    const target = error === 'value' ? 'value' : error === 'collection' ? 'collection-toggle' : 'name';
    const input = root.current?.querySelector<HTMLInputElement>(`[data-variable-binding-create-${target}]`);
    input?.focus({ preventScroll: true });input?.select?.();
  }
  useLayoutEffect(() => {
    if (!id) return;
    const rect = anchor?.closest('.design-layout-guide-variable-menu')?.getBoundingClientRect() || anchor?.getBoundingClientRect();
    const place = () => setStyle({ left: Math.max(0, Math.min(innerWidth - 304, Math.round((rect?.left || innerWidth - 216) - 304))),
      top: Math.max(0, Math.min(innerHeight - 204, Math.round(rect?.top || 8))) });
    place();
    const input = root.current?.querySelector<HTMLInputElement>('[data-variable-binding-create-name]');
    input?.focus({ preventScroll: true });input?.select();
    const outside = (event: PointerEvent) => {
      if (root.current?.contains(event.target as Node) || anchor?.contains(event.target as Node)) return;
      close();
    };
    document.addEventListener('pointerdown', outside, true);window.addEventListener('resize', place);
    return () => { document.removeEventListener('pointerdown', outside, true);window.removeEventListener('resize', place); };
  }, [token, id, anchor]);
  useLayoutEffect(() => {
    if (form?.menuOpen) root.current?.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')?.focus({ preventScroll: true });
  }, [id, form?.menuOpen]);
  if (!form) return null;
  const collection = form.collections.find(row => row.id === form.collectionId);
  function keyDown(event: KeyboardEvent<HTMLElement>) {
    event.stopPropagation();
    if (!form || event.nativeEvent.isComposing || form.composing) return;
    const target = event.target as HTMLElement;
    if (event.key === 'Escape') {
      event.preventDefault();
      if (form.menuOpen) { store.getState().variableCollectionMenu(token, form.id, false);focusCollection(); }else close();
      return;
    }
    const option = target.closest('[role="option"]'), combo = target.closest('[data-variable-binding-create-collection-toggle]');
    if (form.menuOpen && option) {
      const rows = [...(root.current?.querySelectorAll<HTMLElement>('[role="option"]') || [])], index = rows.indexOf(option as HTMLElement);
      if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        event.preventDefault();const next = event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1
          : (index + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
        rows[next]?.focus({ preventScroll: true });return;
      }
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();store.getState().variableInput(token, form.id, 'collectionId', (option as HTMLElement).dataset.variableBindingCreateCollection || '');focusCollection();return;
      }
    }
    if (combo && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault();store.getState().variableCollectionMenu(token, form.id, true);return;
    }
    if (event.key === 'Tab') {
      event.preventDefault();if (form.menuOpen) store.getState().variableCollectionMenu(token, form.id, false);
      const controls = [...(root.current?.querySelectorAll<HTMLElement>('[role="combobox"],input,button[data-variable-binding-create-submit],button[data-variable-binding-create-close]') || [])]
        .filter(control => !control.hasAttribute('disabled'));
      const index = controls.indexOf(target), next = (index + (event.shiftKey ? -1 : 1) + controls.length) % controls.length;
      controls[next]?.focus({ preventScroll: true });return;
    }
    if (event.key === 'Enter' && target.tagName === 'INPUT') { event.preventDefault();commit(); }
  }
  return <section ref={root} className="design-style-variable-create-dialog is-variable design-variable-binding-create-dialog" style={style}
    role="dialog" aria-label="Variable" data-guide-variable-create="react" data-design-menu-popover="variable-binding-create" onKeyDown={keyDown}>
    <div className="design-variable-binding-create-surface"><div className="design-style-variable-create-head"><h2 className="design-variable-binding-create-title">Variable</h2></div>
      <div className="design-style-variable-create-variable-form"><div className="design-style-variable-create-variable-rows">
        <div className="design-variable-binding-create-row"><span>Collection</span><div className="design-variable-binding-create-control" role="group" aria-label="Collection">
          <button type="button" role="combobox" aria-label="Collection" aria-haspopup="listbox" aria-expanded={form.menuOpen} data-variable-binding-create-collection-toggle="true"
            onClick={() => store.getState().variableCollectionMenu(token, form.id, !form.menuOpen)}><span>{collection?.name || 'Choose collection'}</span><InspectorGuideIcon name="caretDown" /></button>
        </div></div>
        <InspectorGuideVariableField store={store} token={token} form={form} field="name" label="Name" />
        <InspectorGuideVariableField store={store} token={token} form={form} field="value" label="Value" />
      </div>
      {form.menuOpen && <div className="design-style-variable-create-collection-menu" role="listbox" aria-label="Collection options">
        {form.collections.map(row => <button key={row.id} type="button" role="option" aria-selected={row.id === form.collectionId}
          tabIndex={row.id === form.collectionId ? 0 : -1} data-variable-binding-create-collection={row.id}
          onClick={() => { store.getState().variableInput(token, form.id, 'collectionId', row.id);focusCollection(); }}>
          <span className={`design-style-variable-create-check${row.id === form.collectionId ? ' is-visible' : ''}`}><InspectorGuideIcon name="checkSmall" /></span><span>{row.name}</span>
        </button>)}
      </div>}
      <div className="design-style-variable-create-footer"><button type="button" data-tooltip="Invalid variable name" disabled={!form.name.trim() || form.composing}
        aria-disabled={!form.name.trim() || form.composing} data-variable-binding-create-submit="true" onClick={commit}>Create variable</button></div>
      <div className="design-variable-binding-create-validation-tooltip" aria-hidden="true">Invalid variable name</div>
      {form.error && <span role="alert" style={{ position: 'absolute', left: 0, width: 304, boxSizing: 'border-box',
        ...(Number(style.top) >= 64 ? { bottom: 'calc(100% + 4px)' } : { top: 'calc(100% + 4px)' }),
        padding: 8, borderRadius: 8, background: 'var(--ui-surface, #2c2c2c)', color: 'var(--ui-text, #fff)',
        fontSize: 11, lineHeight: '16px', boxShadow: 'var(--ui-elevation-400, 0 2px 5px rgba(0,0,0,.35))' }}>{errors[form.error]}</span>}
      </div><button className="design-style-variable-create-close" type="button" aria-label="Close" data-variable-binding-create-close="true" onClick={close}><InspectorGuideIcon name="close" /></button>
    </div>
  </section>;
}
