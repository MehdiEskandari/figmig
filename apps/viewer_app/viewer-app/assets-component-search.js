function normalizedAssetSearchTokens(value) {
  return String(value || '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[^a-z0-9]+/gi, ' ')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((token) => (
      token.length > 3 && token.endsWith('s') && !token.endsWith('ss')
        ? token.slice(0, -1)
        : token
    ));
}

function assetSearchRank(entry, queryTokens) {
  const nameTokens = normalizedAssetSearchTokens(entry?.name);
  const searchTokens = normalizedAssetSearchTokens(
    [entry?.name, entry?.searchText, entry?.pageName, ...(entry?.propNames || [])].join(' '),
  );
  const queryCompact = queryTokens.join('');
  const nameCompact = nameTokens.join('');
  const searchCompact = searchTokens.join('');

  if (nameCompact === queryCompact) return 0;
  if (nameCompact.startsWith(queryCompact)) return 1;
  if (queryTokens.every((token) => nameTokens.some((candidate) => candidate.includes(token)))) return 2;
  if (queryTokens.every((token) => searchTokens.some((candidate) => candidate.includes(token)))) return 3;
  if (searchCompact.includes(queryCompact)) return 4;
  return -1;
}

export function assetComponentInsertSourceId(entry) {
  if (entry?.kind === 'set') {
    return (entry.variantIds || []).find((id) => String(id || '').trim()) || '';
  }
  return String(entry?.nodeId || '');
}

export function assetComponentSearchResults(entries, query, options = {}) {
  const queryTokens = normalizedAssetSearchTokens(query);
  if (!queryTokens.length) {
    return [];
  }
  const limit = Number.isFinite(options.limit)
    ? Math.max(0, Math.floor(options.limit))
    : 100;

  return (entries || [])
    .map((entry, index) => ({
      entry,
      index,
      rank: assetSearchRank(entry, queryTokens),
      insertNodeId: assetComponentInsertSourceId(entry),
    }))
    .filter(({ entry, rank, insertNodeId }) => (
      (entry?.kind === 'set' || entry?.kind === 'standalone')
      && rank >= 0
      && insertNodeId
    ))
    .sort((left, right) => left.rank - right.rank || left.index - right.index)
    .slice(0, limit)
    .map(({ entry, insertNodeId }) => ({
      ...entry,
      insertNodeId,
      variantCount: Array.isArray(entry.variantIds) ? entry.variantIds.length : 0,
    }));
}
