import { Button, Input } from '@figmig/ui';
import { useStore } from 'zustand';
import type { createProjectActionsStore } from '../../features/project-actions/store';
export function CreateProjectForm({ store, dismiss }: { store: ReturnType<typeof createProjectActionsStore>; dismiss(): void }) {
  const s = useStore(store), moving = s.kind === 'move';
  return <form className="project-settings-form project-create-form" noValidate onSubmit={event => { event.preventDefault(); void s.create(); }}>
    <label className="project-settings-field" htmlFor="project-action-name">Project name<Input id="project-action-name" className="project-settings-input" value={s.name} readOnly={s.busy} autoComplete="off" onChange={event => s.setName(event.currentTarget.value)} /></label>
    <div className="project-settings-form-actions"><Button className="project-settings-button project-settings-button--secondary" aria-disabled={s.busy && moving} onClick={moving ? s.cancelCreate : dismiss}>{moving ? 'Back to projects' : 'Cancel'}</Button><Button type="submit" className="project-settings-button project-settings-button--primary" data-project-create-submit="" aria-disabled={s.busy || !s.canWrite()}>{s.busy ? 'Creating…' : moving ? 'Create and move' : 'Create'}</Button></div>
  </form>;
}
