import { Button } from '@figmig/ui';
import type { MouseEventHandler } from 'react';
import { ToolbarIcon } from '../atoms/ToolbarIcon';

export function ProductPill({ product, label, disabled, busy, readOnly, title, onClick }: {
  product: 'design' | 'figjam' | 'slides' | 'make'; label: string; disabled?: boolean; busy?: boolean; readOnly?: boolean; title?: string;
  onClick?: MouseEventHandler<HTMLButtonElement>;
}) {
  return <Button className={`product-pill${disabled ? ' is-coming-soon' : ''}${readOnly ? ' is-readonly-role' : ''}`}
    disabled={disabled || busy} aria-busy={busy || undefined} aria-disabled={disabled || busy || readOnly || false} aria-label={disabled ? `${label}, coming soon` : `New ${label} file`}
    title={disabled ? 'Coming soon' : title} data-new-design-file={product === 'design' ? '' : undefined} onClick={onClick}>
    <span className={`product-icon product-icon--${product}`} aria-hidden="true"><ToolbarIcon name={product} /><span className="product-plus"><ToolbarIcon name="plus" /></span></span><span>{label}</span>
  </Button>;
}
