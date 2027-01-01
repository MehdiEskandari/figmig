import { parseInspectorNumericExpression } from "./inspector-numeric-expression.js";
export { createInspectorLayoutPresentation } from "./inspector-layout-presentation.js";
/** Native callbacks own records, solving, history and transport; the store owns UI only. */
export function createInspectorLayoutReactAdapter({
  getContext,
  read,
  menu,
  variables,
  format,
  begin,
  preview,
  finish,
  execute,
  uiChanged,
  hover,
  editorUi,
}) {
  const engine = Object.freeze({
    context: getContext,
    read,
    menu,
    variables,
    parse(value) {
      const source = String(value).trim();
      return parseInspectorNumericExpression(source.replace(/fr$/i, ""));
    },
    format,
    begin,
    preview,
    finish,
    execute,
    uiChanged,
    hover,
  });
  editorUi?.connectInspectorLayout?.(engine);
  return Object.freeze({
    publish: () => editorUi?.publishInspectorLayout?.(),
    readUi: () =>
      editorUi?.readInspectorLayoutUi?.() ||
      Object.freeze({
        panel: "section",
        paddingIndependent: false,
        pendingConstraint: null,
        menu: null,
      }),
    changeUi: (change) => {
      const patch = {};
      if (typeof change?.paddingIndependent === "boolean")
        patch.paddingIndependent = change.paddingIndependent;
      if (change?.panel === "section" || change?.panel === "grid")
        patch.panel = change.panel;
      return editorUi?.changeInspectorLayoutUi?.(Object.freeze(patch)) === true;
    },
    cancelInteractions: () => editorUi?.cancelInspectorLayoutInteractions?.(),
    dispose: () => editorUi?.disconnectInspectorLayout?.(),
  });
}
