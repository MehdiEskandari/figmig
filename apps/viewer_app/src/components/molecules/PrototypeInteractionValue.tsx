import type { PrototypeInteractionAddress, PrototypeInteractionValue as ValueModel } from '../../features/inspector-prototype/interaction-types';
import { PrototypeInteractionField } from '../atoms/PrototypeInteractionField';
import { prototypeInteractionControlAttributes, prototypeInteractionDraft, prototypeInteractionDraftKey, prototypeInteractionFieldLifecycle, type PrototypeInteractionContext } from './PrototypeInteractionContext';

/** Expression labels and scalar formatting come from the native projection.
 * Text/color terminals are leased by the host; a checkbox is one immediate
 * typed scalar intent. React never rewrites an expression record itself. */
export function PrototypeInteractionValue({ context, address, value, field = 'variable-value' }: {
  readonly context: PrototypeInteractionContext;
  readonly address: PrototypeInteractionAddress;
  readonly value: ValueModel;
  readonly field?: 'variable-value' | 'condition-value';
}) {
  if (!value.visible) return null;
  const disabled = !context.snapshot.editable || !value.enabled;
  const attributes = prototypeInteractionControlAttributes(value, address);
  if (value.resolvedType === 'BOOLEAN') return <label className="prototype-interaction-variable-boolean">
    <input type="checkbox" aria-label={value.label} checked={value.checked} disabled={disabled} {...attributes}
      onChange={event => {
        if (field === 'condition-value' && address.scope === 'root') context.onCommand({ kind: 'condition-value', authorityKey: context.snapshot.authorityKey, address, value: event.currentTarget.checked });
        else if (field === 'variable-value') context.onCommand({ kind: 'action-value', authorityKey: context.snapshot.authorityKey, address, field, value: event.currentTarget.checked });
      }} /><span>{value.booleanLabel}</span>
  </label>;
  const color = value.resolvedType === 'COLOR';
  const baseline = color ? value.hex : value.text;
  const input = <PrototypeInteractionField key={`${context.snapshot.authorityKey}:${prototypeInteractionDraftKey(address, field)}`} type={color ? 'color' : 'text'} inputMode={value.inputMode}
    aria-label={value.label} disabled={disabled} {...attributes} value={baseline}
    draftValue={prototypeInteractionDraft(context, address, field)}
    lifecycle={prototypeInteractionFieldLifecycle(context, address, field, baseline)} />;
  return color ? <label className="prototype-interaction-variable-color">{input}<span>{(prototypeInteractionDraft(context, address, field) ?? value.hex).toUpperCase()}</span></label> : input;
}
