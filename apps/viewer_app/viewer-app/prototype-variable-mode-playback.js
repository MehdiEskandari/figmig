import { resolveActiveVariableModes } from '../data/variable-mode-resolution.js';

function prototypePlaybackPageId(node, nodeById, fallbackPageId) {
  const actualNode = node?.originInstanceId
    ? nodeById?.get?.(node.originInstanceId)
    : (nodeById?.get?.(node?.id) || node);
  return String(actualNode?.pageId || node?.pageId || fallbackPageId || '').trim();
}

function pageWithPrototypeModeOverrides(page, pageModes) {
  if (!page || !(pageModes instanceof Map) || !pageModes.size) {
    return page;
  }
  const overrides = new Map(
    Array.from(pageModes)
      .map(([collectionId, modeId]) => [
        String(collectionId || '').trim(),
        String(modeId || '').trim(),
      ])
      .filter(([collectionId, modeId]) => collectionId && modeId),
  );
  if (!overrides.size) {
    return page;
  }
  const variableModeBySet = (page.variableModeBySet || [])
    .filter((entry) => !overrides.has(String(entry?.setId || '').trim()))
    .concat(Array.from(overrides, ([setId, modeId]) => ({ setId, modeId })));
  return { ...page, variableModeBySet };
}

export function resolvePrototypePlaybackVariableModes(
  node,
  {
    nodeById,
    pageById,
    playbackModesByPage,
    fallbackPageId,
  } = {},
) {
  const pageId = prototypePlaybackPageId(node, nodeById, fallbackPageId);
  const pageModes = playbackModesByPage instanceof Map
    ? playbackModesByPage.get(pageId)
    : null;
  if (!pageId || !(pageModes instanceof Map) || !pageModes.size) {
    return resolveActiveVariableModes(node, { nodeById, pageById });
  }
  const page = pageById?.get?.(pageId) || null;
  if (!page) {
    return resolveActiveVariableModes(node, { nodeById, pageById });
  }
  const playbackPageById = new Map(pageById);
  playbackPageById.set(pageId, pageWithPrototypeModeOverrides(page, pageModes));
  return resolveActiveVariableModes(node, {
    nodeById,
    pageById: playbackPageById,
  });
}
