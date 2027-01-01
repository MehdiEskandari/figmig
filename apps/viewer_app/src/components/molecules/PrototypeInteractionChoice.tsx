import type { PrototypeInteractionAddress, PrototypeInteractionControl, PrototypeInteractionMenuKind, PrototypeInteractionOption, PrototypeInteractionMenus } from '../../features/inspector-prototype/interaction-types';
import { PrototypeInteractionMenu } from './PrototypeInteractionMenu';
import { prototypeInteractionControlAttributes, type PrototypeInteractionContext } from './PrototypeInteractionContext';

export function PrototypeInteractionChoice({ context, address, control, value, valueLabel, options, menuKind, menus, choose, icon, customBezier, nativeSelect = false }: {
  readonly context: PrototypeInteractionContext;
  readonly address: PrototypeInteractionAddress | null;
  readonly control: PrototypeInteractionControl;
  readonly value: string;
  readonly valueLabel: string;
  readonly options: readonly PrototypeInteractionOption[];
  readonly menuKind?: PrototypeInteractionMenuKind;
  readonly menus?: PrototypeInteractionMenus;
  readonly choose: (value: string) => void;
  readonly icon?: string;
  readonly customBezier?: boolean;
  readonly nativeSelect?: boolean;
}) {
  if (!control.visible) return null;
  if (!nativeSelect && (address?.scope !== 'branch' || menuKind === 'action') && menuKind && menus) return <PrototypeInteractionMenu
    context={context} address={address} control={control} menu={menus[menuKind]}
    valueLabel={valueLabel} icon={icon} choose={choose} customBezier={customBezier} />;
  return <select aria-label={control.label} value={value} disabled={!context.snapshot.editable || !control.enabled}
    {...prototypeInteractionControlAttributes(control, address)} onChange={event => choose(event.currentTarget.value)}>
    {options.filter(option => option.visible).map((option, index) => <option key={`${option.value}-${index}`} value={option.value} disabled={option.disabled}>{option.label}</option>)}
  </select>;
}
