function normalizedToken(value) {
  return String(value || '').trim();
}

function nodeType(node) {
  return normalizedToken(node?.type).toUpperCase();
}

function nodeKind(node) {
  return normalizedToken(node?.kind).toUpperCase();
}

function isComponentSet(node, getChildren, getNode) {
  if (!node) return false;
  if (nodeKind(node) === 'COMPONENT_SET' || nodeType(node) === 'COMPONENT_SET') return true;
  return nodeType(node) === 'FRAME' && getChildren(node.id).some((id) => (
    nodeType(getNode(id)) === 'SYMBOL'
  ));
}

function isVariant(node, getNode, getChildren) {
  if (!node) return false;
  if (nodeKind(node) === 'VARIANT') return true;
  const parent = node.parentId ? getNode(node.parentId) : null;
  return nodeType(node) === 'SYMBOL' && isComponentSet(parent, getChildren, getNode);
}

function isSection(node) {
  return nodeKind(node) === 'SECTION' || nodeType(node) === 'SECTION';
}

function textStyleIdentity(node) {
  return [
    node?.textStyleId || node?.styleId || node?.styleID || '',
    node?.fontFamily || '',
    node?.fontStyle || '',
    node?.fontWeight || '',
    node?.fontSize || '',
  ].join('\u001f');
}

function textNameTracksContent(node) {
  if (nodeType(node) !== 'TEXT') return false;
  const name = normalizedToken(node?.name);
  const content = normalizedToken(node?.text ?? node?.characters);
  return !!(name && content && name === content);
}

function nodesMatchAtPath(source, candidate) {
  if (!source || !candidate || nodeType(source) !== nodeType(candidate)) {
    return false;
  }
  if (normalizedToken(source.name) === normalizedToken(candidate.name)) {
    return true;
  }
  return nodeType(source) === 'TEXT' &&
    textNameTracksContent(source) &&
    textNameTracksContent(candidate) &&
    textStyleIdentity(source) === textStyleIdentity(candidate);
}

function ancestry(nodeId, getNode) {
  const chain = [];
  const visited = new Set();
  let cursor = nodeId ? getNode(nodeId) : null;
  while (cursor && !visited.has(cursor.id)) {
    chain.unshift(cursor);
    visited.add(cursor.id);
    cursor = cursor.parentId ? getNode(cursor.parentId) : null;
  }
  return chain;
}

function relativePath(root, target, getNode, getChildren) {
  const reversed = [];
  let cursor = target;
  while (cursor && cursor.id !== root.id) {
    const parent = cursor.parentId ? getNode(cursor.parentId) : null;
    if (!parent) return null;
    const index = getChildren(parent.id).indexOf(cursor.id);
    if (index < 0) return null;
    reversed.push({ index, source: cursor });
    cursor = parent;
  }
  return cursor?.id === root.id ? reversed.reverse() : null;
}

function nodeAtMatchingPath(root, path, getNode, getChildren) {
  let cursor = root;
  for (const segment of path || []) {
    const childIds = getChildren(cursor.id);
    const indexedCandidateId = childIds[segment.index];
    let candidate = indexedCandidateId ? getNode(indexedCandidateId) : null;
    if (!nodesMatchAtPath(segment.source, candidate)) {
      const semanticMatches = childIds
        .map((candidateId) => getNode(candidateId))
        .filter((candidateNode) => nodesMatchAtPath(segment.source, candidateNode));
      if (semanticMatches.length !== 1) {
        return null;
      }
      [candidate] = semanticMatches;
    }
    cursor = candidate;
  }
  return cursor;
}

export function matchingDocumentLayerIds(nodeId, options = {}) {
  const getNode = typeof options.getNode === 'function' ? options.getNode : () => null;
  const getChildren = typeof options.getChildren === 'function' ? options.getChildren : () => [];
  const source = nodeId ? getNode(nodeId) : null;
  if (!source) return [];

  const chain = ancestry(source.id, getNode);
  const variantRoot = [...chain].reverse().find((node) => isVariant(node, getNode, getChildren)) || null;
  if (variantRoot) {
    const componentSet = variantRoot.parentId ? getNode(variantRoot.parentId) : null;
    if (!isComponentSet(componentSet, getChildren, getNode)) {
      return [source.id];
    }
    const path = relativePath(variantRoot, source, getNode, getChildren);
    if (!path) return [source.id];
    return getChildren(componentSet.id)
      .map((candidateRootId) => getNode(candidateRootId))
      .filter((candidateRoot) => isVariant(candidateRoot, getNode, getChildren))
      .map((candidateRoot) => (
        candidateRoot.id === variantRoot.id
          ? source
          : nodeAtMatchingPath(candidateRoot, path, getNode, getChildren)
      ))
      .filter(Boolean)
      .map((node) => node.id);
  }

  const sectionIndex = chain.findLastIndex((node) => isSection(node));
  const pageIndex = chain.findIndex((node) => (
    node.id === source.pageId || ['CANVAS', 'PAGE'].includes(nodeType(node))
  ));
  const pageId = source.pageId || (pageIndex >= 0 ? chain[pageIndex].id : chain[0]?.parentId) || '';
  const scopeId = sectionIndex >= 0 ? chain[sectionIndex].id : pageId;
  const root = sectionIndex >= 0
    ? chain[sectionIndex + 1]
    : (pageIndex >= 0 ? chain[pageIndex + 1] : chain[0]);
  if (!scopeId || !root || root.id === source.id) {
    return [source.id];
  }
  const path = relativePath(root, source, getNode, getChildren);
  if (!path) return [source.id];
  return getChildren(scopeId)
    .map((candidateRootId) => getNode(candidateRootId))
    // Figma treats the names of top-level frames as a matching-object
    // exception. Descendants still have to occupy the same named hierarchy
    // slot, but "Auto play / video" can match "Pause / video".
    .filter((candidateRoot) => nodeType(candidateRoot) === nodeType(root))
    .map((candidateRoot) => (
      candidateRoot.id === root.id
        ? source
        : nodeAtMatchingPath(candidateRoot, path, getNode, getChildren)
    ))
    .filter(Boolean)
    .map((node) => node.id);
}

function prototypeActionKind(action) {
  if (!action || typeof action !== 'object') return 'NONE';
  const mediaAction = normalizedToken(action.mediaAction).toUpperCase();
  if (mediaAction) return `MEDIA:${mediaAction}`;
  const animationAction = normalizedToken(action.animationTimelineAction).toUpperCase();
  if (animationAction) return `ANIMATION:${animationAction}`;
  const connectionType = normalizedToken(action.connectionType).toUpperCase();
  const navigationType = normalizedToken(action.navigationType).toUpperCase();
  if (navigationType) return `NAVIGATION:${navigationType}`;
  return connectionType || 'NONE';
}

export function prototypeInteractionActionDestinationSignature(interaction) {
  const actions = Array.isArray(interaction?.actions) ? interaction.actions : [];
  return JSON.stringify(actions.map((action) => [
    prototypeActionKind(action),
    normalizedToken(action?.destinationId),
  ]));
}

export function matchingPrototypeInteractionTargets(nodeId, interactionId, options = {}) {
  const getNode = typeof options.getNode === 'function' ? options.getNode : () => null;
  const getChildren = typeof options.getChildren === 'function' ? options.getChildren : () => [];
  const getInteractions = typeof options.getInteractions === 'function'
    ? options.getInteractions
    : (node) => (Array.isArray(node?.prototypeInteractions) ? node.prototypeInteractions : []);
  const source = nodeId ? getNode(nodeId) : null;
  if (!source) return [];
  const sourceInteractionId = normalizedToken(interactionId);
  const sourceInteraction = getInteractions(source)
    .find((interaction) => normalizedToken(interaction?.id) === sourceInteractionId) || null;
  if (!sourceInteraction) return [];
  const signature = prototypeInteractionActionDestinationSignature(sourceInteraction);

  return matchingDocumentLayerIds(source.id, { getNode, getChildren })
    .flatMap((candidateId) => {
      const candidate = getNode(candidateId);
      if (!candidate) return [];
      const matching = getInteractions(candidate).filter((interaction) => (
        prototypeInteractionActionDestinationSignature(interaction) === signature
      ));
      const sameId = matching.find((interaction) => (
        normalizedToken(interaction?.id) === sourceInteractionId
      ));
      const selected = sameId || (matching.length === 1 ? matching[0] : null);
      return selected ? [{
        nodeId: candidate.id,
        interactionId: normalizedToken(selected.id),
      }] : [];
    });
}
