export function styleCatalogPathSegments(name) {
  return String(name || '')
    .split('/')
    .map((segment) => segment.trim())
    .filter(Boolean);
}

export function normalizeStyleCatalogSearch(value) {
  return styleCatalogPathSegments(value)
    .join('/')
    .toLocaleLowerCase();
}

export function pageStyleCatalogEntries(styles = []) {
  const entries = Array.isArray(styles) ? styles : [];
  const styleKind = (style) => String(style?.styleType || '').trim().toUpperCase();
  const orderedCatalogKinds = new Set(entries
    .filter((style) => (
      style?.isPublishable === true
      && style.isSoftDeleted !== true
      && !style.sourceLibraryKey
      && style.remote !== true
      && String(style.sortPosition || '').trim()
    ))
    .map(styleKind));

  return entries.filter((style) => {
    // Archives can include hidden, locked style resources needed by linked
    // nodes alongside an explicitly ordered current-file catalog. Keep those
    // resources resolvable, but do not expose them as Page catalog entries.
    // Older files can contain only resource records (Digital Health does), so
    // absence of an explicit catalog in this family must preserve that path.
    const hiddenResource = orderedCatalogKinds.has(styleKind(style))
      && style?.isPublishable === false
      && style.visible === false
      && style.locked === true
      && !String(style.sortPosition || '').trim()
      && !!String(style.key || '').trim()
      && !!String(style.version || '').trim();
    return !hiddenResource;
  });
}

export function styleCatalogIdentityEntries(styles = []) {
  const normalizedNames = styles.map((style) => (
    normalizeStyleCatalogSearch(style?.name)
  ));
  const counts = new Map();
  normalizedNames.forEach((name) => {
    if (name) {
      counts.set(name, (counts.get(name) || 0) + 1);
    }
  });
  const positions = new Map();
  return styles.map((style, index) => {
    const name = String(style?.name || '').trim();
    const normalizedName = normalizedNames[index];
    const count = normalizedName ? (counts.get(normalizedName) || 1) : 1;
    const position = normalizedName ? (positions.get(normalizedName) || 0) + 1 : 1;
    if (normalizedName) {
      positions.set(normalizedName, position);
    }
    return {
      style,
      name,
      duplicateCount: count,
      duplicatePosition: position,
      identityMeta: count > 1 ? `${position}/${count}` : '',
      accessibleName: count > 1 ? `${name}, style ${position} of ${count}` : name,
    };
  });
}

export function buildPageStyleCatalogTree(styles = []) {
  const root = { children: [] };
  const childrenByParent = new WeakMap([[root, new Map()]]);

  for (const identity of styleCatalogIdentityEntries(styles)) {
    const { style } = identity;
    const segments = styleCatalogPathSegments(style?.name);
    if (!segments.length) {
      continue;
    }
    let parent = root;
    const path = [];
    for (let index = 0; index < segments.length; index += 1) {
      const name = segments[index];
      const normalizedName = name.toLocaleLowerCase();
      let childMap = childrenByParent.get(parent);
      if (!childMap) {
        childMap = new Map();
        childrenByParent.set(parent, childMap);
      }
      let node = childMap.get(normalizedName);
      const duplicateLeaf = index === segments.length - 1 && node?.style;
      if (duplicateLeaf) {
        node = {
          key: `${[...path, name].map((segment) => segment.toLocaleLowerCase()).join('/')}#${String(style?.id || identity.duplicatePosition)}`,
          name,
          path: [...path, name],
          style: null,
          identity: null,
          children: [],
        };
        parent.children.push(node);
        childrenByParent.set(node, new Map());
      }
      if (!node) {
        path.push(name);
        node = {
          key: path.map((segment) => segment.toLocaleLowerCase()).join('/'),
          name,
          path: [...path],
          style: null,
          identity: null,
          children: [],
        };
        childMap.set(normalizedName, node);
        parent.children.push(node);
        childrenByParent.set(node, new Map());
      } else {
        path.push(node.name);
      }
      if (index === segments.length - 1 && !node.style) {
        node.style = style;
        node.identity = identity;
      }
      parent = node;
    }
  }

  return root.children;
}

export function pageStyleCatalogFolderKey(kind, path = []) {
  const normalizedKind = String(kind || '').trim().toLocaleLowerCase();
  const normalizedPath = (Array.isArray(path) ? path : [path])
    .map((segment) => String(segment || '').trim().toLocaleLowerCase())
    .filter(Boolean)
    .join('/');
  return `${normalizedKind}:${normalizedPath}`;
}

export function textStyleCatalogMetric(style = {}) {
  const fontSize = Number(style.fontSize);
  const lineHeightUnit = String(style.lineHeightUnit || '').trim().toUpperCase();
  const lineHeight = Number(lineHeightUnit === 'PERCENT'
    ? style.lineHeightPercent ?? style.lineHeight
    : style.lineHeight);
  if (!Number.isFinite(fontSize) || (lineHeightUnit !== 'AUTO' && !Number.isFinite(lineHeight))) {
    return '';
  }
  const format = (value) => (
    Math.round(value * 100) / 100
  ).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const lineHeightLabel = lineHeightUnit === 'AUTO'
    ? 'Auto'
    : `${format(lineHeight)}${lineHeightUnit === 'PERCENT' ? '%' : ''}`;
  return `${format(fontSize)}/${lineHeightLabel}`;
}
