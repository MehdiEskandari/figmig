import { useLayoutEffect, useRef, useState, useId, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import type { StrokeChoice, StrokeChoiceId, StrokeCommand, StrokeSettings } from '../../types';
import { InspectorPaintIcon } from '../../../../components/atoms/InspectorPaintSwatch';
import { PaintEditorIcon } from '../../../paint-editor/components/atoms/PaintEditorIcon';

/** A captured feature owns disclosure and commands. This component owns only
 * the native categorized brush presentation, placement and keyboard focus. */
export function StrokeBrushPicker({ choice, groups, preview, scatter, menu, changeMenu, command }: {
  choice: StrokeChoice; groups: NonNullable<StrokeSettings['brushGroups']>;
  preview: string | null; scatter: boolean; menu: StrokeChoiceId | null;
  changeMenu(menu: StrokeChoiceId | null): void; command(command: StrokeCommand): void;
}) {
  const trigger = useRef<HTMLButtonElement>(null), popup = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<CSSProperties>({ left: 8, top: 8 });
  const closeMenu = useRef(changeMenu);closeMenu.current = changeMenu;
  const id = `stroke-brush-picker-${useId()}`, open = menu === choice.id;
  const close = () => {
    closeMenu.current(null);
    if (trigger.current?.isConnected) trigger.current.focus({ preventScroll: true });
  };
  useLayoutEffect(() => {
    if (!open || !trigger.current) return;
    const element = trigger.current, doc = element.ownerDocument, win = doc.defaultView!;
    const place = () => {
      const owner = element.closest('.design-stroke-settings-popover');if (!owner) return;
      const parent = owner.getBoundingClientRect(), style = win.getComputedStyle(owner);
      setPosition({ left: Math.round(Math.max(8, parent.left - 240)),
        top: Math.round(Math.max(8, parent.top + (scatter ? 349 : 221) - 510)),
        fontFamily: style.fontFamily, fontSize: style.fontSize, fontWeight: style.fontWeight,
        fontStyle: style.fontStyle, lineHeight: style.lineHeight, letterSpacing: style.letterSpacing });
    };
    const outside = (event: PointerEvent) => {
      if (!element.contains(event.target as Node) && !popup.current?.contains(event.target as Node)) closeMenu.current(null);
    };
    place();
    const selected = popup.current?.querySelector<HTMLElement>('[data-stroke-brush-selected="true"]');
    selected?.focus({ preventScroll: true });selected?.scrollIntoView({ block: 'nearest' });
    doc.addEventListener('pointerdown', outside);win.addEventListener('resize', place);win.addEventListener('scroll', place, true);
    return () => {
      doc.removeEventListener('pointerdown', outside);win.removeEventListener('resize', place);win.removeEventListener('scroll', place, true);
    };
  }, [open, scatter, choice.value]);
  return <div className="design-stroke-settings-row design-stroke-settings-row--brush">
    <div className="design-stroke-settings-control-group">
      <button ref={trigger} type="button" role="combobox" aria-label={choice.label} title={choice.label}
        className={`design-stroke-settings-select${open ? ' is-open' : ''}`} disabled={!choice.enabled}
        aria-haspopup="dialog" aria-controls={open ? id : undefined} aria-expanded={open}
        onClick={() => changeMenu(open ? null : choice.id)} onKeyDown={event => {
          event.stopPropagation();
          if (!event.nativeEvent.isComposing && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
            event.preventDefault();changeMenu(choice.id);
          }
        }}>
        {preview && <img className="design-stroke-brush-sample" src={preview} alt={choice.value} />}
        <InspectorPaintIcon name="caretDown" />
      </button>
    </div>
    {open && createPortal(<div ref={popup} id={id} role="dialog" aria-label="Brushes" tabIndex={-1}
      className="design-stroke-brush-dialog" data-inspector-stroke-choice-menu="true" data-inspector-stroke-brush-dialog="react"
      style={{ ...position, position: 'fixed', right: 'auto', bottom: 'auto', zIndex: 1005 }}
      onKeyDown={event => {
        event.stopPropagation();if (event.nativeEvent.isComposing) return;
        if (event.key === 'Escape') { event.preventDefault();close();return; }
        if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
        const options = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('.design-stroke-brush-option:not(:disabled)')];
        if (!options.length) return;
        event.preventDefault();const current = options.indexOf(event.currentTarget.ownerDocument.activeElement as HTMLButtonElement);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1
          : (current + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
        options[next]?.focus();
      }}>
      <div className="design-stroke-brush-header"><h2>Brushes</h2>
        <button type="button" aria-label="Close" onClick={close}><PaintEditorIcon name="close" /></button>
      </div>
      <div className="design-stroke-brush-grid" role="grid">
        {groups.map(group => <div key={group.label} style={{ display: 'contents' }}><h3>{group.label}</h3>
          {group.options.map(option => {
            const selected = option.value === choice.value, label = `${selected ? 'selected ' : ''}${option.label}`;
            return <div key={option.value} className="design-stroke-brush-row" role="row" aria-label={label}>
              <div role="gridcell" aria-label={label}>
                <button type="button" aria-label={label} className={`design-stroke-brush-option${selected ? ' is-active' : ''}`}
                  disabled={!choice.enabled} data-stroke-brush-selected={selected}
                  onClick={() => { command({ kind: 'choice', id: choice.id, value: option.value });close(); }}>
                  <span className="design-stroke-brush-label-row"><span className="design-stroke-brush-check">
                    {selected && <PaintEditorIcon name="checkSmall" />}
                  </span><span>{option.label}</span><span /></span>
                  <img className="design-stroke-brush-preview" src={option.preview} alt={option.label} aria-hidden="true" />
                </button>
              </div>
            </div>;
          })}
        </div>)}
      </div>
    </div>, document.body)}
  </div>;
}
