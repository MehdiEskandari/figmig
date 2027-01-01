import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const viewerSource = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const selectionSource = fs.readFileSync(new URL('./selection-state-utils.js', import.meta.url), 'utf8');
const manifest = JSON.parse(fs.readFileSync(
  new URL(
    '../../converter_app/jobs/c31caf952c934ce0b30ef79a06014da0/manifest.json',
    import.meta.url,
  ),
  'utf8',
));

function functionSource(source, name, nextName) {
  const start = source.indexOf(`function ${name}`);
  assert.notEqual(start, -1, `${name} must exist`);
  const end = source.indexOf(`function ${nextName}`, start);
  assert.notEqual(end, -1, `${nextName} must exist after ${name}`);
  return source.slice(start, end);
}

test('iOS fixture locks a real nested stack with overlapping wallpaper, mask, and title', () => {
  const ids = ['1319:26239', '1319:26240', '1319:26241', '1319:26244'];
  const nodes = ids.map((id) => manifest.nodes.find((node) => node.id === id));
  assert.deepEqual(nodes.map((node) => [
    node?.id,
    node?.name,
    node?.type,
    node?.parentId,
    node?.pageId,
    node?.visible,
    node?.locked,
  ]), [
    ['1319:26239', 'iOS 16', 'FRAME', '1319:26168', '1002:6668', true, false],
    ['1319:26240', 'iOS 16 Wallpaper', 'INSTANCE', '1319:26239', '1002:6668', true, false],
    ['1319:26241', 'Mask', 'BOOLEAN_OPERATION', '1319:26239', '1002:6668', true, false],
    ['1319:26244', 'iOS 16', 'TEXT', '1319:26239', '1002:6668', true, false],
  ]);
  assert.ok(nodes[1].x < nodes[3].x + nodes[3].width);
  assert.ok(nodes[3].x < nodes[1].x + nodes[1].width);
  assert.ok(nodes[1].y < nodes[3].y + nodes[3].height);
  assert.ok(nodes[3].y < nodes[1].y + nodes[1].height);
});

test('document overlap owner preserves frontmost-root, depth, paint order, and lock visibility gates', () => {
  const direct = functionSource(
    viewerSource,
    'directDocumentSelectionIdAtClientPoint',
    'selectableDocumentDragSelectionIdAtClientPoint',
  );
  assert.match(direct, /frontmostRootId/);
  assert.match(direct, /rightDepth - leftDepth/);
  assert.match(direct, /right\?\.sortOrder[\s\S]*left\?\.sortOrder/);
  assert.match(direct, /documentNodeSelectableForMove\(sourceNode, page\)/);
  assert.match(direct, /documentNodeSelectableForMove\(selectionNode, page\)/);
});

test('local overlap owner uses Shift for toggle and primary modifier for exact replacement', () => {
  const apply = functionSource(
    selectionSource,
    'applyLocalObjectCanvasClickSelection',
    'resolveMixedSelectionEntry',
  );
  assert.match(apply, /localObjectSelectableForMove\(object, localLookup\)/);
  assert.match(apply, /event\?\.shiftKey/);
  assert.match(apply, /!directSelection && \(event\?\.metaKey \|\| event\?\.ctrlKey\)/);
  assert.match(apply, /toggleLocalObjectCommandSelection\(\[object\.id\]/);
  assert.match(apply, /directSelection \|\| !selectedLocalObjectIds\(\)\.includes\(object\.id\)/);
  assert.match(apply, /focusLocalObjectSelection\(object\.id/);
});

test('mixed and DOM local click paths share the same modifier owner', () => {
  const calls = viewerSource.match(/applyLocalObjectCanvasClickSelection\(/g) || [];
  assert.equal(calls.length, 5);
  assert.match(
    viewerSource,
    /applyLocalObjectCanvasClickSelection\(mixedLocalObject\.id, event, \{[\s\S]*?directSelection: moveToolDirectSelectionRequested\(event\)/,
  );
  assert.match(
    viewerSource,
    /applyLocalObjectCanvasClickSelection\(localObjectId, event, \{[\s\S]*?directSelection: moveToolDirectSelectionRequested\(event\)/,
  );
});

test('overlap selection publishes through the canonical same-frame surfaces without history mutation', () => {
  const focus = functionSource(
    selectionSource,
    'focusLocalObjectSelection',
    'applyLocalObjectCanvasClickSelection',
  );
  const sync = functionSource(
    selectionSource,
    'syncSelectionSurfaces',
    'focusLocalObjectSelection',
  );
  const apply = functionSource(
    selectionSource,
    'applyLocalObjectCanvasClickSelection',
    'resolveMixedSelectionEntry',
  );
  assert.match(focus, /selectionController\.commit/);
  assert.match(focus, /syncSelectionSurfaces/);
  assert.match(sync, /updateLayerSelectionDom/);
  assert.match(sync, /renderInspector/);
  assert.match(sync, /refreshSelectionChromeFast/);
  assert.match(sync, /syncCanvasApplicationAccessibility/);
  assert.doesNotMatch(apply, /history|persist|realtime/i);
});

test('repeated-click cycling remains dormant without Figma evidence', () => {
  const calls = viewerSource.match(/nextDocumentSelectionCandidateIdAtClientPoint\(/g) || [];
  assert.equal(calls.length, 1);
});
