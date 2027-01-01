import type { GuideVariableForm, GuidesState } from '../../features/inspector-guides/store';
import type { StoreApi } from 'zustand';

export function InspectorGuideVariableField({ store, token, form, field, label }: {
  store: StoreApi<GuidesState>; token: string; form: GuideVariableForm; field: 'name' | 'value'; label: string;
}) {
  const invalid = field === 'name' ? form.error === 'name' || form.error === 'duplicate' : form.error === 'value';
  const input = (value: string, composing = false) => store.getState().variableInput(token, form.id, field, value, composing);
  return <div className="design-variable-binding-create-row"><span>{label}</span>
    <div className="design-variable-binding-create-control" role="group" aria-label={label}>
      <input type="text" aria-label={label} aria-invalid={invalid || undefined} value={form[field]}
        {...{ [`data-variable-binding-create-${field}`]: 'true' }} autoComplete="off" spellCheck={false}
        onChange={event => input(event.currentTarget.value, (event.nativeEvent as InputEvent).isComposing)}
        onCompositionStart={event => input(event.currentTarget.value, true)}
        onCompositionEnd={event => input(event.currentTarget.value)} />
    </div>
  </div>;
}
