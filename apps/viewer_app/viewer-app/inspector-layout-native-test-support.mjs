import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { layoutVariableFieldsForProperty } from '../inspector/layout-variable-binding-utils.js';
import { createInspectorLayoutScalarWriter } from './inspector-layout-native-commands.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
export function nativeLayoutVariableMutators() {
  const start = source.indexOf('function nodeWithoutLayoutVariableBindings(');
  const end = source.indexOf('function resizeNodeToFitChildren(', start);
  assert.ok(start >= 0 && end > start, 'Current native Layout variable mutation owners must exist');
  const context = { Set, layoutVariableFieldsForProperty };
  runInNewContext(source.slice(start, end), context);
  // This fixture seam intentionally covers constraints/gaps/padding. Width and
  // height need the full native affine/aspect geometry harness, not fake math.
  return {
    unbind: context.nodeWithoutLayoutVariableBindings,
    numericValue(node, property, value) {
      assert.ok(!['width', 'height'].includes(property), 'Use the full native dimension integration harness');
      return context.nodeWithDetachedLayoutNumericValue(node, property, value);
    },
  };
}

/** Execute the current scalar dispatcher with real native detachment. The sink
 * records its acknowledged request; history/realtime are tested by integration. */
export function previewNativeLayoutScalar(node, property, value) {
  const start = source.indexOf('function autoLayoutNumericPropertyRequiresReflow(');
  const end = source.indexOf('function autoLayoutChoiceActionRequiresReflow(', start);
  assert.ok(start >= 0 && end > start);
  const native = {};
  runInNewContext(source.slice(start, end), native);
  let output;
  const selection = { isMulti: false, entries: [{ owner: 'document', sourceId: node.id, inspectorNode: node }] };
  const writer = createInspectorLayoutScalarWriter({
    ...nativeLayoutVariableMutators(),
    readSelection: () => ({ node, selection }), autoSizeText: (_before, next) => next,
    isLocalAutoHeightText: () => false,
    requiresReflow: native.autoLayoutNumericPropertyRequiresReflow,
    directReflow: native.autoLayoutNumericPropertyUsesDirectReflow,
    isPadding: native.isAutoLayoutPaddingProperty, format: String,
    commitSingle(mutator, target, options) { output = { record: mutator(node), target, options };return output.record; },
  });
  assert.equal(writer({ target: { kind: 'property', property } }, value, { isCurrent: () => true }), true);
  assert.ok(output);
  return output;
}
