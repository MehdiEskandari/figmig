import { normalizePrototypeOpenUrl } from './prototype-playback-utils.js';

function normalizedSemanticText(value) {
  return typeof value === 'string'
    ? value.replace(/\s+/g, ' ').trim()
    : '';
}

export function prototypePlaybackAccessibleName(node, fallback = 'Prototype control') {
  const candidates = [
    node?.accessibleName,
    node?.characters,
    node?.text,
    node?.name,
  ];
  for (const candidate of candidates) {
    const normalized = normalizedSemanticText(candidate);
    if (normalized) {
      return normalized;
    }
  }
  return fallback;
}

export function prototypePlaybackActionSemanticRole(action) {
  const connectionType = String(action?.connectionType || '').trim().toUpperCase();
  const navigationType = String(action?.navigationType || '').trim().toUpperCase();
  return connectionType === 'URL' || navigationType === 'NAVIGATE'
    ? 'link'
    : 'button';
}

export function prototypePlaybackSemanticHref({ targetId = '', url = '' } = {}) {
  const normalizedUrl = normalizedSemanticText(url);
  if (normalizedUrl) {
    try {
      const parsed = new URL(normalizedUrl, 'https://www.figma.com/');
      if (['http:', 'https:', 'mailto:', 'tel:'].includes(parsed.protocol)) {
        return normalizedUrl;
      }
    } catch {
      // Imported links fail closed to a non-navigating semantic href.
    }
  }
  const normalizedTargetId = normalizedSemanticText(targetId);
  return normalizedTargetId
    ? `#prototype-${encodeURIComponent(normalizedTargetId)}`
    : '#';
}

export function prototypePlaybackOpenLinkHref(value) {
  return normalizePrototypeOpenUrl(value) || '#';
}

function matchingHyperlinkBox(node, hyperlink) {
  const boxes = Array.isArray(node?.hyperlinkBoxes)
    ? node.hyperlinkBoxes
    : [];
  if (!boxes.length) {
    return null;
  }
  const url = normalizedSemanticText(hyperlink?.url);
  const targetId = normalizedSemanticText(hyperlink?.targetId);
  const matching = boxes.find((box) => (
    (url && normalizedSemanticText(box?.url) === url)
    || (targetId && normalizedSemanticText(box?.targetId) === targetId)
  ));
  return matching || (boxes.length === 1 ? boxes[0] : null);
}

function prototypePlaybackHyperlinkTextRange(node, hyperlink) {
  const text = typeof node?.characters === 'string'
    ? node.characters
    : (typeof node?.text === 'string' ? node.text : '');
  const bounds = matchingHyperlinkBox(node, hyperlink)?.bounds;
  const glyphs = Array.isArray(node?.textGlyphs)
    ? node.textGlyphs
      .filter((glyph) => Number.isInteger(Number(glyph?.firstCharacter)))
      .slice()
      .sort((left, right) => Number(left.firstCharacter) - Number(right.firstCharacter))
    : [];
  if (!text || !bounds || !glyphs.length) {
    return null;
  }

  const left = Number(bounds.x);
  const top = Number(bounds.y);
  const right = left + Number(bounds.width);
  const bottom = top + Number(bounds.height);
  if (![left, top, right, bottom].every(Number.isFinite)) {
    return null;
  }
  const selectedGlyphs = glyphs.filter((glyph) => {
    const x = Number(glyph.x);
    const baselineY = Number(glyph.y);
    const fontSize = Number(glyph.fontSize);
    const advance = Number(glyph.advance);
    if (![x, baselineY, fontSize, advance].every(Number.isFinite)) {
      return false;
    }
    const centerX = x + ((advance * fontSize) / 2);
    return centerX >= left && centerX < right && baselineY >= top && baselineY <= bottom;
  });
  if (!selectedGlyphs.length) {
    return null;
  }

  const startIndex = Number(selectedGlyphs[0].firstCharacter);
  const lastIndex = Number(selectedGlyphs[selectedGlyphs.length - 1].firstCharacter);
  const nextGlyph = glyphs.find((glyph) => Number(glyph.firstCharacter) > lastIndex);
  const endIndex = nextGlyph ? Number(nextGlyph.firstCharacter) : text.length;
  const name = normalizedSemanticText(text.slice(startIndex, endIndex));
  return name
    ? { startIndex, endIndex, name }
    : null;
}

function prototypePlaybackHyperlinkAccessibleName(node, hyperlink) {
  return prototypePlaybackHyperlinkTextRange(node, hyperlink)?.name
    || prototypePlaybackAccessibleName(node);
}

function interactionLinkAction(interactions) {
  for (const interaction of interactions || []) {
    for (const action of interaction?.actions || []) {
      if (prototypePlaybackActionSemanticRole(action) === 'link') {
        return action;
      }
    }
  }
  return null;
}

export function buildPrototypePlaybackAccessibilityEntries({
  nodes = [],
  hyperlinkEntries = [],
  interactionsForNode = () => [],
} = {}) {
  const linksByNodeId = new Map();
  for (const hyperlink of hyperlinkEntries || []) {
    const nodeId = String(hyperlink?.node?.id || '').trim();
    if (!nodeId) {
      continue;
    }
    if (!linksByNodeId.has(nodeId)) {
      linksByNodeId.set(nodeId, []);
    }
    linksByNodeId.get(nodeId).push(hyperlink);
  }

  const entries = [];
  const seenNodeIds = new Set();
  for (const node of nodes || []) {
    const nodeId = String(node?.id || '').trim();
    if (!nodeId || seenNodeIds.has(nodeId)) {
      continue;
    }
    seenNodeIds.add(nodeId);
    const name = prototypePlaybackAccessibleName(node);
    const links = linksByNodeId.get(nodeId) || [];
    links.forEach((hyperlink, hyperlinkIndex) => {
      const targetId = String(hyperlink?.targetId || '').trim();
      const url = String(hyperlink?.url || '').trim();
      const href = prototypePlaybackSemanticHref({ targetId, url });
      const textRange = prototypePlaybackHyperlinkTextRange(node, hyperlink);
      entries.push({
        key: `hyperlink:${nodeId}:${hyperlinkIndex}:${targetId || url}`,
        kind: 'hyperlink',
        role: 'link',
        name: textRange?.name || prototypePlaybackHyperlinkAccessibleName(node, hyperlink),
        href,
        openInNewTab: !!url && href !== '#',
        textStart: textRange?.startIndex,
        textEnd: textRange?.endIndex,
        node,
        hyperlink,
      });
    });

    const interactions = (interactionsForNode(node) || []).filter((interaction) => (
      Array.isArray(interaction?.actions)
      && interaction.actions.some(Boolean)
    ));
    if (!interactions.length) {
      continue;
    }
    const linkAction = interactionLinkAction(interactions);
    const role = linkAction ? 'link' : 'button';
    const targetId = String(linkAction?.destinationId || '').trim();
    const url = String(linkAction?.url || linkAction?.linkUrl || '').trim();
    const openLinkAction = String(linkAction?.connectionType || '').trim().toUpperCase() === 'URL';
    entries.push({
      key: `interaction:${nodeId}:${role}:${targetId || url}`,
      kind: 'interaction',
      role,
      name,
      openInNewTab: openLinkAction ? linkAction.openInNewTab !== false : false,
      href: role === 'link'
        ? (
            openLinkAction
              ? prototypePlaybackOpenLinkHref(url)
              : prototypePlaybackSemanticHref({ targetId, url })
          )
        : '',
      node,
      interactions,
    });
  }
  return entries;
}

function prototypePlaybackTextValue(node) {
  return typeof node?.characters === 'string'
    ? node.characters
    : (typeof node?.text === 'string' ? node.text : '');
}

function prototypePlaybackTextParagraph(node, hyperlinkEntries) {
  const nodeId = String(node?.id || '');
  const text = prototypePlaybackTextValue(node);
  const links = (hyperlinkEntries || []).filter((entry) => entry?.kind === 'hyperlink');
  if (!links.length) {
    const paragraphText = normalizedSemanticText(text);
    return paragraphText
      ? {
          key: `paragraph:${nodeId}`,
          kind: 'paragraph',
          role: 'paragraph',
          text: paragraphText,
          node,
          children: [],
        }
      : null;
  }

  const rangedLinks = links
    .filter((entry) => (
      Number.isInteger(entry.textStart)
      && Number.isInteger(entry.textEnd)
      && entry.textStart >= 0
      && entry.textEnd > entry.textStart
      && entry.textEnd <= text.length
    ))
    .slice()
    .sort((left, right) => left.textStart - right.textStart);
  const children = [];
  if (rangedLinks.length) {
    let cursor = 0;
    for (const entry of rangedLinks) {
      if (entry.textStart < cursor) {
        continue;
      }
      if (entry.textStart > cursor) {
        children.push({
          key: `text:${nodeId}:${cursor}:${entry.textStart}`,
          kind: 'text',
          role: 'text',
          text: text.slice(cursor, entry.textStart),
          node,
        });
      }
      children.push(entry);
      cursor = entry.textEnd;
    }
    if (cursor < text.length) {
      children.push({
        key: `text:${nodeId}:${cursor}:${text.length}`,
        kind: 'text',
        role: 'text',
        text: text.slice(cursor),
        node,
      });
    }
  } else {
    children.push(...links);
  }
  return {
    key: `paragraph:${nodeId}`,
    kind: 'paragraph',
    role: 'paragraph',
    text: '',
    node,
    children,
  };
}

function prototypePlaybackStructuralArticleNode(node) {
  const type = String(node?.type || '').toUpperCase();
  return !!(
    node?.virtualSymbolRoot === true
    || type === 'INSTANCE'
    || type === 'SYMBOL'
    || type === 'COMPONENT'
  );
}

function prototypePlaybackImageNode(node) {
  return (node?.fills || []).some((paint) => (
    paint?.visible !== false
    && String(paint?.type || '').toUpperCase() === 'IMAGE'
  ));
}

function prototypePlaybackSemanticEntryName(entry) {
  if (!entry) {
    return '';
  }
  if (entry.kind === 'text' || entry.kind === 'paragraph') {
    return normalizedSemanticText(
      entry.text
      || (entry.children || []).map(prototypePlaybackSemanticEntryName).join(' '),
    );
  }
  if (entry.kind === 'image') {
    return normalizedSemanticText(entry.name);
  }
  if (entry.kind === 'article' && (entry.children || []).length) {
    return normalizedSemanticText(
      entry.children.map(prototypePlaybackSemanticEntryName).join(' '),
    );
  }
  return normalizedSemanticText(entry.name);
}

export function prototypePlaybackAccessibilityControls(model) {
  const controls = [];
  const walk = (entry) => {
    if (!entry) {
      return;
    }
    if (entry.role === 'link' || entry.role === 'button') {
      controls.push(entry);
    }
    for (const child of entry.children || []) {
      walk(child);
    }
  };
  walk(model);
  return controls;
}

export function buildPrototypePlaybackAccessibilityTreeModel({
  activeFrame = null,
  nodes = [],
  hyperlinkEntries = [],
  interactionsForNode = () => [],
  compareNodes = null,
  includeNode = () => true,
  childrenFollowSourceOrder = () => false,
  articleNameOwnerForNode = (node) => node,
} = {}) {
  const frameId = String(activeFrame?.id || '').trim();
  if (!frameId) {
    return null;
  }
  const includedNodes = (nodes || [])
    .filter((node) => (
      node?.id
      && String(node.id) !== frameId
      && includeNode(node) === true
    ));
  const nodesById = new Map();
  for (const node of includedNodes) {
    const nodeId = String(node.id);
    if (!nodesById.has(nodeId)) {
      nodesById.set(nodeId, node);
    }
  }
  const linksByNodeId = new Map();
  for (const hyperlink of hyperlinkEntries || []) {
    const nodeId = String(hyperlink?.node?.id || '');
    if (!nodeId) {
      continue;
    }
    if (!linksByNodeId.has(nodeId)) {
      linksByNodeId.set(nodeId, []);
    }
    linksByNodeId.get(nodeId).push(hyperlink);
  }
  const childrenByParentId = new Map();
  for (const node of nodesById.values()) {
    const parentId = String(node?.parentId || '');
    if (!childrenByParentId.has(parentId)) {
      childrenByParentId.set(parentId, []);
    }
    childrenByParentId.get(parentId).push(node);
  }
  const orderedChildren = (parentNode, children) => {
    const ordered = (children || []).slice();
    if (typeof compareNodes === 'function') {
      const followsSourceOrder = childrenFollowSourceOrder(parentNode) === true;
      ordered.sort((left, right) => (
        followsSourceOrder
          ? compareNodes(left, right)
          : compareNodes(right, left)
      ));
    }
    return ordered;
  };
  const visiting = new Set();
  const semanticChildrenForNode = (parentNode) => orderedChildren(
    parentNode,
    childrenByParentId.get(String(parentNode?.id || '')) || [],
  ).flatMap((node) => semanticEntriesForNode(node));
  const semanticEntriesForNode = (node) => {
    const nodeId = String(node?.id || '');
    if (!nodeId || visiting.has(nodeId)) {
      return [];
    }
    visiting.add(nodeId);
    const controls = buildPrototypePlaybackAccessibilityEntries({
      nodes: [node],
      hyperlinkEntries: linksByNodeId.get(nodeId) || [],
      interactionsForNode,
    });
    const interactionControls = controls.filter((entry) => entry.kind === 'interaction');
    const children = semanticChildrenForNode(node);
    let semanticEntries;
    if (String(node?.type || '').toUpperCase() === 'TEXT') {
      if (interactionControls.length) {
        semanticEntries = controls;
      } else {
        const paragraph = prototypePlaybackTextParagraph(node, controls);
        semanticEntries = paragraph ? [paragraph] : [];
      }
    } else if (controls.length) {
      const descendantName = normalizedSemanticText(
        children.map(prototypePlaybackSemanticEntryName).join(' '),
      );
      semanticEntries = controls.map((entry) => (
        entry.kind === 'interaction' && descendantName
          ? { ...entry, name: descendantName, children }
          : entry
      ));
    } else if (prototypePlaybackImageNode(node)) {
      semanticEntries = [{
        key: `image:${nodeId}`,
        kind: 'image',
        role: 'img',
        name: prototypePlaybackAccessibleName(node, 'Image'),
        node,
        children: [],
      }];
    } else {
      semanticEntries = prototypePlaybackStructuralArticleNode(node)
        ? [{
            key: `article:${nodeId}`,
            kind: 'article',
            role: 'article',
            name: prototypePlaybackAccessibleName(
              articleNameOwnerForNode(node) || node,
              'Prototype group',
            ),
            node,
            children,
          }]
        : children;
    }
    visiting.delete(nodeId);
    return semanticEntries;
  };
  const directChildren = [
    ...(childrenByParentId.get(frameId) || []),
    ...Array.from(nodesById.values()).filter((node) => {
      const parentId = String(node?.parentId || '');
      return parentId !== frameId && !nodesById.has(parentId);
    }),
  ].filter((node, index, list) => (
    list.findIndex((candidate) => String(candidate?.id || '') === String(node?.id || '')) === index
  ));
  return {
    key: `article:${frameId}`,
    kind: 'article',
    role: 'article',
    name: prototypePlaybackAccessibleName(activeFrame, 'Prototype frame'),
    node: activeFrame,
    children: orderedChildren(activeFrame, directChildren)
      .flatMap((node) => semanticEntriesForNode(node)),
  };
}
