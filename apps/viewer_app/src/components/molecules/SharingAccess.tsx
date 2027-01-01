import { sharingStore as store } from '../../features/sharing/store';
import type { SharingState } from '../../features/sharing/store';
import { sharingAudience } from '../../features/sharing/policy';
import { SharingIcon } from '../atoms/SharingIcon';

export function SharingBanner({ prototype = false }: { prototype?: boolean }) {
  return <div className="share-modal-banner" role={prototype ? 'status' : undefined}>
    <div className="share-modal-banner-content"><span className="share-modal-banner-icon" aria-hidden="true"><SharingIcon name="info" /></span><span className="share-modal-banner-message">To invite people to edit, move this draft into your projects.</span></div>
    <button className="share-modal-banner-button" type="button" data-share-modal-action="move-file" onClick={() => prototype ? store.getState().close() : store.getState().showMove()}>Move file</button>
  </div>;
}
export function SharingEditRequests({ state }: { state: SharingState }) {
  const rows = state.context?.canReview ? state.requests.filter(row => row.status === 'pending') : [];
  if (!rows.length) return null;
  return <section className="share-modal-edit-requests" aria-label="Edit access requests">{rows.map(row => {
    const name = row.name || row.email || 'Viewer', busy = state.decisionId === row.id;
    return <div className="share-modal-edit-request-row" data-edit-request-row={row.id} key={row.id}>
      <span className="share-modal-edit-request-avatar-wrap" aria-hidden="true"><span className="share-modal-edit-request-avatar">{row.avatar ? <img src={row.avatar} alt="" decoding="async" /> : name.trim().charAt(0).toUpperCase() || '?'}</span><span className="share-modal-edit-request-dot" /></span>
      <span className="share-modal-edit-request-main"><span className="share-modal-edit-request-copy"><span className="share-modal-edit-request-title"><strong>{name}</strong> wants to edit</span><span className="share-modal-edit-request-email">{row.email}</span></span>
        <span className="share-modal-edit-request-actions" role="group" aria-label={`${name} wants to edit`}>
          <button className="share-modal-edit-request-action" type="button" data-edit-request-action="deny" data-edit-request-id={row.id} disabled={!!state.decisionId} onClick={() => void state.decide(row.id, 'deny')}>Deny</button>
          <button className="share-modal-edit-request-action share-modal-edit-request-action--approve" type="button" data-edit-request-action="approve" data-edit-request-id={row.id} disabled={!!state.decisionId} onClick={() => void state.decide(row.id, 'approve')}>{busy ? 'Updating…' : 'Approve'}</button>
        </span>
      </span>
    </div>;
  })}</section>;
}
export function SharingToast({ value }: { value: string }) { return value ? <div className="share-modal-toast" role="status" style={{ margin: '6px 0 0', padding: '6px 10px', borderRadius: 6, background: '#2a2a2a', color: '#ddd', fontSize: 12 }}>{value}</div> : null; }
export function SharingAccess({ state }: { state: SharingState }) {
  const { context, snapshot } = state; if (!context || !snapshot) return null;
  const summary = sharingAudience(state.tokens), prototype = context.prototype;
  const publicAccess = state.publicLoaded && state.publicEnabled && context.canManagePublic && summary.audience === 'anyone';
  const audienceLabel = state.publicLoading ? 'Checking access'
    : !state.publicLoaded || (state.publicEnabled && !context.canManagePublic) ? 'File access applies'
      : publicAccess ? 'Anyone' : 'Only invited people';
  return <div className={`share-modal-access${prototype ? ' share-modal-access--prototype' : ''}`}>
    {prototype ? <h2 className="share-modal-section-title">Who has access</h2> : <h3 className="share-modal-section-title">Who has access</h3>}
    {(prototype || context.canManagePublic && state.publicEnabled) ? <div className="share-modal-access-row">
      <button className={`share-modal-audience-button${prototype ? ' share-modal-audience-button--prototype' : ''}`} type="button" data-share-modal-action={prototype ? undefined : 'audience-settings'} aria-busy={state.publicLoading} disabled={prototype || state.publicLoading} onClick={state.showSettings}>
        <span className="share-modal-audience-icon" aria-hidden="true"><SharingIcon name="globe" /></span>
        {prototype ? <span className="share-modal-audience-copy"><span className="share-modal-audience-label">{audienceLabel}</span><span className="share-modal-audience-description">Editors from the main file can also access.</span></span> : <span className="share-modal-audience-label">{audienceLabel}</span>}
        <span className="share-modal-audience-meta">{state.publicLoading ? 'Loading…' : publicAccess ? !prototype && summary.role === 'editor' ? 'can edit' : 'can view' : ''}{!prototype && <SharingIcon name="chevron" />}</span>
      </button>
    </div> : context.canInvite && state.publicLoaded ? <div className="share-modal-access-row" role="status"><span className="share-modal-audience-label">Invite-only beta</span><span className="share-modal-audience-meta">Public links are off</span></div> : null}
    <div className="share-modal-user-row"><span className="share-modal-user-avatar" aria-hidden="true">{snapshot.identity.avatar && <img src={snapshot.identity.avatar} alt="" decoding="async" />}</span><span className="share-modal-user-name">{prototype ? snapshot.identity.prototypeName : snapshot.identity.name} <span>(you)</span></span><span className="share-modal-user-role">{snapshot.role || 'viewer'}</span></div>
    {!prototype && (state.membersLoading && !state.members.length ? <div className="share-modal-user-row" style={{ opacity: .55 }}>Loading shared access…</div> : state.members.filter(row => row.id !== snapshot.identity.userId).map(row => {
      const label = row.name || row.email || row.id.slice(0, 8);
      return <div className="share-modal-user-row" data-share-row="" data-principal-id={row.id} key={row.id}><span className="share-modal-user-avatar share-modal-user-avatar--initial" aria-hidden="true">{label.charAt(0).toUpperCase()}</span><span className="share-modal-user-name">{label}{row.email && <> <span className="share-modal-user-email">({row.email})</span></>}</span>
        {context.canInvite ? <><select className="share-modal-role-select" data-share-role-select={row.id} aria-label={`Access for ${label}`} value={row.role} disabled={state.aclBusy} onChange={event => void state.updateMember(row.id, event.target.value === 'editor' ? 'editor' : 'viewer')}><option value="viewer">can view</option><option value="editor">can edit</option></select><button type="button" className="share-modal-remove" data-share-remove={row.id} aria-label="Remove access" disabled={state.aclBusy} onClick={() => void state.updateMember(row.id, null)}>Remove</button></> : <span className="share-modal-user-role">{row.role}</span>}
      </div>;
    }))}
  </div>;
}
