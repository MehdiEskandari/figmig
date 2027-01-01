function hasOwn(record, field) {
  return !!record && Object.prototype.hasOwnProperty.call(record, field);
}

export function documentStyleDescription(styleNode) {
  if (!styleNode || typeof styleNode !== 'object') {
    return '';
  }
  if (hasOwn(styleNode, 'description') && styleNode.description != null) {
    return String(styleNode.description);
  }
  return String(styleNode.styleDescription ?? '');
}

export function documentStyleNodeWithDescription(styleNode, value) {
  if (!styleNode || typeof styleNode !== 'object') {
    return styleNode;
  }
  const description = String(value ?? '');
  return {
    ...styleNode,
    description,
    styleDescription: description,
  };
}

export function preserveDocumentStyleDescription(sourceStyle, targetStyle) {
  if (!targetStyle || typeof targetStyle !== 'object') {
    return targetStyle;
  }
  if (!hasOwn(sourceStyle, 'description') && !hasOwn(sourceStyle, 'styleDescription')) {
    return targetStyle;
  }
  return documentStyleNodeWithDescription(targetStyle, documentStyleDescription(sourceStyle));
}
