export function nodeWithClipContent(node, enabled) {
  if (!node || typeof node !== 'object') {
    return node;
  }
  const clipsContent = enabled === true;
  return {
    ...node,
    clipsContent,
    frameMaskDisabled: !clipsContent,
  };
}
