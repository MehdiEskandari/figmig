import { useLayoutEffect, useRef, useId } from 'react';
import type { StrokeChoice, StrokeChoiceId, StrokeCommand } from '../../types';
import { StrokeEndpointPreview, StrokeEndpointMenuIcon } from '../atoms/StrokeEndpointPreview';
import { PaintEditorIcon } from '../../../paint-editor/components/atoms/PaintEditorIcon';

function EndpointChoice({ choice, menu, changeMenu, command }: {
  choice: StrokeChoice; menu: StrokeChoiceId | null;
  changeMenu(menu: StrokeChoiceId | null): void; command(command: StrokeCommand): void;
}) {
  const button = useRef<HTMLButtonElement>(null), popup = useRef<HTMLDivElement>(null), id = useId();
  const open = menu === choice.id, end = choice.id === 'set-stroke-end-cap';
  const closeMenu = useRef(changeMenu);closeMenu.current = changeMenu;
  const close = () => { closeMenu.current(null);if (button.current?.isConnected) button.current.focus({ preventScroll: true }); };
  useLayoutEffect(() => {
    if (!open || !button.current) return;
    const element = button.current, doc = element.ownerDocument;
    popup.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus({ preventScroll: true });
    const outside = (event: PointerEvent) => {
      if (!element.contains(event.target as Node) && !popup.current?.contains(event.target as Node)) closeMenu.current(null);
    };
    doc.addEventListener('pointerdown', outside);return () => doc.removeEventListener('pointerdown', outside);
  }, [open]);
  const label = choice.options.find(option => option.value === choice.value)?.label || choice.value;
  return <><span className="inspector-visually-hidden">{choice.label}</span>
    <button ref={button} type="button" role="combobox" aria-label={choice.label} aria-haspopup="listbox"
      aria-controls={open ? id : undefined} aria-expanded={open} disabled={!choice.enabled}
      className={`design-stroke-settings-endpoint${open ? ' is-open' : ''}`}
      data-design-stroke-settings-submenu={end ? 'stroke-settings-endpoint' : 'stroke-settings-startpoint'}
      onClick={() => changeMenu(open ? null : choice.id)} onKeyDown={event => {
        event.stopPropagation();
        if (!event.nativeEvent.isComposing && ['ArrowUp', 'ArrowDown'].includes(event.key)) { event.preventDefault();changeMenu(choice.id); }
      }}>
      <span role="img" aria-label={label}><StrokeEndpointPreview value={choice.value} /></span><PaintEditorIcon name="caretDown" />
    </button>
    {open && <div ref={popup} id={id} role="listbox" aria-label={choice.label} data-inspector-stroke-choice-menu="true"
      className={`design-stroke-settings-menu design-stroke-settings-endpoint-menu design-stroke-settings-endpoint-menu--${end ? 'end' : 'start'} design-stroke-settings-endpoint-menu--${choice.value.toLowerCase().replaceAll('_', '-')}`}
      onKeyDown={event => {
        event.stopPropagation();if (event.nativeEvent.isComposing) return;
        if (event.key === 'Escape') { event.preventDefault();close();return; }
        if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
        const options = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]:not(:disabled)')];if (!options.length) return;
        event.preventDefault();const current = options.indexOf(event.currentTarget.ownerDocument.activeElement as HTMLButtonElement);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1
          : (current + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
        options[next]?.focus({ preventScroll: true });
      }}>
      {choice.options.map(option => <div key={option.value} style={{ display: 'contents' }}>
        {option.dividerBefore && <div className="design-stroke-settings-menu-divider" role="separator" />}
        <button type="button" role="option" aria-selected={option.value === choice.value} disabled={!choice.enabled}
          tabIndex={option.value === choice.value ? 0 : -1}
          className={`design-stroke-settings-menu-option${option.value === choice.value ? ' is-active' : ''}`}
          onClick={() => { command({ kind: 'choice', id: choice.id, value: option.value });close(); }}>
          <PaintEditorIcon name="checkSmall" /><span className="design-stroke-settings-endpoint-option-content">
            <StrokeEndpointMenuIcon name={option.icon} /><span>{option.label}</span>
          </span>
        </button>
      </div>)}
    </div>}
  </>;
}
export function StrokeSettingsEndpoints({ choices, menu, changeMenu, command }: {
  choices: readonly StrokeChoice[]; menu: StrokeChoiceId | null;
  changeMenu(menu: StrokeChoiceId | null): void; command(command: StrokeCommand): void;
}) {
  if (!choices.length) return null;
  return <><div className="design-stroke-settings-divider" role="separator" />
    <div className="design-stroke-settings-row design-stroke-settings-row--endpoints"><span>End points</span>
      <div className="design-stroke-settings-endpoint-group">{choices.map(choice =>
        <EndpointChoice key={choice.id} choice={choice} menu={menu} changeMenu={changeMenu} command={command} />)}</div>
    </div><div className="design-stroke-settings-endpoint-gap" aria-hidden="true" />
    <div className="design-stroke-settings-divider" role="separator" />
  </>;
}
