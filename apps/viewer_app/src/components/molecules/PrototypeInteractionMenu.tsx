import { useEffect, useRef, type KeyboardEvent } from 'react';
import type { PrototypeInteractionAddress, PrototypeInteractionControl, PrototypeInteractionMenu as MenuModel, PrototypeInteractionOption } from '../../features/inspector-prototype/interaction-types';
import { PrototypeInteractionIcon } from '../atoms/PrototypeInteractionIcon';
import { prototypeInteractionAddressEqual, prototypeInteractionControlAttributes, type PrototypeInteractionContext } from './PrototypeInteractionContext';

export interface PrototypeInteractionMenuProps {
  readonly context: PrototypeInteractionContext;
  readonly menu: MenuModel;
  readonly address: PrototypeInteractionAddress | null;
  readonly control: PrototypeInteractionControl;
  readonly valueLabel: string;
  readonly icon?: string;
  readonly customBezier?: boolean;
  readonly choose: (value: string) => void;
}

/** Menus retain native groups, disabled choices and their two focus models.
 * Option refs and scrolling are local presentation details, never store data. */
export function PrototypeInteractionMenu({ context, menu, address, control, valueLabel, icon, customBezier, choose }: PrototypeInteractionMenuProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef(new Map<string, HTMLButtonElement>());
  const open = context.ui.menu?.kind === menu.kind && prototypeInteractionAddressEqual(context.ui.menu.address, address);
  const ownedFocus = menu.focusModel === 'active-descendant';
  const enabled = menu.entries.filter((entry): entry is PrototypeInteractionOption => entry.kind === 'option' && entry.visible && !entry.disabled);
  const requestedActive = context.ui.menuActiveOptionId || menu.activeOptionId;
  const active = enabled.find(option => option.id === requestedActive) || enabled.find(option => option.selected) || enabled[0];
  const authorityKey = context.snapshot.authorityKey;
  const emitActive = (option: PrototypeInteractionOption) => {
    context.onUi({ kind: 'menu-active-option', authorityKey, id: option.id });
    const element = optionRefs.current.get(option.id);
    element?.scrollIntoView({ block: 'nearest' });
    if (!ownedFocus) element?.focus({ preventScroll: true });
  };
  const syncScroll = () => {
    const element = menuRef.current;
    if (!element) return;
    const max = Math.max(element.scrollHeight - element.clientHeight, 0);
    element.dataset.prototypeInteractionOptionMenuScroll = max <= 1 ? 'none' : element.scrollTop <= 1 ? 'start' : element.scrollTop >= max - 1 ? 'end' : 'middle';
  };
  useEffect(() => {
    if (!open) return;
    syncScroll();
    const element = active && optionRefs.current.get(active.id);
    element?.scrollIntoView({ block: 'nearest' });
    if (!ownedFocus) element?.focus({ preventScroll: true });
    else triggerRef.current?.focus({ preventScroll: true });
    // Opening is the focus boundary. Active-option changes focus explicitly.
  }, [open, authorityKey, menu.kind]);
  const close = () => {
    context.onUi({ kind: 'menu-close', authorityKey, restoreFocus: true });
    triggerRef.current?.focus({ preventScroll: true });
  };
  const pick = (option: PrototypeInteractionOption) => {
    if (!context.snapshot.editable || !control.enabled || option.disabled || !option.visible) return;
    choose(option.value);
    close();
  };
  const navigate = (event: KeyboardEvent<HTMLElement>, fromId?: string) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation(); close(); return;
    }
    if (event.key === 'Tab') {
      context.onUi({ kind: 'menu-close', authorityKey, restoreFocus: false }); return;
    }
    const current = enabled.findIndex(option => option.id === (fromId || active?.id));
    let next = -1;
    if (event.key === 'ArrowDown') next = current < 0 ? 0 : (current + 1) % enabled.length;
    if (event.key === 'ArrowUp') next = current < 0 ? enabled.length - 1 : (current - 1 + enabled.length) % enabled.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = enabled.length - 1;
    if (next >= 0) {
      event.preventDefault(); event.stopPropagation();
      const option = enabled[next]; if (option) emitActive(option);
      if (event.key === 'Home' && menuRef.current) menuRef.current.scrollTop = 0;
      if (event.key === 'End' && menuRef.current) menuRef.current.scrollTop = menuRef.current.scrollHeight;
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault(); event.stopPropagation();
      const option = enabled.find(entry => entry.id === (fromId || active?.id));
      if (option) pick(option);
    }
  };
  if (!control.visible) return null;
  return <>
    <button ref={triggerRef} type="button" className={icon ? 'prototype-interaction-icon-select' : undefined}
      role={ownedFocus ? 'listbox' : customBezier ? undefined : 'combobox'} aria-label={control.label}
      aria-expanded={open} aria-controls={open && menu.id ? menu.id : undefined}
      aria-owns={open && ownedFocus ? menu.id : undefined}
      aria-activedescendant={open && ownedFocus ? active?.id : undefined}
      disabled={!context.snapshot.editable || !control.enabled}
      {...prototypeInteractionControlAttributes(control, address)} data-prototype-interaction-menu={menu.kind}
      onClick={() => context.onUi({ kind: 'menu-toggle', authorityKey, menu: menu.kind, address, preference: 'selected' })}
      onKeyDown={event => {
        if (open) { navigate(event); return; }
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (!['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) return;
        event.preventDefault(); event.stopPropagation();
        context.onUi({ kind: 'menu-toggle', authorityKey, menu: menu.kind, address, preference: event.key === 'ArrowUp' ? 'last' : 'selected' });
      }}>
      {icon ? <><span className="prototype-interaction-icon-select-leading" aria-hidden="true"><PrototypeInteractionIcon name={icon} /></span>
        <span className="prototype-interaction-icon-select-value"><span>{valueLabel}</span><PrototypeInteractionIcon name="caretDown" /></span></>
        : <>{valueLabel}<PrototypeInteractionIcon name="caretDown" /></>}
    </button>
    {open && <div ref={menuRef} className={`prototype-interaction-option-menu prototype-interaction-option-menu--${menu.kind}`}
      id={menu.id || undefined} role="listbox" aria-label={ownedFocus ? undefined : `${menu.label} options`}
      onScroll={syncScroll} onKeyDown={event => { if (event.target === event.currentTarget) navigate(event); }}>
      {menu.entries.map((entry, index) => entry.kind === 'divider'
        ? <div key={`divider-${index}`} className="prototype-interaction-option-divider" role="separator" />
        : entry.visible && <button key={`${entry.value}-${index}`} type="button"
          ref={element => { if (element) optionRefs.current.set(entry.id, element); else optionRefs.current.delete(entry.id); }}
          id={ownedFocus ? entry.id : undefined} role="option"
          className={[menu.kind === 'trigger' || menu.kind === 'action' ? `prototype-interaction-icon-option prototype-interaction-${menu.kind}-option` : '', ownedFocus && active?.id === entry.id ? 'is-active-descendant' : ''].filter(Boolean).join(' ') || undefined}
          tabIndex={ownedFocus ? -1 : active?.id === entry.id ? 0 : -1}
          aria-selected={entry.selected} aria-disabled={entry.disabled}
          disabled={entry.disabled || !context.snapshot.editable || !control.enabled}
          data-prototype-interaction-option={menu.kind} data-prototype-interaction-value={entry.value}
          onMouseEnter={() => { if (!entry.disabled) context.onUi({ kind: 'menu-active-option', authorityKey, id: entry.id }); }}
          onFocus={() => context.onUi({ kind: 'menu-active-option', authorityKey, id: entry.id })}
          onMouseDown={event => { if (ownedFocus) event.preventDefault(); }}
          onClick={() => pick(entry)} onKeyDown={event => navigate(event, entry.id)}>
          {menu.kind === 'trigger' || menu.kind === 'action'
            ? <><span className="prototype-interaction-icon-option-check" aria-hidden="true"><PrototypeInteractionIcon name="checkSmall" /></span>
              <span className="prototype-interaction-icon-option-content"><span className="prototype-interaction-icon-option-icon" aria-hidden="true"><PrototypeInteractionIcon name={entry.icon} /></span><span>{entry.label}</span></span></>
            : <><span>{entry.menuLabel || entry.label}</span>{entry.selected && <PrototypeInteractionIcon name={menu.kind === 'media-jump-direction' ? 'checkMenu' : 'checkSmall'} />}</>}
        </button>)}
      {menu.scrollArrows && (['up', 'down'] as const).map(direction => <span key={direction}
        className={`prototype-interaction-option-scroll-arrow prototype-interaction-option-scroll-arrow--${direction}`}
        data-prototype-interaction-option-scroll={direction} aria-hidden="true"
        onClick={event => { event.preventDefault(); event.stopPropagation(); menuRef.current?.scrollBy({ top: direction === 'up' ? -96 : 96, behavior: 'smooth' }); }}>
        <PrototypeInteractionIcon name="caretDown" />
      </span>)}
    </div>}
  </>;
}
