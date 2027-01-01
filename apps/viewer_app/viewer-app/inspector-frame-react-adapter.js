/** Canonical UI owns tabs; native mode alone can override their effective display. */
export function inspectorFrameRoute({ tab, devTab, activeToolbarMode } = {}) {
  if (tab === 'comments') return 'comments';
  if (activeToolbarMode === 'handoff') return devTab === 'plugins' ? 'dev-plugins' : 'dev-inspect';
  return tab === 'prototype' || tab === 'motion' ? tab : 'design';
}
export function projectInspectorFramePresentation(value = {}, ui = {}) {
  return Object.freeze({
    route: inspectorFrameRoute({ tab: ui.tab, devTab: ui.devTab, activeToolbarMode: value.activeToolbarMode }),
    historyOpen: value.historyOpen === true, minimized: value.minimized === true,
    expanded: value.expanded === true, compactSelection: value.compactSelection === true,
  });
}
export function projectInspectorFrameLayout(value = {}) {
  const min = Number.isFinite(value.min) ? Math.max(0, value.min) : 240;
  const max = Number.isFinite(value.max) ? Math.max(min, value.max) : min;
  const width = Number.isFinite(value.value) ? value.value : min;
  return Object.freeze({ value: Math.round(Math.max(min, Math.min(max, width))), min, max, canResize: value.canResize === true });
}
export function createInspectorFrameReactAdapter({ getContext, initialUi, getPresentation, getLayout, beforeRouteChanged, routeChanged, resize, scrolled, editorUi = globalThis.window?.FigmigEditorUI }) {
  if (!editorUi) throw new Error('Editor interface could not load. Refresh the page.');
  const current = (context, frameOnly = false) => {
    if (!context.isCurrent()) return false;
    const next = getContext();
    return next.available === true && next.scopeKey === context.scopeKey && next.pageId === context.pageId
      && next.prototype === context.prototype && (!frameOnly || next.frameAvailable && !next.prototype) && context.isCurrent();
  };
  editorUi.connectInspectorFrame({
    context: () => getContext(), initialUi: () => initialUi(),
    readFrame: ui => projectInspectorFramePresentation(getPresentation(), ui), readLayout: () => projectInspectorFrameLayout(getLayout()),
    beforeRouteChanged: beforeRouteChanged && ((previous, next, context) => current(context) && beforeRouteChanged(previous, next, context)),
    routeChanged: (previous, next, context) => { if (current(context)) routeChanged(previous, next, context); },
    resize: (value, phase, context) => current(context, true) && resize(value, phase, context),
    scrolled: context => { if (current(context, true)) scrolled(context); },
  });
  return Object.freeze({
    readUi: () => editorUi.readInspectorUi(), changeUi: (patch, options) => editorUi.changeInspectorUi(patch, options),
    publish: () => editorUi.publishInspectorFrame(), publishLayout: () => editorUi.publishInspectorFrameLayout(),
    cancelInteractions: () => editorUi.cancelInspectorFrameInteractions(),
  });
}
