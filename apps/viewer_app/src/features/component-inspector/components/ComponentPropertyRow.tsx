import type { ComponentProperty } from '../types';
import { ComponentButton, ComponentField } from './ComponentField';
import { ComponentIcon } from './ComponentIcon';
export function ComponentPropertyRow({ property: row, editable, variant, instance, rename, value, open, remove }: {
  property: ComponentProperty; editable: boolean; variant: boolean; instance: boolean;
  rename(value: string): void; value(value: string, checked?: boolean): void;
  open(kind: 'edit' | 'values' | 'variables', anchor: HTMLElement): void; remove(): void;
}) {
  const field = row.type === 'VARIANT' && row.booleanValues && !row.author || ['BOOL', 'BOOLEAN'].includes(row.type)
    ? <label className="design-toggle-field design-component-prop-switch-field"><span className="design-component-prop-switch"><input type="checkbox" aria-label={row.name} disabled={!editable}
      checked={row.checked} onChange={event => value(row.booleanValues ? event.currentTarget.checked ? row.booleanValues.trueValue : row.booleanValues.falseValue : '', event.currentTarget.checked)} /><span className="design-component-prop-switch-visual" aria-hidden="true" /></span></label>
    : row.type === 'VARIANT'
      ? <label className="design-form-field"><span className="design-label">Value</span><span className="design-component-variant-value-edit-shell">
        {row.author || !row.options.length ? <ComponentField className="design-component-variant-value-input" label={`Edit property value for ${row.name}`} value={row.value} disabled={!editable} commit={value} />
          : <button className="design-component-variant-value-control" type="button" role="combobox" aria-label={`Edit property value for ${row.name}`} aria-haspopup="listbox" disabled={!editable}
            onClick={event => open('values', event.currentTarget)}><span className="design-component-variant-value-label">{row.value || 'Default'}</span><span className="design-component-variant-value-caret"><ComponentIcon name="caretDown" /></span></button>}
        {row.author && <button className="design-component-variant-value-caret" type="button" title="Show values" aria-label={`Show values for ${row.name}`} disabled={!editable} onClick={event => open('values', event.currentTarget)}><ComponentIcon name="caretDown" /></button>}
      </span></label>
      : ['SYMBOL_ID', 'INSTANCE_SWAP'].includes(row.type)
        ? <label className="design-form-field"><span className="design-label">Swap target</span>{row.options.length
          ? <select aria-label={row.name} disabled={!editable} value={row.value} onChange={event => value(event.currentTarget.value)}>{row.options.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}</select>
          : <input aria-label={row.name} value={row.label} readOnly />}</label>
        : <label className="design-form-field"><span className="design-label">Value</span><ComponentField label={row.name} value={row.value} multiline={['TEXT', 'TEXT_DATA'].includes(row.type)} type={['NUMBER', 'FLOAT'].includes(row.type) ? 'number' : 'text'} disabled={!editable} commit={value} /></label>;
  return <div className={`design-component-prop-row${instance ? ' design-component-instance-prop-row' : variant ? ' design-current-variant-row' : ''}`} data-component-property-row={row.id} data-component-property-path={row.path || undefined}>
    {instance ? <div className="design-component-instance-prop-name" title={row.name}>{row.name}</div>
      : <span className={variant ? '' : 'design-component-prop-name-edit-shell'}>
        {!variant && <span className="design-component-prop-icon" aria-hidden="true"><ComponentIcon name={row.type === 'VARIANT' ? 'componentPropVariant' : ['BOOL', 'BOOLEAN'].includes(row.type) ? 'componentPropBoolean' : ['INSTANCE_SWAP', 'SYMBOL_ID'].includes(row.type) ? 'componentPropSwap' : 'componentPropText'} /></span>}
        <ComponentField label={`Edit property name for ${row.name}`} className={variant ? 'design-current-variant-property-name-input' : 'design-component-prop-name-input'} value={row.name} disabled={!editable} commit={rename} />
        {row.summary && <span className="design-component-prop-value">・{row.label}</span>}
      </span>}
    {!row.summary && field}
    {row.editableDefinition && <span className="design-component-prop-actions"><ComponentButton label="Edit property" icon="componentConfiguration" disabled={!editable} popup="dialog" onClick={anchor => open('edit', anchor)} /><ComponentButton label="Delete property" icon="minus" disabled={!editable} onClick={remove} /></span>}
    {instance && (row.canBind ? <ComponentButton label={row.type === 'VARIANT' ? 'Apply variable' : `Apply variable/property to ${row.name}`} icon="applyVariable" disabled={!editable} popup="dialog"
      className={`design-component-prop-action design-component-instance-prop-variable-button${row.variable ? ' is-bound' : ''}`} onClick={anchor => open('variables', anchor)} /> : <span className="design-component-instance-prop-action-slot" />)}
  </div>;
}
