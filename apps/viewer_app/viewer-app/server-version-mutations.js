export class ServerVersionMutationError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = 'ServerVersionMutationError';
    this.status = Number(status) || 0;
  }
}

async function readMutationResponse(response, label) {
  if (!response?.ok) {
    throw new ServerVersionMutationError(`${label} ${response?.status || 'failed'}`, response?.status);
  }
  return response.json();
}

export async function createNamedServerVersion({
  apiFetch,
  documentId,
  title,
  description = '',
  expectedHeadSeq,
  operationId,
} = {}) {
  const normalizedTitle = String(title || '').trim();
  if (typeof apiFetch !== 'function' || !documentId || !normalizedTitle) {
    throw new Error('Named version request is incomplete.');
  }
  const body = {
    title: normalizedTitle,
    description: String(description || '').trim() || null,
  };
  if (Number.isFinite(Number(expectedHeadSeq))) {
    body.expected_head_seq = Number(expectedHeadSeq);
  }
  if (operationId) body.operation_id = String(operationId);
  return readMutationResponse(
    await apiFetch(`/v1/documents/${encodeURIComponent(documentId)}/versions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    'create named version',
  );
}

export async function updateNamedServerVersion({
  apiFetch,
  documentId,
  snapshotSeq,
  title,
  description = '',
} = {}) {
  const normalizedTitle = String(title || '').trim();
  if (
    typeof apiFetch !== 'function' ||
    !documentId ||
    !Number.isFinite(Number(snapshotSeq)) ||
    !normalizedTitle
  ) {
    throw new Error('Named version update is incomplete.');
  }
  return readMutationResponse(
    await apiFetch(
      `/v1/documents/${encodeURIComponent(documentId)}/versions/${encodeURIComponent(snapshotSeq)}`,
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          title: normalizedTitle,
          description: String(description || '').trim() || null,
        }),
      },
    ),
    'update named version',
  );
}
