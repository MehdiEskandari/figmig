import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useStore, type StoreApi } from 'zustand';
import type { EffectsState } from './store';
import type { EffectsMenu } from './types';
import { InspectorEffectsIcon } from '../../components/atoms/InspectorEffectsIcon';
import { InspectorEffectsRow } from '../../components/molecules/InspectorEffectsRow';
import { InspectorEffectsSettings } from '../../components/organisms/InspectorEffectsSettings';
import { InspectorPaintIcon } from '../../components/atoms/InspectorPaintSwatch';
import { EffectStylesHost, type EffectStylesHostPorts } from '../effect-styles/host';
import type { EffectStylesState } from '../effect-styles/store';
import { ShaderGallery, ShaderUpgrade, type ShaderGalleryCallbacks } from '../paint-editor/components/organisms/ShaderGallery';
import type { PaintEditorPosition } from '../paint-editor/components/types';

export function InspectorEffectsHost({ store, styles, stylesAnchor, library }: { store: StoreApi<EffectsState>; styles?: StoreApi<EffectStylesState>; stylesAnchor?: () => HTMLElement | null; library?: () => void }) {
  const state = useStore(store, value => value), root = useRef<HTMLElement>(null), settings = useRef<HTMLDivElement>(null), child = useRef<HTMLDivElement>(null);
  const shaderRoot = useRef<HTMLDivElement>(null);
  const anchors = useRef<{ token: string; row: HTMLElement; child?: HTMLElement; menu: EffectsMenu | null } | null>(null), drag = useRef<{ token: string; index: number } | null>(null);
  const [placement, setPlacement] = useState<CSSProperties>({}), [emptyOpen, setEmptyOpen] = useState(false);
  const [shaderPlacement, setShaderPlacement] = useState<PaintEditorPosition>({ left: 12, top: 12, availableHeight: 510 });
  const { token, snapshot, menu, shader } = state;
  const stylePorts = useRef<EffectStylesHostPorts>({ anchor: () => stylesAnchor?.() || null, openSettings() {}, openShader() {}, closeSettings() {}, ownsChild: () => false, library: () => library?.() });
  stylePorts.current.openSettings = (index, element) => open({ kind: 'settings', index }, element);
  stylePorts.current.openShader = (index, element) => {
    if (store.getState().menu?.index !== index) open({ kind: 'settings', index }, element);
    const current = store.getState();if (current.token) current.openShader(current.token, index);
  };
  stylePorts.current.closeSettings = () => { const current = store.getState();if (current.token && (current.menu || (current.snapshot?.nativeSettingsIndex ?? null) !== null)) current.closeMenu(current.token); };
  stylePorts.current.ownsChild = (element, index) => {
    const current = store.getState();return (current.menu?.index === index || current.snapshot?.nativeSettingsIndex === index)
      && (!!element.closest('[data-inspector-effects-menus="react"]') || !!element.closest(`[data-editor-paint-host="react"][data-paint-host-collection="effects"][data-paint-host-index="${index}"]`)
        || !!element.closest('#design-flyout-root .design-effect-settings-popover, #design-flyout-root .design-shader-effect-picker'));
  };
  function close(parent = false, restore = true) {
    if (!token || !store.getState().closeMenu(token, parent) || !restore) return;
    if (anchors.current) anchors.current.menu = store.getState().menu;
    const captured = anchors.current, doc = root.current?.ownerDocument, previous = doc?.activeElement;
    doc?.defaultView?.requestAnimationFrame(() => {
      if (!captured || anchors.current !== captured || store.getState().token !== captured.token || !doc
        || doc.activeElement !== previous && doc.activeElement !== doc.body) return;
      const target = parent ? captured.child : captured.row;if (target?.isConnected) target.focus({ preventScroll: true });
    });
  }
  function open(next: EffectsMenu, element: HTMLElement) {
    const current = store.getState(), activeToken = current.token;if (!activeToken) return;
    next = { ...next, anchor: next.kind === 'settings' ? element.closest('.design-effect-style-create') ? 'effect-style-create' : undefined : current.menu?.anchor };
    if (current.menu?.kind === next.kind && current.menu.index === next.index) {
      if (current.closeMenu(activeToken, next.kind !== 'settings') && anchors.current) anchors.current.menu = store.getState().menu;return;
    }
    if (next.kind !== 'settings' && anchors.current?.token === activeToken) anchors.current.child = element;
    else anchors.current = { token: activeToken, row: element, menu: null };
    if (current.openMenu(activeToken, next) && anchors.current) anchors.current.menu = store.getState().menu;
  }
  const row = menu && snapshot?.rows[menu.index];
  useLayoutEffect(() => {
    if (!token || !menu || !root.current) return;
    const captured = anchors.current, doc = root.current.ownerDocument, win = doc.defaultView!;
    // Only the native-acknowledged retained menu keeps this exact UI descriptor
    // across the shared color owner's writes. No old command token is revived.
    if (captured && captured.token !== token && captured.menu === menu && captured.row.isConnected) captured.token = token;
    if (!captured || captured.token !== token || !captured.row.isConnected) { store.getState().closeMenu(token);return; }
    const ownsColorElement = (element: Node | null) => element instanceof Element
      && !!element.closest(`[data-editor-paint-host="react"][data-paint-host-collection="effects"][data-paint-host-index="${menu.index}"]`)
      && store.getState().hasColorEditor(token, menu.index);
    const place = () => {
      let rect = captured.row.getBoundingClientRect();const owner = menu.anchor === 'effect-style-create' ? captured.row.closest('.design-effect-style-create')?.getBoundingClientRect() : null;
      if (owner) rect = new win.DOMRect(owner.left, rect.top, rect.width, rect.height);
      const next = store.getState().placeMenu(token, { ...menu, kind: 'settings' }, rect);setPlacement(next || {});
      if (next) {
        const top = Math.max(12, Math.min(next.top, Math.max(12, win.innerHeight - 526)));
        setShaderPlacement({ left: Math.max(12, Math.min(next.left - 240, Math.max(12, win.innerWidth - 252))), top, availableHeight: Math.min(510, Math.max(0, win.innerHeight - top - 16)) });
      }
    };
    place();
    if (shader) shaderRoot.current?.querySelector<HTMLElement>(shader.upgradeOpen ? 'button:not([disabled])' : 'input')?.focus({ preventScroll: true });
    else if (menu.kind !== 'settings') (child.current?.querySelector<HTMLElement>('.is-active:not([disabled]),[aria-checked="true"][aria-disabled="false"]') || child.current)?.focus({ preventScroll: true });
    else if (!captured.child && !settings.current?.contains(doc.activeElement) && !ownsColorElement(doc.activeElement)) settings.current?.querySelector<HTMLElement>('input:not([disabled]),button')?.focus({ preventScroll: true });
    const outside = (event: PointerEvent) => { const target = event.target as Node;
      if (!settings.current?.contains(target) && !shaderRoot.current?.contains(target) && !captured.row.contains(target) && !ownsColorElement(target)
        && !(styles?.getState().childIndex === menu.index && target instanceof Element && target.closest('[data-effect-styles-host="react"]'))) store.getState().closeMenu(token);
    };
    const scroll = (event: Event) => { if (!(event.target instanceof Node) || !settings.current?.contains(event.target)) place(); };
    doc.addEventListener('pointerdown', outside, true);win.addEventListener('resize', place);win.addEventListener('scroll', scroll, true);
    return () => { doc.removeEventListener('pointerdown', outside, true);win.removeEventListener('resize', place);win.removeEventListener('scroll', scroll, true); };
  }, [store, token, menu?.kind, menu?.index, row?.type, row?.blurType, shader?.index, shader?.upgradeOpen]);
  if (!token || !snapshot?.visible) return null;
  const consumed = !!snapshot.styleName, empty = !snapshot.rows.length, openSection = consumed || !empty || emptyOpen;
  const openStyles = (element: HTMLElement) => store.getState().openNative(token, 'styles', null, element);
  function returnShaderFocus() {
    const captured = store.getState().token, doc = root.current?.ownerDocument, previous = doc?.activeElement;
    doc?.defaultView?.requestAnimationFrame(() => {
      if (captured !== store.getState().token || !doc || doc.activeElement !== previous && doc.activeElement !== doc.body) return;
      settings.current?.querySelector<HTMLElement>('[data-design-effect-settings-submenu="type"]')?.focus({ preventScroll: true });
    });
  }
  function closeShader() { if (store.getState().closeShader(token!)) returnShaderFocus(); }
  function shaderKey(event: KeyboardEvent<HTMLElement>): boolean {
    if (event.key === 'Escape') { closeShader();return true; }
    if (event.key !== 'Tab') return false;
    const dialog = (event.target as HTMLElement).closest('[role="dialog"]');
    const elements = Array.from(dialog?.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),a[href]') || []).filter(element => element.getClientRects().length > 0);
    if (!elements.length) return true;
    const current = elements.indexOf(document.activeElement as HTMLElement), next = current < 0 ? event.shiftKey ? elements.length - 1 : 0 : (current + (event.shiftKey ? -1 : 1) + elements.length) % elements.length;
    elements[next]?.focus({ preventScroll: true });return true;
  }
  const shaderCallbacks: ShaderGalleryCallbacks = {
    query: value => store.getState().shaderQuery(token, value),
    preset: id => { if (shader && store.getState().command(token, { kind: 'shader-preset', index: shader.index, id })) returnShaderFocus(); },
    action: action => store.getState().shaderAction(token, action), close: closeShader, key: shaderKey,
  };
  const shaderQuery = shader?.query.trim().toLowerCase() || '', shaderPresets = snapshot.shaderPresets.filter(preset => !shaderQuery || preset.name.toLowerCase().includes(shaderQuery));
  const createVisible = !shaderQuery || 'create new'.includes(shaderQuery);
  return <>
    <section ref={root} className={`design-section${consumed ? ' design-effects-section--consumed-style' : ''}`} data-design-section="effects" data-inspector-effects="react" data-open={openSection ? 'true' : 'false'}
      onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}
      onDragStart={event => {
        event.stopPropagation();const card = (event.target as HTMLElement).closest<HTMLElement>('[data-layer-collection="effects"]'), index = Number(card?.dataset.layerIndex);
        if (!card || !snapshot.editable || snapshot.mixedNumericOnly || !Number.isInteger(index)) { event.preventDefault();return; }
        drag.current = { token, index };event.dataTransfer.effectAllowed = 'move';event.dataTransfer.setData('text/plain', String(index));
      }} onDragOver={event => { if (drag.current?.token === token) { event.preventDefault();event.stopPropagation();event.dataTransfer.dropEffect = 'move'; } }}
      onDrop={event => {
        event.preventDefault();event.stopPropagation();const held = drag.current;drag.current = null;
        const card = (event.target as HTMLElement).closest<HTMLElement>('[data-layer-collection="effects"]'), index = Number(card?.dataset.layerIndex);
        if (held?.token === token && card && Number.isInteger(index)) store.getState().command(token, { kind: 'reorder', index: held.index, toIndex: index });
      }} onDragEnd={event => { event.stopPropagation();drag.current = null; }}>
      <div className="design-section-toggle">
        {empty && !consumed ? <button className="design-section-toggle-button" type="button" aria-expanded={openSection} aria-controls="design-section-body-effects"
          data-design-readonly-allowed="true" onClick={() => setEmptyOpen(value => !value)}><span className="design-section-leading-caret" aria-hidden="true"><InspectorPaintIcon name="caretDown" /></span>
          <span className="design-section-heading"><span className="design-section-title">Effects</span></span></button>
          : <div className="design-section-toggle-button"><h2 className="design-section-heading"><span className="design-section-title">Effects</span></h2></div>}
        {!consumed && <span className="design-section-trailing"><span className="design-section-actions"><span className="design-fill-header-icons">
          <button className={`design-fill-header-action${snapshot.stylesOpen ? ' is-open' : ''}`} type="button" title="Apply styles" aria-label="Effects, Apply styles"
            data-design-menu-trigger="effects-apply-styles" aria-haspopup="dialog" aria-expanded={snapshot.stylesOpen} disabled={!snapshot.editable} onClick={event => openStyles(event.currentTarget)}><InspectorEffectsIcon name="fillStylesVariables" /></button>
          <button className="design-fill-header-action" type="button" title="Add effect" aria-label="Add effect" data-design-add="effects" disabled={!snapshot.editable}
            onClick={() => store.getState().command(token, { kind: 'add' })}><InspectorEffectsIcon name="plus" /></button>
        </span></span></span>}
      </div>
      <div className="design-section-body" id="design-section-body-effects">
        {consumed ? <div className="design-effect-consumed-style-row">
          <button className="design-effect-consumed-style-title" type="button" data-design-menu-trigger="effects-apply-styles" aria-haspopup="dialog" aria-expanded={snapshot.stylesOpen} aria-label={snapshot.styleName}
            disabled={!snapshot.editable} onClick={event => openStyles(event.currentTarget)}><span className="design-effect-consumed-style-icon" aria-hidden="true"><InspectorEffectsIcon name="effectConsumedStyle" /></span><span className="design-effect-consumed-style-name">{snapshot.styleName}</span></button>
          <button className="design-effect-consumed-style-action design-effect-consumed-style-detach" type="button" title="Detach style" aria-label="Detach style" data-design-effect-style-detach="true" disabled={!snapshot.editable}
            onClick={() => store.getState().command(token, { kind: 'detach-style' })}><InspectorEffectsIcon name="effectDetachStyle" /></button>
          <button className="design-effect-consumed-style-action design-effect-consumed-style-remove" type="button" title="Remove" aria-label="Remove" data-design-effect-style-remove="true" disabled={!snapshot.editable}
            onClick={() => store.getState().command(token, { kind: 'remove-style' })}><InspectorEffectsIcon name="minus" /></button>
        </div> : !empty && <div className="design-effects-list">{snapshot.rows.map((effect, index) => ({ effect, index })).reverse().map(({ effect, index }) =>
          <InspectorEffectsRow key={index} store={store} token={token} row={effect} index={index} editable={snapshot.editable} mixed={snapshot.mixedNumericOnly} draggable={snapshot.editable && !snapshot.mixedNumericOnly && snapshot.rows.length > 1}
            menu={menu || (snapshot.nativeSettingsIndex === index ? { kind: 'settings', index } : null)} open={open} />)}</div>}
      </div>
    </section>
    {menu && row && createPortal(<div className="design-flyout-root" data-inspector-effects-menus="react" onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}
      onChange={event => event.stopPropagation()} onInput={event => event.stopPropagation()} onFocus={event => event.stopPropagation()} onBlur={event => event.stopPropagation()} onPointerDown={event => event.stopPropagation()}>
      <InspectorEffectsSettings store={store} token={token} snapshot={snapshot} menu={menu} style={placement} settingsRef={settings} childRef={child} open={open} close={close} />
      {shader && <div ref={shaderRoot} data-inspector-effects-shader="react" data-design-readonly-allowed="true" style={{ display: 'contents' }}>
        <ShaderGallery interactive={snapshot.editable} effect position={shaderPlacement} callbacks={shaderCallbacks} shader={{
          open: !shader.upgradeOpen, title: 'Shader effects', query: shader.query, rendererSupported: false, createVisible,
          createAction: 'upgrade-message', agentsAction: 'hint', upgradeOpen: shader.upgradeOpen,
          presets: shaderPresets.map(preset => ({ ...preset, enabled: snapshot.editable })), emptyText: !shaderPresets.length && !createVisible ? 'No matching shader fills.' : '',
        }} />
        <ShaderUpgrade open={shader.upgradeOpen} interactive={snapshot.editable} callbacks={shaderCallbacks} />
      </div>}
    </div>, document.body)}
    {styles && <EffectStylesHost store={styles} ports={stylePorts.current} />}
  </>;
}
