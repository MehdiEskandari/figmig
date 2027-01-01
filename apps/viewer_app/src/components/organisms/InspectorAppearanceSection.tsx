import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from 'zustand';
import { inspectorAppearanceStore } from '../../features/inspector-appearance/store';
import { applyAppearanceFocus, installAppearanceMenuDismissal, installAppearanceScrub } from '../../features/inspector-appearance/dom-lifecycle';
import { isolateAppearanceButtonKey } from '../../features/inspector-appearance/interactions';
import { InspectorAppearanceHeader, InspectorAppearanceBody } from '../molecules/InspectorAppearanceBody';
import { InspectorAppearanceScrubChrome } from '../atoms/InspectorAppearanceScrubChrome';
import { InspectorAppearanceMenu } from '../molecules/InspectorAppearanceMenus';
/** The native section reconciler moves this permanent root into its empty slot. */
export function InspectorAppearanceSection({ portalHost }: { portalHost: HTMLElement | null }) {
  const snapshot = useStore(inspectorAppearanceStore, state => state.snapshot), menus = useStore(inspectorAppearanceStore, state => state.menus), scrub = useStore(inspectorAppearanceStore, state => state.scrub), focus = useStore(inspectorAppearanceStore, state => state.focus);
  const root = useRef<HTMLElement>(null), portal = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState({ width: 0, height: 0, inspectorLeft: 0 });
  // Anchor and host identities change only on opening/replacing a popup, not on highlights or typing.
  const menuAnchor = menus[0]?.anchor;
  useLayoutEffect(() => {
    if (!menuAnchor || !portalHost || !root.current) return;
    const win = portalHost.ownerDocument.defaultView;if (!win) return;
    setViewport({ width: win.innerWidth, height: win.innerHeight, inspectorLeft: root.current.closest('aside')?.getBoundingClientRect().left ?? menuAnchor.left });
  }, [menuAnchor, portalHost]);
  useEffect(() => () => inspectorAppearanceStore.getState().cancelInteractions(), []);
  useEffect(() => {
    const node = root.current, documentRef = portalHost?.ownerDocument, windowRef = documentRef?.defaultView;
    if (!scrub || !node || !documentRef || !windowRef) return;
    return installAppearanceScrub({ store: inspectorAppearanceStore, root: node, document: documentRef, window: windowRef });
  }, [scrub?.sequence, portalHost]);
  useEffect(() => {
    const node = root.current, popup = portal.current, documentRef = portalHost?.ownerDocument, windowRef = documentRef?.defaultView;
    if (!menus.length || !node || !popup || !documentRef || !windowRef) return;
    return installAppearanceMenuDismissal({ store: inspectorAppearanceStore, root: node, portal: popup, document: documentRef, window: windowRef });
  }, [menus.length > 0, portalHost]);
  useLayoutEffect(() => {
    if (root.current && portal.current && portalHost) applyAppearanceFocus(inspectorAppearanceStore, root.current, portal.current, portalHost.ownerDocument);
  }, [focus, viewport, portalHost]);
  if (!snapshot?.visible || !portalHost) return null;
  const ownerDocument = portalHost.ownerDocument;
  return <section ref={root} className="design-section" data-design-section="appearance" data-open="true" data-inspector-appearance="react"
    onKeyDownCapture={event => {
      const state = inspectorAppearanceStore.getState(), menu = state.menus[0];
      if (!menu || event.nativeEvent.isComposing) return;
      // Pointer-opened menus retain trigger focus. Only that trigger path needs
      // capture; portal descendants keep their own native input/default behavior.
      if ((event.target as Element).closest('[data-inspector-appearance-popup]')) return;
      if (event.key === 'Escape') { event.preventDefault();event.stopPropagation();state.closeMenu(true, true); }
      else if (['ArrowUp', 'ArrowDown', 'Home', 'End', 'Enter', ' ', 'ArrowRight'].includes(event.key) && !event.metaKey && !event.ctrlKey) {
        event.preventDefault();event.stopPropagation();if (menu.descriptor.kind === 'visibility-variables') state.pickerKey(event.key);else state.menuKey(event.key, 0);
      }
    }} onKeyDown={isolateAppearanceButtonKey}>
    <div className="design-section-toggle"><div className="design-section-toggle-button"><h2 className="design-section-heading"><span className="design-section-title">Appearance</span></h2></div><span className="design-section-trailing"><InspectorAppearanceHeader snapshot={snapshot} /></span></div>
    <div className="design-section-body" id="design-section-body-appearance"><InspectorAppearanceBody snapshot={snapshot} /></div>
    {createPortal(<div ref={portal} data-inspector-appearance-portal="true" style={{ position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 88 }}>
      {viewport.width > 0 && menus.map((menu, depth) => <InspectorAppearanceMenu key={`${depth}:${menu.descriptor.kind}`} menu={menu} depth={depth} viewport={viewport} />)}
      <InspectorAppearanceScrubChrome scrub={scrub} width={ownerDocument.defaultView?.innerWidth || 0} height={ownerDocument.defaultView?.innerHeight || 0} />
    </div>, portalHost)}
  </section>;
}
