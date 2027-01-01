import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { useStore } from 'zustand';
import { DialogSurface } from '@figmig/ui';
import { sharingStore as store } from '../../features/sharing/store';
import type { SharingState } from '../../features/sharing/store';
import { SharingIcon, type SharingIconName } from '../atoms/SharingIcon';
import { SharingAccess, SharingBanner, SharingEditRequests, SharingToast } from '../molecules/SharingAccess';
import { SharingClose, SharingEmbed, SharingMove, SharingSettings } from '../molecules/SharingForms';

function Action({ action, icon, label, onClick, secondary }: { action: string; icon: SharingIconName; label: string; onClick(): void; secondary?: ReactNode }) {
  const hasTrail = action === 'embed-code' || action === 'publish-community';
  return <div className={`share-modal-action-row${secondary ? ' share-modal-action-row--with-secondary' : ''}`}><button className="share-modal-row-main" type="button" data-share-modal-action={action} onClick={onClick}><span className="share-modal-row-icon" aria-hidden="true"><SharingIcon name={icon} /></span><span className="share-modal-row-label">{label}</span>{hasTrail && <span className="share-modal-row-trail" aria-hidden="true"><SharingIcon name="chevron" /></span>}</button>{secondary}</div>;
}
function Main({ state }: { state: SharingState }) {
  const prototype = state.context?.prototype;
  return <><section className="share-modal-card share-modal-card--top"><div className="share-modal-header"><div className="share-modal-header-title"><h2 className="share-modal-title" id="share-modal-title">Share this {prototype ? 'prototype' : 'file'}</h2></div><div className="share-modal-header-actions">
    <button className={`share-modal-link-button${prototype && state.copyConfirmed ? ' share-modal-link-button--confirmed' : ''}`} type="button" role={prototype && state.copyConfirmed ? 'status' : undefined} aria-live={prototype && state.copyConfirmed ? 'polite' : undefined} data-share-modal-action="copy-link" onClick={() => void state.copy('main')}>{!(prototype && state.copyConfirmed) && <SharingIcon name="link" />}<span>{state.copyConfirmed ? prototype ? 'Link copied!' : 'Copied' : 'Copy link'}</span></button>{!prototype && <SharingClose />}
  </div></div><div className="share-modal-main">
    {(prototype || state.context?.canInvite) && !state.context?.projectId && <SharingBanner prototype={prototype} />}
    {!prototype && <><SharingEditRequests state={state} />{state.context?.canInvite && <form className="share-modal-invite-row" data-share-invite-form="" onSubmit={event => { event.preventDefault(); void state.invite(); }}><input className="share-modal-invite-input" type="email" role="combobox" aria-autocomplete="list" placeholder="Add comma separated emails to invite" aria-label="Add comma separated emails to invite" data-share-invite-input="" value={state.draft} disabled={state.aclBusy} onChange={event => state.setDraft(event.target.value)} /><button className="share-modal-invite-button" type="submit" disabled={state.aclBusy || !state.draft.trim()}>{state.aclBusy ? 'Inviting…' : 'Invite'}</button></form>}<SharingToast value={state.toast} /></>}
    <SharingAccess state={state} />
  </div></section><section className="share-modal-card share-modal-card--bottom"><div className="share-modal-actions">
    {!prototype && <>{state.context?.canInvite && <Action action="publish-community" icon="community" label="Publish to Community" onClick={() => state.hint('community')} />}<Action action="copy-dev-link" icon="dev" label="Copy Dev Mode link" onClick={() => void state.copy('dev')} /><Action action="copy-prototype-link" icon="prototype" label="Copy prototype link" onClick={() => void state.copy('prototype')} secondary={state.context?.canReview ? <button className="share-modal-row-secondary" type="button" data-share-modal-action="prototype-settings" aria-label="Open prototype settings" onClick={() => state.hint('prototype')}><SharingIcon name="settings" /></button> : undefined} /></>}
    <Action action="embed-code" icon="embed" label="Get embed code" onClick={state.showEmbed} />
  </div></section>{prototype && <SharingClose prototype />}</>;
}
function CommentPrompt({ state }: { state: SharingState }) { return <section className="share-modal-card prototype-comment-prompt"><h1 className="prototype-comment-prompt-title" id="prototype-comment-prompt-title">Move this file to a project to add collaborators</h1><button className="share-modal-close-button prototype-comment-prompt-close" type="button" data-share-modal-action="close" aria-label="Close" onClick={() => state.close(true)}><SharingIcon name="close" /></button><p className="prototype-comment-prompt-copy">If you'd like to invite people to edit this file with you, first move it to a project that's in a team.</p><div className="prototype-comment-prompt-actions"><a className="prototype-comment-prompt-button" href="/design/assets/help.html#sharing" target="_blank" rel="noreferrer">Learn more</a><button className="prototype-comment-prompt-button prototype-comment-prompt-button--primary" type="button" data-share-modal-action="comment-move-file" onClick={state.moveFromComment}>Move</button></div></section>; }
function CommentDelete({ state }: { state: SharingState }) { return <section className="share-modal-card comment-delete-confirm"><h1 className="comment-delete-confirm-title" id="comment-delete-title">You sure?</h1><p className="comment-delete-confirm-copy" id="comment-delete-copy">Deleting this comment will also remove all its replies.</p><SharingToast value={state.toast} /><div className="comment-delete-confirm-actions"><button className="comment-delete-confirm-button" type="button" data-share-modal-action="comment-delete-cancel" onClick={() => state.close()}>Cancel</button><button className="comment-delete-confirm-button comment-delete-confirm-button--primary" type="button" data-share-modal-action="comment-delete-confirm" disabled={state.deleteBusy} onClick={() => void state.confirmDelete()}>Delete</button></div></section>; }

export function SharingDialog() {
  const state = useStore(store), wrapper = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const host = wrapper.current?.parentElement; if (!host) return;
    host.hidden = !state.open; host.classList.toggle('share-modal-root--comment-delete', state.open && state.view === 'comment-delete');
    const trigger = document.getElementById('inspector-share-trigger'); trigger?.setAttribute('aria-expanded', String(state.open));
    return () => { host.hidden = true; host.classList.remove('share-modal-root--comment-delete'); trigger?.setAttribute('aria-expanded', 'false'); };
  }, [state.open, state.view]);
  useLayoutEffect(() => {
    const ticket = state.focus; if (!ticket) return;
    const frame = requestAnimationFrame(() => {
      const current = store.getState();
      if (ticket.target === 'return') { current.restoreFocus(ticket.sequence); return; }
      if (!current.canApplyFocus(ticket.sequence)) { current.consumeFocus(ticket.sequence); return; }
      const selector = { main: current.context?.prototype ? '[data-share-modal-action="copy-link"]' : '[data-share-invite-input]:not(:disabled)', settings: '[data-share-modal-action="settings-back"]', embed: '[data-share-embed-textarea]', move: '[data-share-move-search]', shell: '[data-share-modal-shell]', copy: '[data-share-modal-action="copy-link"]' }[ticket.target];
      const target = wrapper.current?.querySelector<HTMLElement>(selector) || wrapper.current?.querySelector<HTMLElement>('[data-share-modal-shell]');
      if (target?.isConnected && !target.closest('[hidden],[inert]') && target.getClientRects().length) { target.focus({ preventScroll: true }); if (ticket.target === 'embed' && target instanceof HTMLTextAreaElement) target.select(); }
      current.consumeFocus(ticket.sequence);
    });
    return () => cancelAnimationFrame(frame);
  }, [state.focus?.sequence]);
  useEffect(() => {
    if (!state.open) return;
    // Native editor Embed/Move are non-modal: their outside click continues to
    // its real target after dismissal. Modal views retain shared isolation.
    const outside = (event: MouseEvent) => { if (event.target instanceof Element && !event.target.closest('[data-share-modal-shell],#inspector-share-trigger')) store.getState().close(); };
    document.addEventListener('click', outside, true); return () => document.removeEventListener('click', outside, true);
  }, [state.open]);
  const prototype = state.context?.prototype, view = state.view;
  const modal = !!prototype || !['embed', 'move'].includes(view);
  const modifier = view === 'main' ? prototype ? '--prototype' : '' : view === 'comment-prompt' ? '--prototype-comment' : `--${view}`;
  const stackClass = `share-modal-stack${modifier ? ` share-modal-stack${modifier}` : ''}${view === 'embed' && prototype ? ' share-modal-stack--prototype-embed' : ''}`;
  const overlayModifier = view === 'comment-delete' ? '--comment-delete' : view === 'comment-prompt' ? '--prototype-comment' : prototype ? '--prototype' : '';
  const title = view === 'main' ? 'share-modal-title' : view === 'comment-delete' ? 'comment-delete-title' : view === 'comment-prompt' ? 'prototype-comment-prompt-title' : view === 'settings' ? 'share-settings-title' : view === 'move' ? 'share-move-title' : 'share-embed-title';
  const content = view === 'main' ? <Main state={state} /> : view === 'settings' ? <SharingSettings state={state} /> : view === 'embed' ? <SharingEmbed state={state} /> : view === 'move' ? <SharingMove state={state} /> : view === 'comment-prompt' ? <CommentPrompt state={state} /> : <CommentDelete state={state} />;
  return <div ref={wrapper} data-editor-sharing="react" style={{ display: 'contents' }}>{state.open && <div className={`share-modal-overlay${overlayModifier ? ` share-modal-overlay${overlayModifier}` : ''}`}>
    {modal ? <DialogSurface className={stackClass} data-share-modal-shell="" aria-labelledby={title} aria-describedby={view === 'comment-delete' ? 'comment-delete-copy' : undefined} initialFocus="[data-share-invite-input]:not(:disabled),[data-share-modal-action='copy-link']" onDismiss={() => state.close(true)}>{content}</DialogSurface> : <section className={stackClass} data-share-modal-shell="" role="dialog" aria-modal="false" aria-labelledby={title} tabIndex={-1} onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') { event.preventDefault(); state.close(true); } }}>{content}</section>}
  </div>}</div>;
}
