import type { StrokeChoiceId, StrokeCommand, StrokeSettings as SettingsSnapshot } from '../../types';
import type { StrokeEdit } from '../../store';
import { StrokeChoice } from '../atoms/StrokeChoice';
import { StrokeField } from '../atoms/StrokeField';
import type { StrokeFieldCallbacks } from '../atoms/StrokeField';

export function StrokeSettings({ settings, edit, callbacks, command, close, menu, changeMenu }: {
  settings: SettingsSnapshot; edit: StrokeEdit | null; callbacks: StrokeFieldCallbacks;
  command(command: StrokeCommand): void; close(): void;menu:StrokeChoiceId|null;changeMenu(menu:StrokeChoiceId|null):void;
}) {
  if (!settings.open) return null;
  return <div role="dialog" aria-label="Stroke settings" tabIndex={-1} data-inspector-stroke-settings="true"
    onKeyDown={event => { event.stopPropagation();if (event.key === 'Escape' && !event.nativeEvent.isComposing && !edit?.composing && event.target === event.currentTarget) { event.preventDefault();close(); } }}>
    <div className="design-stroke-settings-header"><h2>Stroke settings</h2><button type="button" aria-label="Close" onClick={close}>×</button></div>
    <div className="design-stroke-settings-body">
      {settings.choices.map(choice => <StrokeChoice key={choice.id} choice={choice} command={command} menu={menu} changeMenu={changeMenu} />)}
      {settings.brushPreview && <img className="design-stroke-brush-sample" src={settings.brushPreview} alt={settings.choices.find(choice => choice.id === 'set-stroke-brush')?.value || ''} />}
      {settings.fields.map(field => <StrokeField key={field.id} field={field} edit={edit} callbacks={callbacks} />)}
      {settings.endpoints.map(choice => <StrokeChoice key={choice.id} choice={choice} command={command} menu={menu} changeMenu={changeMenu} />)}
      {settings.flipProfile.visible && <button type="button" disabled={!settings.flipProfile.enabled}
        onClick={() => command({ kind: 'flip-profile' })}>Flip width points</button>}
    </div>
  </div>;
}
