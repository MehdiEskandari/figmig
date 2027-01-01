import { useEffect, useRef } from 'react';
import { Button, Input } from '@figmig/ui';
export function WorkspaceNameForm({ name, busy, error, change, save, cancel }: { name: string; busy: boolean; error: string; change(value: string): void; save(): void; cancel(): void }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); input.current?.select(); }, []);
  return <form className="workspace-name-form" onSubmit={event => { event.preventDefault(); save(); }} onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); cancel(); } }}>
    <label htmlFor="workspace-display-name">Workspace display name</label>
    <Input ref={input} id="workspace-display-name" value={name} disabled={busy} aria-invalid={!!error} aria-describedby={error ? 'workspace-settings-error' : undefined} onChange={event => change(event.currentTarget.value)} />
    <div><Button type="submit" className="admin-primary-button" disabled={busy}>{busy ? 'Saving…' : 'Save name'}</Button><Button onClick={cancel} disabled={busy}>Cancel</Button></div>
  </form>;
}
