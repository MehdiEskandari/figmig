import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { createLayoutTestPresentation, renderLayoutSnapshot } from '../inspector/inspector-layout-react-test-support.mjs';
import { createInspectorLayoutRecordCommand } from './inspector-layout-record-command.js';
import { runInNewContext } from 'node:vm';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.resolve(dirname, '..', 'viewer-app.js'), 'utf8');

function nativeAspect() {
  const start = viewerSource.indexOf('function isAspectRatioLocked(');
  const end = viewerSource.indexOf('function autoLayoutFlowValue(', start);
  assert.ok(start >= 0 && end > start);
  const native = {}; runInNewContext(viewerSource.slice(start, end), native);return native;
}

test('decoded iOS aspect-ratio state renders as the checked Layout control', () => {
  const weatherVariant = {
    id: '1324:17939',
    pageId: '1002:6666',
    type: 'SYMBOL',
    kind: 'VARIANT',
    name: 'Type=Weather',
    width: 56,
    height: 56,
    constrainProportions: true,
    clipsContent: true,
  };
  const snapshot = createLayoutTestPresentation({ isAspectRatioLocked: nativeAspect().isAspectRatioLocked }).read({ node: weatherVariant });
  assert.deepEqual(snapshot.aspect, { enabled: true, checked: true });
  const markup = renderLayoutSnapshot(snapshot);

  assert.match(
    markup,
    /aria-label="Lock aspect ratio"[^>]*role="checkbox" aria-checked="true"/,
  );
});

test('aspect-ratio command and canvas resizing share the three native persisted record flags', () => {
  const native = nativeAspect();
  const command = createInspectorLayoutRecordCommand({ isAspectLocked: native.isAspectRatioLocked, aspect: native.setAspectRatioLocked })({ kind: 'aspect' });
  for (const flag of ['proportionsConstrained', 'constrainProportions', 'preserveRatio']) {
    const node = { id: 'shape', width: 56, height: 42, [flag]: true };
    const original = structuredClone(node), off = command.mutate(node), on = command.mutate(off);
    assert.equal(native.isAspectRatioLocked(off), false);
    assert.equal(native.isAspectRatioLocked(on), true);
    for (const value of ['proportionsConstrained', 'constrainProportions', 'preserveRatio']) {
      assert.equal(off[value], false);assert.equal(on[value], true);
    }
    assert.deepEqual(node, original);
    assert.equal(on.width, 56);assert.equal(on.height, 42);
  }
  assert.equal(command.options.reflowAutoLayout, false);
  assert.match(viewerSource, /function resizedNodeWithAspectLock\(node, property, nextValue\)[\s\S]*if \(!isAspectRatioLocked\(node\)\)/);
  assert.match(viewerSource, /keepAspect: modifiers\.keepAspect \|\| isAspectRatioLocked\(node\)/);
});
