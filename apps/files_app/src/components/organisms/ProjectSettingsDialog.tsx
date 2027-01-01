import { useStore } from 'zustand';
import { Button, DialogSurface, Input } from '@figmig/ui';
import { projectSettingsStore } from '../../features/projects/project-settings-store';
import { BulkActionIcon } from '../atoms/BulkActionIcon';
import { ProjectSettingsIcon } from '../atoms/ProjectSettingsIcon';

export function ProjectSettingsDialog({ dismiss, submit }: { dismiss(): void; submit(): void }) {
  const { model, page, draft, busy, error, navigate, edit } = useStore(projectSettingsStore);
  if (!model) return null;
  const overview = page === 'overview';
  const title = { overview: 'Settings', name: 'Name', description: 'Description', trash: 'Move project to trash' }[page];
  const focus = overview ? '[data-close-project-settings]' : page === 'trash' ? '[data-project-settings-confirm-trash]' : '[data-project-settings-input]';
  return <div className="project-settings-layer" role="presentation" data-renderer="react" onClick={event => { if (event.target === event.currentTarget) dismiss(); }}>
    <DialogSurface className="project-settings-modal" aria-labelledby="project-settings-title" aria-busy={busy} initialFocus={focus} onDismiss={dismiss}>
      <header className="project-settings-head">
        {!overview && <Button className="project-settings-back" aria-label="Back" data-project-settings-subpage="overview" disabled={busy} onClick={() => navigate('overview')}><ProjectSettingsIcon kind="back" /></Button>}
        <h2 id="project-settings-title">{title}</h2>
        <Button className="project-settings-close" aria-label="Close" data-close-project-settings="" onClick={dismiss}><BulkActionIcon kind="close" /></Button>
      </header>
      <div className="project-settings-body">
        {overview ? <div className="project-settings-options">
          {(['name', 'description'] as const).map(field => <Button key={field} className="project-settings-option" data-project-settings-subpage={field} disabled={!model.canEdit} onClick={() => navigate(field)}>
            <span className="project-settings-option-copy"><span className="project-settings-option-label">{field === 'name' ? 'Name' : 'Description'}</span><span className="project-settings-option-description">{field === 'name' ? model.name : model.description || 'Files in your team project can be accessed by any team member.'}</span></span>
            <span className="project-settings-option-arrow" aria-hidden="true"><ProjectSettingsIcon kind="arrow" /></span>
          </Button>)}
          <Button className="project-settings-option project-settings-option--trash" data-project-settings-trash="" disabled={!model.canTrash} onClick={() => navigate('trash')}><span className="project-settings-option-copy"><span className="project-settings-option-label">Move to trash</span></span></Button>
        </div> : <form className={page === 'trash' ? 'project-settings-trash-confirm' : 'project-settings-form'} onSubmit={event => { event.preventDefault(); submit(); }}>
          {page === 'trash' ? <><p>You&apos;re about to move the project <strong>{model.name}</strong> to trash.</p><p>You can always restore it later from the <strong>Trash</strong> section.</p></>
            : <label className="project-settings-field"><span>{title}</span>{page === 'name'
              ? <Input className="project-settings-input" aria-label="Project name" data-project-settings-input="name" aria-invalid={!!error} aria-describedby={error ? 'project-settings-error' : undefined} value={draft} readOnly={busy} onChange={event => edit(event.target.value)} />
              : <textarea className="project-settings-textarea" aria-label="Project description" data-project-settings-input="description" aria-invalid={!!error} aria-describedby={error ? 'project-settings-error' : undefined} value={draft} readOnly={busy} onChange={event => edit(event.target.value)} />}</label>}
          {error && <p className="project-settings-error" id="project-settings-error" role="alert">{error}</p>}
          <div className="project-settings-form-actions">
            <Button className="project-settings-button project-settings-button--secondary" data-project-settings-subpage="overview" disabled={busy} onClick={() => navigate('overview')}>Cancel</Button>
            <Button type="submit" className="project-settings-button project-settings-button--primary" data-project-settings-save={page !== 'trash' ? '' : undefined} data-project-settings-confirm-trash={page === 'trash' ? '' : undefined} aria-disabled={busy || (page === 'trash' ? !model.canTrash : !model.canEdit)}>{busy ? 'Saving…' : page === 'trash' ? 'Move project to trash' : 'Save'}</Button>
          </div>
        </form>}
      </div>
    </DialogSurface>
  </div>;
}
