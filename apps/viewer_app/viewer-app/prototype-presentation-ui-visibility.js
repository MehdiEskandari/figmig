const PROTOTYPE_UI_HIDDEN_PARAM = 'hide-ui';
const PROTOTYPE_SHORTCUTS_DISABLED_PARAM = 'disable-default-keyboard-nav';
const PROTOTYPE_HOTSPOT_HINTS_PARAM = 'hotspot-hints';
const PROTOTYPE_SIDEBAR_PARAM = 'show-proto-sidebar';

function parsedUrl(value) {
  try {
    return new URL(String(value || ''));
  } catch {
    return null;
  }
}

export function prototypePresentationUiHiddenFromUrl(value) {
  const url = parsedUrl(value);
  return url?.searchParams.get(PROTOTYPE_UI_HIDDEN_PARAM) === '1';
}

export function prototypePresentationFlowSidebarOpenFromUrl(value) {
  const url = parsedUrl(value);
  return url?.searchParams.get(PROTOTYPE_SIDEBAR_PARAM) === '1';
}

export function prototypePresentationUiVisibilityUrl(value, hidden) {
  const url = parsedUrl(value);
  if (!url) {
    return String(value || '');
  }
  if (hidden === true) {
    url.searchParams.set(PROTOTYPE_UI_HIDDEN_PARAM, '1');
  } else {
    url.searchParams.delete(PROTOTYPE_UI_HIDDEN_PARAM);
  }
  return url.toString();
}

export function prototypePresentationFigmaShortcutsFromUrl(value) {
  const url = parsedUrl(value);
  return url?.searchParams.get(PROTOTYPE_SHORTCUTS_DISABLED_PARAM) !== '1';
}

export function prototypePresentationFigmaShortcutsUrl(value, enabled) {
  const url = parsedUrl(value);
  if (!url) {
    return String(value || '');
  }
  if (enabled === false) {
    url.searchParams.set(PROTOTYPE_SHORTCUTS_DISABLED_PARAM, '1');
  } else {
    url.searchParams.delete(PROTOTYPE_SHORTCUTS_DISABLED_PARAM);
  }
  return url.toString();
}

export function prototypePresentationHintsOnClickFromUrl(value) {
  const url = parsedUrl(value);
  return url?.searchParams.get(PROTOTYPE_HOTSPOT_HINTS_PARAM) !== '0';
}

export function prototypePresentationHintsOnClickUrl(value, enabled) {
  const url = parsedUrl(value);
  if (!url) {
    return String(value || '');
  }
  if (enabled === false) {
    url.searchParams.set(PROTOTYPE_HOTSPOT_HINTS_PARAM, '0');
  } else {
    url.searchParams.delete(PROTOTYPE_HOTSPOT_HINTS_PARAM);
  }
  return url.toString();
}
