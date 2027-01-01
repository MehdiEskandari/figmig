import { useLayoutEffect } from 'react';
import { useStore } from 'zustand';
import { Button, DialogSurface } from '@figmig/ui';
import type { createProjectActionsStore } from '../../features/project-actions/store';
import { BulkActionIcon } from '../atoms/BulkActionIcon';
import { ProjectDestinationList } from '../organisms/ProjectDestinationList';
import { CreateProjectForm } from '../organisms/CreateProjectForm';
import './project-actions.css';
export function ProjectActionsDialog({ store, dismiss, upgrade }: { store: ReturnType<typeof createProjectActionsStore>; dismiss(): void; upgrade(): void }) {
  const s = useStore(store), form = s.kind === 'create' || s.creating;
  const focus = form ? '#project-action-name' : s.kind === 'move' ? '#project-picker-search' : '[data-project-gate-continue]';
  useLayoutEffect(() => { if (s.kind) document.querySelector<HTMLElement>(focus)?.focus({preventScroll:true}); }, [s.kind, form, focus]);
  if (!s.kind) return null;
  return <div className={`project-settings-layer project-actions-layer ${s.kind === 'move' ? 'project-picker-root' : ''}`} role="presentation" data-renderer="react" onClick={event => { event.stopPropagation(); if(event.target === event.currentTarget)dismiss(); }}>
    <DialogSurface className="project-settings-modal project-actions-modal" aria-labelledby="project-actions-title" initialFocus={focus} onDismiss={dismiss}>
      <header className="project-settings-head"><h2 id="project-actions-title">{s.kind === 'quota' ? 'Need more projects?' : form ? 'New project' : `Move file ${s.document?.title || ''}`}</h2><Button className="project-settings-close" aria-label="Close" onClick={dismiss}><BulkActionIcon kind="close" /></Button></header>
      <div className="project-settings-body project-actions-body" aria-busy={s.busy || s.loading}>
        {s.scope?.name && <p className="project-actions-workspace">In {s.scope.name}</p>}
        {s.error && <p className="project-settings-error" role="alert">{s.error}</p>}
        {!s.canWrite() && <p role="status">Editor access to the workspace{ s.document ? ' and file' : ''} is required.</p>}
        {s.limit && <Button className="project-settings-button project-settings-button--secondary" onClick={upgrade}>View plans</Button>}
        {s.kind === 'quota' ? <><p>Your workspace’s plan limits the number of projects. You can continue creating a project or review available plans.</p><div className="project-settings-form-actions"><Button className="project-settings-button project-settings-button--secondary" onClick={upgrade}>View plans</Button><Button className="project-settings-button project-settings-button--primary" data-project-gate-continue="" aria-disabled={!s.canWrite()} onClick={s.beginCreate}>Continue</Button></div></> : form ? <CreateProjectForm store={store} dismiss={dismiss} /> : <><ProjectDestinationList store={store} /><div className="project-settings-form-actions"><Button className="project-settings-button project-settings-button--secondary" aria-disabled={s.busy || !s.canWrite()} onClick={s.beginCreate}>+ New project</Button><Button className="project-settings-button project-settings-button--secondary" onClick={dismiss}>Cancel</Button><Button className="project-settings-button project-settings-button--primary" data-project-picker-move="" aria-disabled={s.busy || s.loading || !s.canWrite() || s.selected === undefined || s.selected === s.document?.projectId} onClick={() => void s.move()}>{s.busy ? 'Moving…' : 'Move'}</Button></div></>}
      </div>
    </DialogSurface>
  </div>;
}
