import { inspectorTypographyStore } from '../../features/inspector-typography/store';
import type { TypographyPresentation } from '../../features/inspector-typography/types';
import { InspectorTypographyIcon } from '../atoms/InspectorTypographyIcon';
export function InspectorTypographyAlignment({ presentation, enabled, settings }: {
  presentation: TypographyPresentation; enabled: boolean; settings: React.ReactNode;
}) {
  const path = presentation.variant === 'single' && presentation.textOnPath;
  const group = (vertical: boolean) => {
    const values = vertical ? ['TOP', 'CENTER', 'BOTTOM'] : path ? ['LEFT', 'CENTER', 'RIGHT', 'JUSTIFIED'] : ['LEFT', 'CENTER', 'RIGHT'];
    const icons = vertical ? ['textAlignTop', 'textAlignMiddle', 'textAlignBottom'] : ['textLeft', 'textCenter', 'textRight', 'textJustify'];
    const labels = vertical ? ['Align top', 'Align middle', 'Align bottom'] : ['Align left', 'Align center', 'Align right', 'Align justified'];
    return <div className={`design-typography-segment-group${path ? vertical ? ' design-typography-segment-group--path-vertical' : ' design-typography-segment-group--path-horizontal' : ''}`}
      role="radiogroup" aria-label={vertical ? 'Vertical' : 'Horizontal'}>
      {values.map((value, i) => <button type="button" key={value}
        className={`design-choice-button${(vertical ? presentation.vertical : presentation.horizontal) === value ? ' is-active' : ''}`}
        role="radio" aria-checked={(vertical ? presentation.vertical : presentation.horizontal) === value} title={labels[i]} aria-label={labels[i]} disabled={!enabled}
        onClick={() => inspectorTypographyStore.getState().execute({ kind: 'align', property: vertical ? 'textAlignVertical' : 'textAlignHorizontal', value })}>
        <InspectorTypographyIcon name={icons[i]!} />
      </button>)}
    </div>;
  };
  return path ? <>
    <div className="design-typography-row design-typography-row--alignment design-typography-row--path-alignment" role="group" aria-label="Horizontal alignment">
      {group(false)}<button type="button" className={`design-icon-button design-icon-button--ghost${presentation.pathFlipped ? ' is-active' : ''}`}
        aria-label="Flip text orientation" title="Flip text orientation" aria-pressed={presentation.pathFlipped} disabled={!enabled}
        onClick={() => inspectorTypographyStore.getState().execute({ kind: 'flip-path' })}><InspectorTypographyIcon name="textPathFlip" /></button>
    </div>
    <div className="design-typography-row design-typography-row--alignment design-typography-row--path-alignment" role="group" aria-label="Vertical alignment">{group(true)}{settings}</div>
  </> : <div className="design-typography-row design-typography-row--alignment" role="group" aria-label="Alignment">{group(false)}{group(true)}{settings}</div>;
}
