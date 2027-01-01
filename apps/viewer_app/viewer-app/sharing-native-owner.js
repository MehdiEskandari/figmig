import { createSharingReactAdapter } from './sharing-react-adapter.js';

const text = value => String(value ?? '');
const unavailable = Object.freeze({ scopeKey: '', pageId: '', permissionKey: '', available: false, prototype: false, documentId: '', workspaceId: '', projectId: '', canInvite: false, canReview: false, canManagePublic: false });

/** The shared editor/player boundary publishes metadata, never document or UI
 * state. A cold bootstrap must not evaluate late native selection/branch data. */
export function createSharingNativeOwner({ isReady, hasHost, getViewerContext, getAccess, getPageId, isPrototypePlayback, getScopeKey, getIdentity, getFileName, getManifestMeta, getLink, getEmbedCode, closePeers, apiFetch, copyText, deleteComment, commitLocation, renderRequestBadge, markCommentPromptSeen, hint, focusTrigger, editorUi }) {
  function context() {
    if (!isReady() || !hasHost()) return unavailable;
    const viewer = getViewerContext(), access = getAccess() || {};
    const role = text(access.role || viewer.yourRole).toLowerCase();
    const canReview = ['owner', 'editor'].includes(role) && access.mode !== 'static' && access.reason !== 'permission_refresh';
    return Object.freeze({ scopeKey: text(getScopeKey()), pageId: text(getPageId()), permissionKey: JSON.stringify([role, access.mode || '', access.reason || '', access.canEdit === true]), available: true, prototype: isPrototypePlayback() === true, documentId: text(viewer.documentId), workspaceId: text(viewer.workspaceId), projectId: text(viewer.projectId), canInvite: role === 'owner' && canReview, canReview, canManagePublic: canReview });
  }
  function snapshot() {
    const live = context();
    if (!live.available) return { fileName: '', role: '', identity: {}, links: {} };
    const viewer = getViewerContext(), access = getAccess() || {}, identity = getIdentity() || {}, meta = getManifestMeta() || {};
    const name = text(identity.name || 'You');
    return { fileName: text(getFileName()), role: text(access.role || viewer.yourRole || 'viewer').toLowerCase(), identity: { name, avatar: text(identity.avatar), userId: text(viewer.me?.id), prototypeName: /^(?:You|You in this file)$/i.test(name.trim()) ? text(viewer.me?.display_name || viewer.me?.email || meta.user_name || meta.author || 'You') : name }, links: { main: text(getLink(live.prototype ? 'prototype' : '')), dev: text(getLink('dev')), prototype: text(getLink('prototype')), embed: text(getEmbedCode()) } };
  }
  function current(operation) {
    const live = context(), expected = operation.context;
    return !operation.signal.aborted && operation.isCurrent() && live.available && ['scopeKey', 'pageId', 'permissionKey', 'prototype', 'documentId', 'workspaceId'].every(key => live[key] === expected[key]);
  }
  const ui = createSharingReactAdapter({ getContext: context, getSnapshot: snapshot, apiFetch, beforeOpen: closePeers, copyText,
    async deleteComment(id, operation) {
      if (!current(operation)) throw new DOMException('The sharing context changed.', 'AbortError');
      const result = await deleteComment(id, operation);
      if (!current(operation)) throw new DOMException('The sharing context changed.', 'AbortError');
      if (result === false) throw new Error('The comment could not be deleted.');
    },
    commitLocation(value, operation) {
      if (!current(operation) || value.documentId !== operation.context.documentId) return;
      commitLocation(value, operation);
    },
    requestsChanged: renderRequestBadge, markCommentPromptSeen, hint, focusTrigger, editorUi,
  });
  return Object.freeze({ ...ui, context, snapshot });
}
