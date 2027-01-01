import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useStore, type StoreApi } from 'zustand';
import type { PageState } from './store';
import type { PageMenu } from './types';
import { InspectorAppearanceIcon } from '../../components/atoms/InspectorAppearanceIcon';
import { InspectorPageBackground } from '../../components/molecules/InspectorPageBackground';
import { InspectorPageModeRows } from '../../components/molecules/InspectorPageModeRows';
import { InspectorPageVariableMenus } from '../../components/organisms/InspectorPageVariableMenus';
import { InspectorPageStyles } from '../../components/organisms/InspectorPageStyles';
import { InspectorPageAgentsCallout } from '../../components/molecules/InspectorPageAgentsCallout';
import { isolateInspectorButtonKey } from '../inspector-frame/policy';

export function InspectorPageHost({ store }: { store: StoreApi<PageState> }) {
  const state = useStore(store, value => value), root = useRef<HTMLElement>(null);
  const main = useRef<HTMLDivElement>(null), modes = useRef<HTMLDivElement>(null);
  const anchor = useRef<{ token: string; element: HTMLElement; rect: DOMRect } | null>(null);
  const returningCollection = useRef('');
  const [placement, setPlacement] = useState<{ main: CSSProperties; modes: CSSProperties }>({ main: {}, modes: {} });
  const token = state.token, snapshot = state.snapshot, menu = state.menu;
  function close(restore = false) {
    if (!token || !store.getState().closeMenu(token) || !restore) return;
    const captured = anchor.current, doc = root.current?.ownerDocument, previous = doc?.activeElement;
    doc?.defaultView?.requestAnimationFrame(() => {
      if (!captured || captured !== anchor.current || store.getState().token !== captured.token || store.getState().menu || !doc) return;
      if (doc.activeElement !== previous && doc.activeElement !== doc.body) return;
      (captured.element.isConnected ? captured.element : root.current?.querySelector<HTMLElement>('[data-testid="applyModeButton"]'))?.focus({ preventScroll: true });
    });
  }
  const catalogKey = JSON.stringify([snapshot?.collections, snapshot?.availableCollectionIds]);
  useLayoutEffect(() => {
    if (!token || !menu || !snapshot || !root.current) return;
    const captured = anchor.current, doc = root.current.ownerDocument, win = doc.defaultView!;
    if (!captured || captured.token !== token) { store.getState().closeMenu(token);return; }
    const place = () => {
      const rect = captured.element.isConnected ? captured.element.getBoundingClientRect() : captured.rect;
      const height = 16 + (snapshot.availableCollectionIds.length + 1) * 24;
      const right = Math.max(8, Math.round(win.innerWidth - rect.right - 57));
      const top = Math.max(8, Math.min(win.innerHeight - height - 8, Math.round(rect.bottom + 5)));
      const collection = menu.kind === 'modes' ? snapshot.collections.find(entry => entry.id === menu.collectionId) : null;
      const width = menu.kind === 'modes' && menu.fromMain ? 216 : 130, modeHeight = 81 + (collection?.modes.length || 0) * 24;
      const activeIndex = Math.max(0, collection?.modes.findIndex(mode => mode.id === collection.modeId) ?? 0);
      setPlacement({ main: { right, top, height }, modes: { width, height: modeHeight,
        left: menu.kind === 'modes' && menu.fromMain ? Math.round(win.innerWidth - right - 279.5 - width - 4)
          : Math.max(8, Math.min(Math.round(rect.right + 8 - width), win.innerWidth - width - 8)),
        top: menu.kind === 'modes' && menu.fromMain ? Math.round(rect.bottom + 29)
          : Math.max(8, Math.min(Math.round(rect.top - (73 + activeIndex * 24)), win.innerHeight - modeHeight - 8)) } });
    };
    place();
    const selected = returningCollection.current;
    const focus = menu.kind === 'modes' ? modes.current?.querySelector<HTMLElement>('.is-selected')
      : Array.from(main.current?.querySelectorAll<HTMLElement>('[data-design-page-variable-collection]') || [])
        .find(element => !selected || element.dataset.designPageVariableCollection === selected);
    focus?.focus({ preventScroll: true });returningCollection.current = '';
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!main.current?.contains(target) && !modes.current?.contains(target) && !captured.element.contains(target)) store.getState().closeMenu(token);
    };
    doc.addEventListener('pointerdown', outside, true);win.addEventListener('resize', place);
    return () => { doc.removeEventListener('pointerdown', outside, true);win.removeEventListener('resize', place); };
  }, [store, token, menu, catalogKey]);
  if (!token || !snapshot?.visible) return null;
  const open = (next: PageMenu, element: HTMLElement) => {
    if (menu && (menu.kind === 'collections' && next.kind === 'collections'
      || menu.kind === 'modes' && next.kind === 'modes' && menu.collectionId === next.collectionId)) { close();return; }
    anchor.current = { token, element, rect: element.getBoundingClientRect() };
    store.getState().openMenu(token, next);
  };
  return <>
    <section ref={root} className="design-page-section" data-design-page-section="page" data-inspector-page="react">
      <div className="design-page-section-header"><span className="design-page-section-label">Page</span>
        <span className="design-page-section-action"><button className="design-icon-button design-icon-button--ghost" type="button"
          title="Apply variable mode" aria-label="Apply variable mode" aria-haspopup="dialog" aria-expanded={!!menu && (menu.kind === 'collections' || menu.fromMain)}
          data-testid="applyModeButton" data-design-menu-trigger="page-variable-mode" data-design-readonly-allowed="true"
          onKeyDown={isolateInspectorButtonKey} onClick={event => { event.stopPropagation();open({ kind: 'collections' }, event.currentTarget); }}><InspectorAppearanceIcon name="appearanceVariableMode" /></button></span>
      </div>
      <div className="design-page-section-body">
        <InspectorPageBackground snapshot={snapshot} open={anchor => store.getState().openBackground(token, anchor)} toggle={() => store.getState().command(token, { kind: 'visibility' })} />
        <InspectorPageModeRows snapshot={snapshot} menu={menu} open={(collectionId, element) => open({ kind: 'modes', collectionId, fromMain: false }, element)}
          remove={collectionId => store.getState().command(token, { kind: 'mode', collectionId, modeId: 'INHERIT' })} />
      </div>
    </section>
    <InspectorPageStyles groups={snapshot.styleGroups} expanded={state.expandedStyleFolders} selected={state.selectedTextStyle}
      renaming={snapshot.renamingStyleId} editable={snapshot.editable} command={(command, anchor) => store.getState().command(token, command, anchor)}
      toggle={folderKey => store.getState().toggleStyleFolder(token, folderKey)} select={styleId => store.getState().selectTextStyle(token, styleId)} />
    {menu && createPortal(<InspectorPageVariableMenus snapshot={snapshot} menu={menu} mainStyle={placement.main} modeStyle={placement.modes}
      mainRef={main} modeRef={modes} close={() => close(true)}
      choose={command => { if (store.getState().command(token, command)) close(true); }}
      submenu={collectionId => store.getState().openMenu(token, { kind: 'modes', collectionId, fromMain: true })}
      back={collectionId => { returningCollection.current = collectionId;store.getState().openMenu(token, { kind: 'collections' }); }} />, document.body)}
  </>;
}

/** A separate retained root keeps the native Export section between Styles and
 * this React callout until the common Export interface is migrated. */
export function InspectorPageAgentsHost({ store }: { store: StoreApi<PageState> }) {
  const state = useStore(store, value => value);
  if (!state.token || !state.snapshot?.visible || state.agentsDismissed) return null;
  const token = state.token;
  return <InspectorPageAgentsCallout dismiss={() => store.getState().dismissAgents(token)}
    setup={anchor => store.getState().command(token, { kind: 'agents-setup' }, anchor)} />;
}
