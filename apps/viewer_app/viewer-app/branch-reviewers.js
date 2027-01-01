function normalizedId(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizedCandidate(candidate) {
  const id = normalizedId(candidate?.id);
  if (!id) return null;
  const displayName = String(candidate?.displayName || candidate?.email || id).trim() || id;
  return {
    id,
    displayName,
    email: String(candidate?.email || '').trim(),
    role: String(candidate?.role || 'viewer').trim().toLowerCase() || 'viewer',
    source: String(candidate?.source || 'document'),
  };
}

export function normalizeBranchReviewerCandidates({ members = [], shares = [], selfUserId = '' } = {}) {
  const selfId = normalizedId(selfUserId);
  const candidatesById = new Map();
  const add = (candidate) => {
    const normalized = normalizedCandidate(candidate);
    if (!normalized || normalized.id === selfId) return;
    const existing = candidatesById.get(normalized.id);
    candidatesById.set(normalized.id, existing
      ? {
          ...existing,
          ...normalized,
          displayName: normalized.displayName === normalized.id ? existing.displayName : normalized.displayName,
          email: normalized.email || existing.email,
          source: existing.source === normalized.source ? existing.source : 'workspace+document',
        }
      : normalized);
  };

  for (const member of members) {
    add({
      id: member?.user_id,
      displayName: member?.display_name,
      email: member?.email,
      role: member?.role,
      source: 'workspace',
    });
  }
  for (const share of shares) {
    if (String(share?.principal_type || 'user').toLowerCase() !== 'user') continue;
    add({
      id: share?.principal_id,
      displayName: share?.display_name,
      email: share?.email,
      role: share?.role,
      source: 'document',
    });
  }

  return Array.from(candidatesById.values()).sort((left, right) => (
    left.displayName.localeCompare(right.displayName) || left.id.localeCompare(right.id)
  ));
}

async function readJsonResponse(response, label) {
  if (!response?.ok) {
    throw new Error(`${label} ${response?.status || 'failed'}`);
  }
  return response.json();
}

async function fetchWorkspaceMembers(apiFetch, workspaceId) {
  const members = [];
  let cursor = '';
  for (let page = 0; page < 20; page += 1) {
    const query = new URLSearchParams({ limit: '200' });
    if (cursor) query.set('cursor', cursor);
    const payload = await readJsonResponse(
      await apiFetch(`/v1/workspaces/${encodeURIComponent(workspaceId)}/members?${query}`),
      'workspace members',
    );
    members.push(...(Array.isArray(payload?.members) ? payload.members : []));
    cursor = normalizedId(payload?.next_cursor);
    if (!cursor) break;
  }
  return members;
}

async function fetchDocumentShares(apiFetch, documentId) {
  const payload = await readJsonResponse(
    await apiFetch(`/v1/documents/${encodeURIComponent(documentId)}/share`),
    'document shares',
  );
  return Array.isArray(payload?.shares) ? payload.shares : [];
}

/** Load real users who can access the branch's main document. */
export async function fetchBranchReviewerCandidates({ apiFetch, documentId, selfUserId = '' } = {}) {
  if (typeof apiFetch !== 'function' || !normalizedId(documentId)) {
    throw new Error('Reviewer candidate request is incomplete.');
  }
  const document = await readJsonResponse(
    await apiFetch(`/v1/documents/${encodeURIComponent(documentId)}`),
    'document',
  );
  const workspaceId = normalizedId(document?.workspace_id);
  if (!workspaceId) {
    throw new Error('Document workspace is unavailable.');
  }

  const [membersResult, sharesResult] = await Promise.allSettled([
    fetchWorkspaceMembers(apiFetch, workspaceId),
    fetchDocumentShares(apiFetch, documentId),
  ]);
  if (membersResult.status === 'rejected' && sharesResult.status === 'rejected') {
    throw new Error('Eligible collaborators could not be loaded.');
  }
  return normalizeBranchReviewerCandidates({
    members: membersResult.status === 'fulfilled' ? membersResult.value : [],
    shares: sharesResult.status === 'fulfilled' ? sharesResult.value : [],
    selfUserId,
  });
}

export function selectedBranchReviewerIds(selectedIds, candidates = []) {
  const allowed = new Set(candidates.map((candidate) => normalizedId(candidate?.id)).filter(Boolean));
  return Array.from(new Set(Array.from(selectedIds || []).map(normalizedId)))
    .filter((id) => id && allowed.has(id));
}

export function updateBranchReviewerSelection(selectedIds, candidates, reviewerId, checked) {
  const next = new Set(selectedBranchReviewerIds(selectedIds, candidates));
  const id = normalizedId(reviewerId);
  const allowed = candidates.some((candidate) => normalizedId(candidate?.id) === id);
  if (!allowed) return next;
  if (checked) next.add(id);
  else next.delete(id);
  return next;
}

export function buildBranchReviewRequest(selectedIds, candidates, description = '') {
  const reviewerIds = selectedBranchReviewerIds(selectedIds, candidates);
  if (!reviewerIds.length) return null;
  return {
    reviewer_ids: reviewerIds,
    description: String(description || '').trim() || null,
  };
}
