import { Input } from '@figmig/ui';
import type { ComponentProps } from 'react';
type Props = ComponentProps<typeof Input> & { label: string };
export function AuthField({ label, ...props }: Props) {
  return <label className="q-field row no-wrap items-start q-field--filled q-input q-field--labeled modern-input q-mb-md fast-focus" style={{ direction: 'ltr' }} htmlFor={props.id}>
    <div className="q-field__inner relative-position col self-stretch"><div className="q-field__control relative-position row no-wrap" tabIndex={-1}>
      <div className="q-field__control-container col relative-position row no-wrap q-anchor--skip">
        <Input type="text" className="q-field__native q-placeholder" placeholder={props['aria-label'] || label} {...props}/>
        <div className="q-field__label no-pointer-events absolute ellipsis">{label}</div>
      </div>
    </div></div>
  </label>;
}
