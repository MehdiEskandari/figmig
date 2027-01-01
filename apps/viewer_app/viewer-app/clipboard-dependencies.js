const STYLE_REF_FIELDS = new Set([
  'fillStyleRef',
  'strokeStyleRef',
  'textStyleRef',
  'effectStyleRef',
  'gridStyleRef',
]);

function cloneClipboardValue(value) {
  return JSON.parse(JSON.stringify(value));
}

function clipboardStyleRefId(value) {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return '';
  return String(value.assetId || value.nodeId || '');
}

function scanClipboardRecords(records) {
  const imageBindings = new Map();
  const imageRefs = new Set();
  const styleRefs = new Set();
  const componentRefs = new Set();
  const componentStateRefs = new Set();
  const seen = new Set();
  const stack = [...(records || [])];

  while (stack.length) {
    const value = stack.pop();
    if (!value || typeof value !== 'object' || seen.has(value)) continue;
    seen.add(value);
    if (Array.isArray(value)) {
      stack.push(...value);
      continue;
    }
    const imageRef = String(value.imageRef || value.imageHash || '');
    const imageUrl = String(value.imageUrl || '');
    if (imageRef) imageRefs.add(imageRef);
    if (imageRef && imageUrl) imageBindings.set(imageRef, imageUrl);
    const videoRef = String(value.videoRef || value.assetRef || '');
    const videoUrl = String(value.videoUrl || value.assetUrl || '');
    if (videoRef) imageRefs.add(videoRef);
    if (videoRef && videoUrl) imageBindings.set(videoRef, videoUrl);
    if (
      String(value.navigationType || '').toUpperCase() === 'SWAP_STATE'
      && typeof value.destinationId === 'string'
      && value.destinationId
    ) {
      componentStateRefs.add(value.destinationId);
    }

    for (const [key, child] of Object.entries(value)) {
      if (STYLE_REF_FIELDS.has(key)) {
        const styleRef = clipboardStyleRefId(child);
        if (styleRef) styleRefs.add(styleRef);
      }
      if (key === 'symbolId' && typeof child === 'string' && child) {
        componentRefs.add(child);
      }
      if (child && typeof child === 'object') stack.push(child);
    }
  }
  return {
    imageBindings,
    imageRefs,
    styleRefs,
    componentRefs,
    componentStateRefs,
  };
}

function clipboardComponentStateDependencyRoot(node, getNodeById) {
  if (!node?.id || typeof getNodeById !== 'function') return node || null;
  const parent = node.parentId ? getNodeById(node.parentId) : null;
  const ownsVariantProperties = Array.isArray(parent?.componentPropDefs)
    && parent.componentPropDefs.some((definition) => (
      String(definition?.type || '').toUpperCase() === 'VARIANT'
    ));
  return Array.isArray(node.variantProps) && ownsVariantProperties
    ? parent
    : node;
}

export function buildClipboardDependencies({
  nodes,
  getNodeById,
  collectNodeSubtree,
  getStyleNodeByRef,
  getImageUrl,
} = {}) {
  const selectedIds = new Set((nodes || []).map((node) => node?.id).filter(Boolean));
  const componentNodes = new Map();
  const componentRootIds = new Set();
  const styleNodes = new Map();
  const imageMap = new Map();
  const scanQueue = [...(nodes || [])];
  const scannedRecords = new Set();
  const visitedComponentRefs = new Set();
  const visitedStyleRefs = new Set();

  while (scanQueue.length) {
    const record = scanQueue.shift();
    if (!record || typeof record !== 'object' || scannedRecords.has(record)) continue;
    scannedRecords.add(record);
    const refs = scanClipboardRecords([record]);
    for (const [imageRef, imageUrl] of refs.imageBindings) {
      imageMap.set(imageRef, imageUrl);
    }
    for (const imageRef of refs.imageRefs) {
      if (imageMap.has(imageRef) || typeof getImageUrl !== 'function') continue;
      const imageUrl = String(getImageUrl(imageRef) || '');
      if (imageUrl) imageMap.set(imageRef, imageUrl);
    }

    for (const styleRef of refs.styleRefs) {
      if (visitedStyleRefs.has(styleRef)) continue;
      visitedStyleRefs.add(styleRef);
      const styleNode = typeof getStyleNodeByRef === 'function'
        ? getStyleNodeByRef(styleRef)
        : null;
      if (!styleNode?.id || selectedIds.has(styleNode.id) || styleNodes.has(styleNode.id)) continue;
      const clone = cloneClipboardValue(styleNode);
      styleNodes.set(clone.id, clone);
      scanQueue.push(clone);
    }

    const componentReferences = [
      ...Array.from(refs.componentRefs, (componentRef) => ({
        componentRef,
        componentState: false,
      })),
      ...Array.from(refs.componentStateRefs, (componentRef) => ({
        componentRef,
        componentState: true,
      })),
    ];
    for (const { componentRef, componentState } of componentReferences) {
      const referencedNode = typeof getNodeById === 'function'
        ? getNodeById(componentRef)
        : null;
      const root = componentState
        ? clipboardComponentStateDependencyRoot(referencedNode, getNodeById)
        : referencedNode;
      if (!root?.id) continue;
      if (visitedComponentRefs.has(root.id) || selectedIds.has(root.id)) continue;
      visitedComponentRefs.add(root.id);
      const branch = typeof collectNodeSubtree === 'function'
        ? collectNodeSubtree(root.id)
        : [root];
      if (!branch.length) continue;
      componentRootIds.add(root.id);
      for (const node of branch) {
        if (!node?.id || selectedIds.has(node.id) || componentNodes.has(node.id)) continue;
        const clone = cloneClipboardValue(node);
        componentNodes.set(clone.id, clone);
        scanQueue.push(clone);
      }
    }
  }

  const dependencies = {};
  if (componentNodes.size) {
    dependencies.components = Array.from(componentNodes.values());
    dependencies.component_root_ids = Array.from(componentRootIds);
  }
  if (styleNodes.size) {
    dependencies.styles = Array.from(styleNodes.values());
  }
  if (imageMap.size) {
    dependencies.image_map = Object.fromEntries(imageMap);
  }
  return Object.keys(dependencies).length ? dependencies : null;
}

export function rewriteClipboardNodeReferences(value, idMap, seen = new Map()) {
  if (typeof value === 'string') {
    return idMap.get(value) || value;
  }
  if (!value || typeof value !== 'object') return value;
  if (seen.has(value)) return seen.get(value);
  const out = Array.isArray(value) ? [] : {};
  seen.set(value, out);
  if (Array.isArray(value)) {
    value.forEach((child) => out.push(rewriteClipboardNodeReferences(child, idMap, seen)));
  } else {
    for (const [key, child] of Object.entries(value)) {
      out[key] = rewriteClipboardNodeReferences(child, idMap, seen);
    }
  }
  return out;
}

function attachClipboardAssetUrls(value, imageMap, seen = new Set()) {
  if (!value || typeof value !== 'object' || seen.has(value)) return value;
  seen.add(value);
  if (Array.isArray(value)) {
    value.forEach((child) => attachClipboardAssetUrls(child, imageMap, seen));
    return value;
  }
  const imageRef = String(value.imageRef || value.imageHash || '');
  if (imageRef && imageMap[imageRef] && !value.imageUrl) {
    value.imageUrl = imageMap[imageRef];
  }
  const videoRef = String(value.videoRef || value.assetRef || '');
  if (videoRef && imageMap[videoRef]) {
    if (!value.videoUrl) value.videoUrl = imageMap[videoRef];
    if (!value.assetUrl) value.assetUrl = imageMap[videoRef];
  }
  Object.values(value).forEach((child) => attachClipboardAssetUrls(child, imageMap, seen));
  return value;
}

export function prepareClipboardDependenciesForPaste({
  payload,
  crossDocument,
  allocateId,
} = {}) {
  const sourceNodes = (payload?.nodes || []).map((node) => cloneClipboardValue(node));
  const dependencies = payload?.dependencies;
  if (!crossDocument || !dependencies || typeof dependencies !== 'object') {
    return { nodes: sourceNodes, dependencyNodes: [], dependencyIdMap: new Map() };
  }

  const componentNodes = Array.isArray(dependencies.components) ? dependencies.components : [];
  const styleNodes = Array.isArray(dependencies.styles) ? dependencies.styles : [];
  const dependencySources = [...componentNodes, ...styleNodes]
    .filter((node) => node?.id);
  const dependencyIdMap = new Map();
  for (const source of dependencySources) {
    if (!dependencyIdMap.has(source.id)) {
      dependencyIdMap.set(source.id, allocateId());
    }
  }

  const dependencySourceIds = new Set(dependencyIdMap.keys());
  const styleSourceIds = new Set(styleNodes.map((node) => node?.id).filter(Boolean));
  const dependencyNodes = dependencySources.map((source) => {
    const clone = rewriteClipboardNodeReferences(source, dependencyIdMap);
    clone.id = dependencyIdMap.get(source.id);
    clone.pageId = null;
    clone.clipboardDependency = true;
    if (!source.parentId || !dependencySourceIds.has(source.parentId) || styleSourceIds.has(source.id)) {
      clone.parentId = null;
    }
    delete clone.parentPosition;
    return clone;
  });
  const imageMap = dependencies.image_map && typeof dependencies.image_map === 'object'
    ? dependencies.image_map
    : {};
  const nodes = sourceNodes.map((source) => (
    attachClipboardAssetUrls(
      rewriteClipboardNodeReferences(source, dependencyIdMap),
      imageMap,
    )
  ));
  dependencyNodes.forEach((node) => attachClipboardAssetUrls(node, imageMap));
  return { nodes, dependencyNodes, dependencyIdMap };
}
