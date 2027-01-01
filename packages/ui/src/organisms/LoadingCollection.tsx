import type { ReactNode } from 'react';

interface LoadingCollectionProps {
  label: string;
  statusClassName?: string;
  children: ReactNode;
}

export function LoadingCollection({ label, statusClassName, children }: LoadingCollectionProps) {
  return <>
    <div className={statusClassName} role="status" aria-live="polite">{label}</div>
    {children}
  </>;
}
