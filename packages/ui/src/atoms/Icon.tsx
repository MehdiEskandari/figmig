import type { ComponentPropsWithoutRef } from 'react';

export function Icon({ viewBox = '0 0 16 16', ...props }: ComponentPropsWithoutRef<'svg'>) {
  return <svg viewBox={viewBox} fill="none" aria-hidden="true" focusable="false" {...props} />;
}
