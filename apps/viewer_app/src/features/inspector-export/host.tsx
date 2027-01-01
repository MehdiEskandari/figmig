import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useStore, type StoreApi } from 'zustand';
import type { ExportState } from './store';
import type { ExportMenu, ExportPreview } from './types';
import { InspectorExportIcon } from '../../components/atoms/InspectorExportIcon';
import { InspectorExportRow } from '../../components/molecules/InspectorExportRow';
import { InspectorExportMenus } from '../../components/organisms/InspectorExportMenus';

function Preview({ store, token, preview }: { store: StoreApi<ExportState>; token: string; preview: ExportPreview | null }) {
  const carrier = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!carrier.current || !preview?.available) return;
    return store.getState().mountPreview(token, carrier.current) || undefined;
  }, [store, token, preview?.version, preview?.available]);
  return <div className={`design-export-preview-card${preview?.available ? '' : ' is-empty'}`}>
    {preview?.available ? <div ref={carrier} className="design-export-preview-inline-svg" role="img" aria-label="preview of layer to be exported"
      style={{ '--export-preview-width': `${preview.width}px`, '--export-preview-height': `${preview.height}px`, aspectRatio: `${preview.renderWidth} / ${preview.renderHeight}` } as CSSProperties} />
      : <><div className="design-export-preview-empty-title">Preview unavailable</div><div className="design-export-preview-empty-copy">Could not render the export preview yet.</div></>}
  </div>;
}

export function InspectorExportHost({ store }: { store: StoreApi<ExportState> }) {
  const state = useStore(store, value => value), root = useRef<HTMLElement>(null), advanced = useRef<HTMLDivElement>(null), choice = useRef<HTMLDivElement>(null);
  const anchors = useRef<{ token: string; row: HTMLElement; child?: HTMLElement } | null>(null);
  const [placement, setPlacement] = useState<{ advanced: CSSProperties; choice: CSSProperties }>({ advanced: {}, choice: {} });
  const { token, snapshot, menu } = state;
  function close(parent = false, restore = true) {
    if (!token || !store.getState().closeMenu(token, parent) || !restore) return;
    const captured = anchors.current, doc = root.current?.ownerDocument, previous = doc?.activeElement;
    doc?.defaultView?.requestAnimationFrame(() => {
      if (!captured || anchors.current !== captured || store.getState().token !== captured.token || !doc
        || doc.activeElement !== previous && doc.activeElement !== doc.body) return;
      const target = parent ? captured.child : captured.row;
      if (target?.isConnected) target.focus({ preventScroll: true });
    });
  }
  function open(next: ExportMenu, element: HTMLElement) {
    if (!token) return;
    if (menu?.kind === next.kind && menu.index === next.index) { close(['color-profile', 'resampling'].includes(next.kind), false);return; }
    if (['color-profile', 'resampling'].includes(next.kind) && anchors.current?.token === token) anchors.current.child = element;
    else anchors.current = { token, row: element };
    store.getState().openMenu(token, next);
  }
  useLayoutEffect(() => {
    if (!token || !menu || !root.current) return;
    const captured = anchors.current, doc = root.current.ownerDocument, win = doc.defaultView!;
    if (!captured || captured.token !== token || !captured.row.isConnected) { store.getState().closeMenu(token);return; }
    const place = () => {
      const isAdvanced = ['advanced', 'color-profile', 'resampling'].includes(menu.kind);
      const parent = isAdvanced ? store.getState().placeMenu(token, { kind: 'advanced', index: menu.index }, captured.row.getBoundingClientRect()) : null;
      const anchor = ['color-profile', 'resampling'].includes(menu.kind) ? captured.child : captured.row;
      const selected = menu.kind !== 'advanced' && anchor?.isConnected ? store.getState().placeMenu(token, menu, anchor.getBoundingClientRect()) : null;
      setPlacement({ advanced: parent || {}, choice: selected || {} });
    };
    place();
    if (menu.kind !== 'advanced') (choice.current?.querySelector<HTMLElement>('.is-active:not([disabled])') || choice.current)?.focus({ preventScroll: true });
    else if (!captured.child && !advanced.current?.contains(doc.activeElement)) advanced.current?.querySelector<HTMLElement>('input:not([disabled]),button')?.focus({ preventScroll: true });
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!advanced.current?.contains(target) && !choice.current?.contains(target) && !captured.row.contains(target)) store.getState().closeMenu(token);
    };
    const scroll = (event: Event) => { if (!(event.target instanceof Node) || !advanced.current?.contains(event.target) && !choice.current?.contains(event.target)) place(); };
    doc.addEventListener('pointerdown', outside, true);win.addEventListener('resize', place);win.addEventListener('scroll', scroll, true);
    return () => { doc.removeEventListener('pointerdown', outside, true);win.removeEventListener('resize', place);win.removeEventListener('scroll', scroll, true); };
  }, [store, token, menu?.kind, menu?.index]);
  if (!token || !snapshot?.visible) return null;
  const empty = !snapshot.settings.length && !snapshot.mixed;
  const add = <button className={snapshot.page ? 'design-icon-button design-icon-button--ghost' : 'design-fill-header-action'} type="button"
    title="Add export settings" aria-label="Add export settings" data-design-export-add="true" disabled={!snapshot.editable}
    onClick={() => store.getState().command(token, { kind: 'add' })}><InspectorExportIcon name="plus" /></button>;
  const content = <div className="design-export"><div className="design-export-settings">
    {snapshot.mixed ? <div className="design-export-mixed">Click + to replace mixed export settings</div>
      : snapshot.settings.map((setting, index) => <InspectorExportRow key={index} store={store} token={token} index={index} setting={setting}
        editable={snapshot.editable} menu={menu} open={open} />)}
  </div><button className="design-export-cta" type="button" data-design-export-run="true" data-design-readonly-allowed="true" aria-busy={state.running} disabled={state.running}
    onClick={() => { void store.getState().run(token); }}>Export {snapshot.count > 1 ? `${snapshot.count} layers` : snapshot.name}</button>
    {snapshot.count < 2 && <div className="design-export-preview"><button className="design-export-preview-toggle" type="button"
      data-design-export-preview-toggle="true" data-design-readonly-allowed="true" aria-expanded={state.previewOpen} onClick={() => store.getState().togglePreview(token)}>
      <span className="design-export-preview-toggle-caret" aria-hidden="true"><InspectorExportIcon name="caretDown" /></span><span>Preview</span>
    </button>{state.previewOpen && <Preview store={store} token={token} preview={snapshot.preview} />}</div>}
  </div>;
  return <>
    <section ref={root} className={snapshot.page ? 'design-page-section' : `design-section${empty ? ' design-export-section--empty' : ''}`}
      data-inspector-export="react" data-design-section={snapshot.page ? undefined : 'export'} data-design-page-section={snapshot.page ? 'export' : undefined}
      data-open={empty ? 'false' : 'true'} onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
      {snapshot.page ? <><div className="design-page-section-header"><span className="design-page-section-label">Export</span><span className="design-page-section-action">{add}</span></div>
        {!empty && <div className="design-page-export-body">{content}</div>}</>
        : <><div className="design-section-toggle">
          {empty ? <button className="design-section-toggle-button" type="button" aria-expanded="false" aria-controls="design-section-body-export"
            disabled={!snapshot.editable} onClick={() => store.getState().command(token, { kind: 'add' })}><span className="design-section-leading-caret" aria-hidden="true"><InspectorExportIcon name="caretDown" /></span>
            <span className="design-section-heading"><span className="design-section-title">Export</span></span></button>
            : <div className="design-section-toggle-button"><h2 className="design-section-heading"><span className="design-section-title">Export</span></h2></div>}
          <span className="design-section-trailing"><span className="design-section-actions">{add}</span></span>
        </div><div className="design-section-body" id="design-section-body-export">{empty ? <span className="design-export-empty-body" aria-hidden="true" /> : content}</div></>}
    </section>
    {menu && createPortal(<div className="design-flyout-root" data-inspector-export-menus="react"><InspectorExportMenus store={store} token={token} snapshot={snapshot} menu={menu} advancedStyle={placement.advanced}
      choiceStyle={placement.choice} advancedRef={advanced} choiceRef={choice} open={open} close={close}
      choose={value => { if (menu.kind === 'advanced') return;const parent = ['color-profile', 'resampling'].includes(menu.kind);
        if (store.getState().command(token, { kind: menu.kind, index: menu.index, value })) close(parent); }} /></div>, document.body)}
  </>;
}
