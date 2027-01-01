export function prototypeVariantPropertyParts(node) {
  const name = String(node?.name || '').trim();
  const separatorIndex = name.indexOf('=');
  if (separatorIndex <= 0 || separatorIndex >= name.length - 1) {
    return {
      property: 'Property',
      value: name || 'None',
    };
  }
  return {
    property: name.slice(0, separatorIndex).trim() || 'Property',
    value: name.slice(separatorIndex + 1).trim() || 'None',
  };
}

export function prototypeInteractionDestinationLabel(destination, actionType, fallback = 'None') {
  const name = String(destination?.name || '').trim();
  if (String(actionType || '').toUpperCase() === 'SWAP_STATE') {
    return prototypeVariantPropertyParts(destination).value || fallback;
  }
  return name || fallback;
}
