export function prototypeModeShortcutMatches(event = {}) {
  return (
    event.code === 'KeyE'
    && event.shiftKey === true
    && event.altKey !== true
    && event.ctrlKey !== true
    && event.metaKey !== true
  );
}

export function prototypeInspectorTabAfterToggle(inspectorTab) {
  return inspectorTab === 'prototype' ? 'design' : 'prototype';
}
