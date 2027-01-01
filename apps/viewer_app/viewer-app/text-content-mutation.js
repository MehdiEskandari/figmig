export function textContentMutationPatch(node = {}, nextValue = '', currentText = null) {
  const text = String(nextValue ?? '');
  const sourceText = currentText === null || typeof currentText === 'undefined'
    ? (typeof node?.text === 'string' ? node.text : String(node?.characters || ''))
    : String(currentText);
  const nameTracksContent = String(node?.name || '') === sourceText;
  return {
    text,
    characters: text,
    ...(nameTracksContent ? { name: text || 'Text' } : {}),
  };
}
