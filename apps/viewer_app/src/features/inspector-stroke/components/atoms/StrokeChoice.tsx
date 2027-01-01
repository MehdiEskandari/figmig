import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { StrokeChoice as ChoiceSnapshot, StrokeChoiceId, StrokeCommand } from '../../types';
import { InspectorPaintIcon } from '../../../../components/atoms/InspectorPaintSwatch';
import { StrokeIcon, type StrokeIconName } from './StrokeIcon';

/** The section's Zustand lease owns the menu. DOM refs own placement and focus. */
export function StrokeChoice({ choice, command, menu, changeMenu, compact = false, iconOnly = false, active = true, leading, hideValue = false, profile = false, grouped = false, trailing }: {
  choice: ChoiceSnapshot; command(command: StrokeCommand): void; menu: StrokeChoiceId | null;
  changeMenu(menu: StrokeChoiceId | null): void; compact?: boolean; iconOnly?: boolean;active?:boolean;
  leading?: ReactNode; hideValue?: boolean; profile?: boolean; grouped?: boolean; trailing?: ReactNode;
}) {
  const trigger = useRef<HTMLButtonElement>(null), popup = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: 8, top: 8 });
  const open = active && menu === choice.id, id = `inspector-stroke-menu-${choice.id}`;
  useLayoutEffect(() => {
    if (!open) return;
    const element = trigger.current;if (!element) return;
    const doc = element.ownerDocument, win = doc.defaultView!;
    const place = () => {
      const rect = element.getBoundingClientRect(), height = Math.min(320, choice.options.length * 32 + 16);
      setPosition({ left: Math.max(8, Math.min(rect.left, win.innerWidth - 232)),
        top: rect.bottom + height + 8 < win.innerHeight ? rect.bottom + 4 : Math.max(8, rect.top - height - 4) });
    };
    place();popup.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
    const outside = (event: PointerEvent) => { if (!element.contains(event.target as Node) && !popup.current?.contains(event.target as Node)) changeMenu(null); };
    doc.addEventListener('pointerdown', outside);win.addEventListener('resize', place);win.addEventListener('scroll', place, true);
    return () => { doc.removeEventListener('pointerdown', outside);win.removeEventListener('resize', place);win.removeEventListener('scroll', place, true); };
  }, [open, choice.id, choice.options.length, changeMenu]);
  const close = () => { changeMenu(null);if (trigger.current?.isConnected) trigger.current.focus({ preventScroll: true }); };
  const selected = choice.options.find(option => option.value === choice.value)?.label || choice.value;
  const sideIcon: StrokeIconName = choice.value === 'CUSTOM' ? 'strokeAdvanced'
    : ['TOP', 'RIGHT', 'BOTTOM', 'LEFT'].includes(choice.value) ? choice.value as StrokeIconName : 'strokeIndividual';
  const button = <button ref={trigger} type="button" role={iconOnly ? undefined : 'combobox'}
    className={`${iconOnly ? 'design-stroke-icon-button' : compact ? 'design-stroke-control design-stroke-select' : `design-stroke-settings-select${leading ? '' : ' is-iconless'}${profile ? ' is-profile' : ''}`}${open ? ' is-open' : ''}`}
    aria-label={choice.label} title={choice.label} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined}
    disabled={!choice.enabled} onClick={() => changeMenu(open ? null : choice.id)}
    onKeyDown={event => { event.stopPropagation();if (['ArrowUp', 'ArrowDown'].includes(event.key) && !event.nativeEvent.isComposing) { event.preventDefault();changeMenu(choice.id); } }}>
    {iconOnly ? <StrokeIcon name={sideIcon} /> : <>{leading}{!hideValue && <span className={grouped ? 'design-stroke-settings-select-label' : 'design-stroke-select-value'}>{selected}</span>}{grouped ? <InspectorPaintIcon name="caretDown" /> : <span className="design-stroke-select-caret"><InspectorPaintIcon name="caretDown" /></span>}</>}
  </button>;
  return <>{compact || iconOnly ? button : <div className="design-stroke-settings-row" data-inspector-stroke-choice={choice.id}><span>{choice.label}</span>{grouped ? <div className="design-stroke-settings-control-group">{button}{trailing}</div> : button}</div>}
    {open && createPortal(<div ref={popup} id={id} role="menu" aria-label={choice.label}
      className="design-select-menu-popover design-stroke-react-menu" style={{ ...position, position: 'fixed', zIndex: 1005, maxHeight: 320, overflowY: 'auto', minWidth: 224 }}
      data-allow-inspector-readonly-interaction="true" data-inspector-stroke-choice-menu="true" onKeyDown={event => {
        event.stopPropagation();if (event.nativeEvent.isComposing) return;
        if (event.key === 'Escape') { event.preventDefault();close(); }
        else if (['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
          event.preventDefault();const options = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
          const current = options.indexOf(event.currentTarget.ownerDocument.activeElement as HTMLElement);
          const index = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1
            : (current + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
          options[index]?.focus({ preventScroll: true });
        }
      }}>
      {choice.options.map(option => <button key={option.value} type="button" className={`design-select-menu-option${option.value === choice.value ? ' is-active' : ''}`}
        role="menuitemradio" aria-checked={option.value === choice.value} onClick={() => { command({ kind: 'choice', id: choice.id, value: option.value });close(); }}>
        <span className="design-select-menu-option-check" aria-hidden="true">{option.value === choice.value ? '✓' : ''}</span>
        <span className="design-select-menu-option-label">{option.label}</span>
      </button>)}
    </div>,document.body)}
  </>;
}
