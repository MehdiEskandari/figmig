import type { ReactNode } from 'react';

export function AdminPanel({ title, count, actions, children, seatRequests = false, busy = false }: { title: string; count?: number; actions?: ReactNode; children: ReactNode; seatRequests?: boolean; busy?: boolean }) {
  return <section className={`admin-panel ${seatRequests ? 'admin-panel--seat-requests' : 'admin-panel--compact'}`} aria-label={title} aria-busy={busy || undefined}>
    <div className={`admin-panel-header${seatRequests ? '' : ' admin-panel-header--inline'}`}>
      <h3>{title}{count !== undefined && <> <span className={seatRequests ? 'admin-panel-count' : 'admin-count-badge'}>{count}</span></>}</h3>{actions}
    </div>{children}
  </section>;
}
