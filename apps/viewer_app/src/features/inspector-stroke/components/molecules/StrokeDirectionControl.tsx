import type { StrokeChoice, StrokeCommand } from '../../types';

const paths = {
  REVERSE: 'M16.5 11.5a.5.5 0 0 1-.5.5H9.207l3.147 3.146a.5.5 0 0 1-.708.708l-4-4a.5.5 0 0 1 0-.708l4-4a.5.5 0 0 1 .708.708L9.207 11H16a.5.5 0 0 1 .5.5',
  FORWARD: 'M7.5 11.5A.5.5 0 0 1 8 11h6.793l-3.147-3.146a.5.5 0 0 1 .708-.708l4 4a.5.5 0 0 1 0 .708l-4 4a.5.5 0 0 1-.708-.708L14.793 12H8a.5.5 0 0 1-.5-.5',
};
export function StrokeDirectionControl({ choice, command }: { choice: StrokeChoice; command(command: StrokeCommand): void }) {
  return <div className="design-stroke-settings-row"><span>{choice.label}</span>
    <div className="design-stroke-settings-radio-group design-stroke-settings-radio-group--direction" role="radiogroup" aria-label={choice.label}>
      {choice.options.map((option, index) => <button key={option.value} type="button" role="radio" aria-label={option.label}
        className={`design-stroke-settings-radio${option.value === choice.value ? ' is-active' : ''}`}
        aria-checked={option.value === choice.value} tabIndex={option.value === choice.value ? 0 : -1} disabled={!choice.enabled}
        onClick={() => command({ kind: 'choice', id: choice.id, value: option.value })} onKeyDown={event => {
          event.stopPropagation();if (!choice.enabled || event.nativeEvent.isComposing || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
          event.preventDefault();const next = event.key === 'Home' ? 0 : event.key === 'End' ? choice.options.length - 1
            : (index + (['ArrowDown', 'ArrowRight'].includes(event.key) ? 1 : -1) + choice.options.length) % choice.options.length;
          const option = choice.options[next];if (!option) return;
          command({ kind: 'choice', id: choice.id, value: option.value });
          (event.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus({ preventScroll: true });
        }}>
        <svg width="24" height="24" fill="none" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" clipRule="evenodd" d={paths[option.value as keyof typeof paths]} /></svg>
        <span className="inspector-visually-hidden">{option.label}</span>
      </button>)}
    </div>
  </div>;
}
