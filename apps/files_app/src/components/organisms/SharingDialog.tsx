import { useLayoutEffect, useRef } from 'react';
import { useStore } from 'zustand';
import { Button, DialogSurface, Input, MenuSurface } from '@figmig/ui';
import type { createSharingStore } from '../../features/sharing/sharing-store';
import { SharingRolePicker } from '../molecules/SharingRolePicker';
import { ProjectMemberRow } from '../molecules/ProjectMemberRow';
import { DialogCloseIcon } from '../atoms/DialogCloseIcon';
import { AdminIcon } from '../atoms/AdminIcon';

export function SharingDialog({ store, dismiss }: { store: ReturnType<typeof createSharingStore>; dismiss(): void }) {
  const state = useStore(store); const { model, busy, loading, error, loadError, status, draft, role, menu, links, members, results } = state;
  const gear = useRef<HTMLButtonElement>(null); const menuRoot = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (menu === 'settings') menuRoot.current?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus(); }, [menu]);
  useLayoutEffect(() => {
    // Removing a keyed row must not strand keyboard focus on the inert page.
    if (status && body.current && !body.current.closest('[inert]') && document.activeElement === document.body) body.current.querySelector<HTMLElement>('input')?.focus();
  }, [status]);
  if (!model) return null;
  const project = model.kind === 'project'; const locked = !model.canManage || !!busy || loading;
  const link = links.find(item => item.role === role);
  const dismissMenu = () => { state.setMenu(''); gear.current?.focus(); };
  const inviteForm = <form className={project ? 'project-share-invite-row' : 'all-projects-share-email-row'} onSubmit={event => { event.preventDefault(); void state.invite(); }}>
    <Input className={project ? 'project-share-email-input' : 'all-projects-share-email-input'} value={draft} readOnly={!!busy} disabled={!model.canManage} placeholder="Add email addresses" aria-label="Email addresses" data-project-share-email={project ? '' : undefined} data-all-projects-share-email={!project ? '' : undefined} onChange={event => state.edit(event.target.value)} />
    {project && <select className="sharing-role-select" aria-label="Invitation role" value={role} disabled={locked} onChange={event => state.selectRole(event.target.value === 'viewer' ? 'viewer' : 'editor')}><option value="viewer">can view</option><option value="editor">can edit</option></select>}
    <Button className={project ? 'project-share-invite' : 'all-projects-share-invite'} type="submit" data-project-share-invite={project ? '' : undefined} data-all-projects-share-invite={!project ? '' : undefined} aria-disabled={locked} disabled={!model.canManage} >{busy === 'invite' ? 'Inviting…' : 'Invite'}</Button>
  </form>;
  return <div className={`all-projects-share-layer${project ? ' project-share-layer' : ''}`} role="presentation" data-renderer="react" onClick={event => { if (event.target === event.currentTarget) dismiss(); }}>
    <DialogSurface className={`all-projects-share-modal${project ? ' project-share-modal' : ''}`} aria-labelledby="sharing-title" initialFocus={model.canManage ? '[aria-label="Email addresses"]' : '[data-close-all-projects-share]'} onDismiss={dismiss} onClick={event => {
      const target = event.target as HTMLElement;
      if (menu && !target.closest('.all-projects-share-permission-wrap, .all-projects-share-link-label-row')) state.setMenu('');
    }}>
      <header className={project ? 'project-share-head' : 'all-projects-share-head'}><h2 id="sharing-title">{project ? 'Share this project' : `Invite other members to ${model.workspaceName}`}</h2>
        {project && <Button className="project-share-copy-link" data-project-share-copy="" aria-disabled={!!busy} onClick={() => void state.copy(model.projectUrl)}>Copy link</Button>}
        <Button className={`all-projects-share-close${project ? ' project-share-close' : ''}`} aria-label="Close" data-close-all-projects-share="" onClick={dismiss}><DialogCloseIcon /></Button>
      </header>
      <div className={project ? 'project-share-body' : 'all-projects-share-body'} ref={body}>
        {project ? <>
          {inviteForm}
          {!model.canManage && <p className="sharing-note">Only team editors and admins can manage project members.</p>}
          <div className="project-share-access-title">Who has access</div>
          <Button className="project-share-access-row" data-project-share-access="" aria-expanded={state.accessExpanded} aria-controls="project-workspace-access" onClick={state.showAccess}><AdminIcon name="people" /><span className="project-share-access-copy"><strong>Anyone in {model.workspaceName}</strong></span><span className="project-share-access-role">can access</span><span aria-hidden="true">{state.accessExpanded ? '−' : '+'}</span></Button>
          {state.accessExpanded && <p className="sharing-note" id="project-workspace-access">Team members inherit project access from their team role. Removing a project membership does not remove that team access.</p>}
          <div className="project-share-roster" aria-label="Project members">{members.map(member => <ProjectMemberRow key={member.user_id} member={member} canManage={model.canManage} busy={!!busy} removing={state.removingId === member.user_id} requestRemove={state.requestRemove} change={(id, role) => void state.changeMember(id, role)} />)}</div>
          {!loading && !loadError && !members.length && <p className="sharing-note">No additional project members.</p>}
        </> : <>
          <p className="all-projects-share-warning"><span aria-hidden="true">!</span><span>Anyone with an active invite link can join this team with its selected role.</span></p>
          <p className="all-projects-share-info"><span aria-hidden="true">ⓘ</span><span>New links are shown once. Resetting a link replaces its previous version.</span></p>
          {!model.canManage && <p className="sharing-note">Only team admins can invite people or manage invite links.</p>}
          <div className="all-projects-share-link-label-row"><span className="all-projects-share-link-label">Invite link</span>
            <Button ref={gear} className="all-projects-share-settings-button" aria-label="Team invite link settings" aria-haspopup="menu" aria-expanded={menu === 'settings'} disabled={!model.canManage || loading || !!loadError} aria-disabled={!!busy} data-all-projects-share-settings-toggle="" onClick={() => state.setMenu(menu === 'settings' ? '' : 'settings')}><AdminIcon name="settings" /></Button>
            {menu === 'settings' && <div ref={menuRoot}><MenuSurface className="all-projects-share-settings-menu" role="menu" onDismiss={dismissMenu}><Button className="all-projects-share-settings-item" role="menuitem" data-all-projects-share-settings-action="reset" onClick={() => { dismissMenu(); void state.createLink(); }}>{link ? 'Reset invite link' : 'Create invite link'}</Button><Button className="all-projects-share-settings-item" role="menuitem" data-all-projects-share-settings-action="disable" disabled={!links.length} onClick={() => { dismissMenu(); void state.disableLinks(); }}>Turn off invite links</Button></MenuSurface></div>}
          </div>
          <div className="all-projects-share-link-row"><div className="all-projects-share-link-shell"><div className="all-projects-share-link-value" title={link?.shareUrl || ''}>{link?.shareUrl || (link ? 'Reset to create a copyable link' : 'No invite link')}</div><SharingRolePicker role={role} open={menu === 'permission'} disabled={locked} toggle={open => state.setMenu(open ? 'permission' : '')} select={state.selectRole} /></div>
            <Button className="all-projects-share-copy" data-all-projects-share-copy="" aria-disabled={locked || !!loadError} onClick={() => { if (!locked && !loadError) void (link?.shareUrl ? state.copy(link.shareUrl) : state.createLink()); }}>{link?.shareUrl ? 'Copy link' : link ? 'Reset link' : 'Create link'}</Button>
          </div>
          <div className="all-projects-share-email-label">Invite by email</div>{inviteForm}
        </>}
        {loading && <p className="sharing-note" role="status">Loading…</p>}
        {loadError && <div className="sharing-error" role="alert">{loadError} <Button className="sharing-text-button" data-sharing-retry="" onClick={() => void state.load()}>Retry</Button></div>}
        {error && <p className="sharing-error" role="alert">{error}</p>}
        {status && <p className="sharing-note" role="status">{status}</p>}
        {results.length > 0 && <ul className="sharing-results" aria-label="Invitation results">{results.map(result => <li key={result.email} data-invite-result={result.kind}><strong>{result.email}</strong><span>{result.message}</span>{result.url && <Button className="sharing-text-button" aria-label={`Copy invitation for ${result.email}`} aria-disabled={!!busy} onClick={() => void state.copy(result.url!)}>Copy invitation link</Button>}</li>)}</ul>}
      </div>
    </DialogSurface>
  </div>;
}
