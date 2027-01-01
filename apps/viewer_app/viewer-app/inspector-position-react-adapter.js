import { parseInspectorNumericExpression } from './inspector-numeric-expression.js';
export { createInspectorPositionPresentation } from './inspector-position-presentation.js';
export { createInspectorPositionTransaction } from './inspector-position-transaction.js';
export {
  createInspectorPositionCommandExecutor,
  createInspectorPositionScalarWriter,
} from './inspector-position-native-commands.js';
/** Commands and transactions are explicit native callbacks, never DOM event replay. */
export function createInspectorPositionReactAdapter({
  getContext,
  read,
  format,
  begin,
  preview,
  finish,
  execute,
  uiChanged = () => {},
  editorUi,
}) {
  const engine = Object.freeze({
    context: getContext,
    read,
    parse: parseInspectorNumericExpression,
    format,
    begin,
    preview,
    finish,
    execute,
    uiChanged,
  });
  editorUi?.connectInspectorPosition?.(engine);
  return Object.freeze({
    publish: () => editorUi?.publishInspectorPosition?.(),
    readUi: () =>
      editorUi?.readInspectorPositionUi?.() ||
      Object.freeze({ constraintsPreviewOpen: false, menu: null }),
    cancelInteractions: () => editorUi?.cancelInspectorPositionInteractions?.(),
    dispose: () => editorUi?.disconnectInspectorPosition?.(),
  });
}
