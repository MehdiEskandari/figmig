import type { ReactNode } from 'react';
export function AccountEntryTemplate({ children, loading, message }: { children: ReactNode; loading: boolean; message: { kind: 'error' | 'info'; text: string } | null }) {
  return <div className="root"><main className="card" id="invite-card" aria-labelledby={loading ? 'entry-logo' : 'entry-title'}>
    <h1 id="entry-logo" className="logo">F I G M I G</h1>
    <div id="invite-body">{children}</div>
    <p id="invite-msg" className={message?.kind === 'error' ? 'msg-error' : 'msg-info'} hidden={!message} role={message?.kind === 'error' ? 'alert' : 'status'} aria-live={message?.kind === 'error' ? 'assertive' : 'polite'}>{message?.text}</p>
  </main></div>;
}
