import type { PointerEvent } from 'react';
import type { StrokeChoiceId, StrokeCommand, StrokeFieldId, StrokeSettings as Settings } from '../../../inspector-stroke/types';
import type { StrokeEdit } from '../../../inspector-stroke/store';
import { StrokeChoice } from '../../../inspector-stroke/components/atoms/StrokeChoice';
import { StrokeField, type StrokeFieldCallbacks } from '../../../inspector-stroke/components/atoms/StrokeField';
import { StrokeBrushFieldIcon, type StrokeBrushFieldIconName } from '../../../inspector-stroke/components/atoms/StrokeBrushFieldIcon';
import { StrokeBrushPicker } from '../../../inspector-stroke/components/molecules/StrokeBrushPicker';
import { StrokeDirectionControl } from '../../../inspector-stroke/components/molecules/StrokeDirectionControl';
import { StrokeSettingsEndpoints } from '../../../inspector-stroke/components/molecules/StrokeSettingsEndpoints';
import { PaintEditorIcon } from '../../../paint-editor/components/atoms/PaintEditorIcon';

const fieldIcons: Partial<Record<StrokeFieldId, StrokeBrushFieldIconName>> = {
  dynamicFrequency: 'frequency', dynamicWiggle: 'wiggle', dynamicSmoothen: 'smoothen',
  brushGap: 'gap', brushWiggle: 'wiggle', brushSizeJitter: 'sizeJitter',
  brushAngularJitter: 'angularJitter', brushRotation: 'rotation',
};

/** Pencil retains its native Stroke Type tabs and mode-specific controls.
 * Choices/fields use the same Atomic primitives as document Stroke, with an
 * independent tool-preference capability and no document-history callbacks. */
export function PencilSettings({ settings, edit, callbacks, command, menu, changeMenu, close, dragHeader }: {
  settings: Settings; edit: StrokeEdit | null; callbacks: StrokeFieldCallbacks;
  command(command: StrokeCommand): void; menu: StrokeChoiceId | null; changeMenu(menu: StrokeChoiceId | null): void; close(): void;
  dragHeader?(event: PointerEvent<HTMLDivElement>): void;
}) {
  const type = settings.choices.find(choice => choice.id === 'set-stroke-type');
  const choice = (id: StrokeChoiceId) => {
    const value = settings.choices.find(choice => choice.id === id);
    const profile = id === 'set-stroke-width-profile', style = id === 'set-stroke-style';
    const leading = profile && value ? <div role="img" aria-label={value.options.find(option => option.value === value.value)?.label}
      className={`design-stroke-width-profile-preview design-stroke-width-profile-preview--${value.value.toLowerCase().replaceAll('_', '-')}`} />
      : style && value && ['SOLID', 'DASHED'].includes(value.value) ? <svg width="24" height="24" fill="none" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" clipRule="evenodd"
        d={value.value === 'SOLID' ? 'M5 11.5a.5.5 0 0 1 .5-.5h13a.5.5 0 0 1 0 1h-13a.5.5 0 0 1-.5-.5' : 'M5 11.5a.5.5 0 0 1 .5-.5h2a.5.5 0 0 1 0 1h-2a.5.5 0 0 1-.5-.5m5.5 0a.5.5 0 0 1 .5-.5h2a.5.5 0 0 1 0 1h-2a.5.5 0 0 1-.5-.5m6-.5a.5.5 0 0 0 0 1h2a.5.5 0 0 0 0-1z'} /></svg> : undefined;
    const trailing = profile ? <button type="button" className="design-stroke-settings-icon-button" aria-label="Flip width points" disabled>
      <svg width="24" height="24" fill="none" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" clipRule="evenodd" d="M12 6.5a.5.5 0 0 0-1 0v11a.5.5 0 0 0 1 0zM6 9.604a.75.75 0 0 1 1.28-.53l2.22 2.219a1 1 0 0 1 0 1.414l-2.22 2.22a.75.75 0 0 1-1.28-.53zm1 4.189L8.793 12 7 10.207zm10-4.19a.75.75 0 0 0-1.28-.53l-2.22 2.22a1 1 0 0 0 0 1.414l2.22 2.22a.75.75 0 0 0 1.28-.53zm-1 4.19L14.207 12 16 10.207z" /></svg>
    </button> : undefined;
    return value && <StrokeChoice key={id} choice={value} command={command} menu={menu} changeMenu={changeMenu} grouped
      leading={leading} profile={profile} hideValue={profile} trailing={trailing} />;
  };
  const brush = settings.choices.find(choice => choice.id === 'set-stroke-brush');
  const direction = settings.choices.find(choice => choice.id === 'set-stroke-brush-direction');
  const fields = settings.fields.map(field => <StrokeField key={field.id} field={field} edit={edit} callbacks={callbacks}
    appearance={settings.mode === 'BASIC' ? 'pencil-dash' : 'scatter'}
    leading={fieldIcons[field.id] && <StrokeBrushFieldIcon name={fieldIcons[field.id]!} />} />);
  return <div role="dialog" aria-label="Stroke settings" tabIndex={-1}>
    <div className="design-stroke-settings-header" onPointerDown={dragHeader}><h2>Stroke settings</h2><button type="button" aria-label="Close" onClick={close}><PaintEditorIcon name="close" /></button></div>
    <div className="design-stroke-settings-body">
      <div className="design-stroke-settings-modes" role="radiogroup" aria-label="Stroke Type">
        {type?.options.map((option, index) => <button key={option.value} type="button" role="radio" aria-checked={type.value === option.value}
          className={`design-stroke-settings-radio${type.value === option.value ? ' is-active' : ''}`} disabled={!type.enabled}
          tabIndex={type.value === option.value ? 0 : -1} onClick={() => command({ kind: 'choice', id: type.id, value: option.value })}
          onKeyDown={event => {
            if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key) || !type.enabled || event.nativeEvent.isComposing) return;
            event.preventDefault();event.stopPropagation();
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? type.options.length - 1
              : (index + (['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : -1) + type.options.length) % type.options.length;
            const nextOption = type.options[next];if (!nextOption) return;
            command({ kind: 'choice', id: type.id, value: nextOption.value });
            (event.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus({ preventScroll: true });
          }}><span>{option.label}</span></button>)}
      </div>
      {settings.mode === 'BASIC' && <>{choice('set-stroke-style')}{fields}{choice('set-stroke-width-profile')}</>}
      {settings.mode === 'DYNAMIC' && <>{fields}
        <StrokeSettingsEndpoints choices={settings.endpoints} command={command} menu={menu} changeMenu={changeMenu} />
      </>}
      {settings.mode === 'BRUSH' && <>
        {brush && <StrokeBrushPicker choice={brush} groups={settings.brushGroups || []} preview={settings.brushPreview}
          scatter={settings.fields.length > 0} command={command} menu={menu} changeMenu={changeMenu} />}
        {direction && <StrokeDirectionControl choice={direction} command={command} />}{fields}
        <div className="design-stroke-settings-divider design-stroke-settings-divider--brush" role="separator" />
        {choice('set-stroke-width-profile')}
      </>}
    </div>
  </div>;
}
