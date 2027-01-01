import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { nodeWithClipContent } from './clip-content-utils.js';

const viewerSource = fs.readFileSync(
  new URL('../viewer-app.js', import.meta.url),
  'utf8',
);
const iosManifest = JSON.parse(fs.readFileSync(
  new URL(
    '../../converter_app/jobs/c31caf952c934ce0b30ef79a06014d9e/manifest.json',
    import.meta.url,
  ),
  'utf8',
));
const iosNodes = Array.isArray(iosManifest.nodes)
  ? iosManifest.nodes
  : Object.values(iosManifest.nodes || {});
const iosNodeById = new Map(iosNodes.map((node) => [String(node.id), node]));

test('iOS App Icon fixture proves Clip content changes visible child overflow', () => {
  const frame = iosNodeById.get('839:9848');
  const child = iosNodeById.get('839:9849');

  assert.deepEqual(
    {
      id: frame?.id,
      pageId: frame?.pageId,
      type: frame?.type,
      width: frame?.width,
      height: frame?.height,
      clipsContent: frame?.clipsContent,
      frameMaskDisabled: frame?.frameMaskDisabled,
    },
    {
      id: '839:9848',
      pageId: '1002:6666',
      type: 'FRAME',
      width: 60,
      height: 60,
      clipsContent: true,
      frameMaskDisabled: false,
    },
  );
  assert.equal(child?.parentId, frame.id);
  assert.equal(child?.localTransform?.m02, -4);
  assert.equal(child?.localTransform?.m12, -4);
  assert.equal(child?.width, 68);
  assert.equal(child?.height, 68);
  assert.ok(child.localTransform.m02 < 0);
  assert.ok(child.localTransform.m02 + child.width > frame.width);
  assert.ok(child.localTransform.m12 < 0);
  assert.ok(child.localTransform.m12 + child.height > frame.height);
});

test('Clip content mutation keeps canonical and decoded inverse carriers atomic', () => {
  const source = iosNodeById.get('839:9848');
  const unclipped = nodeWithClipContent(source, false);
  const reclipped = nodeWithClipContent(unclipped, true);

  assert.equal(source.clipsContent, true);
  assert.equal(source.frameMaskDisabled, false);
  assert.equal(unclipped.clipsContent, false);
  assert.equal(unclipped.frameMaskDisabled, true);
  assert.equal(reclipped.clipsContent, true);
  assert.equal(reclipped.frameMaskDisabled, false);
  assert.equal(unclipped.id, source.id);
  assert.equal(unclipped.width, source.width);
  assert.notEqual(unclipped, source);
});

test('Inspector checkbox commits the atomic record through the existing layout lifecycle', () => {
  const start = viewerSource.indexOf(
    "const layoutCheckbox = event.target.closest('[data-design-input=\"layout-clips-content\"]');",
  );
  const end = viewerSource.indexOf(
    "const maskCheckbox = event.target.closest('[data-design-input=\"layer-mask\"]');",
    start,
  );
  const handlerSource = viewerSource.slice(start, end);

  assert.ok(start >= 0 && end > start);
  assert.match(
    handlerSource,
    /commitSelectedNodeMutation\(\s*\(node\) => nodeWithClipContent\(node, !!layoutCheckbox\.checked\)/,
  );
  assert.match(handlerSource, /kind:\s*'layout'/);
  assert.match(handlerSource, /preserveSceneDocumentRaster:\s*true/);
  assert.match(handlerSource, /preservePendingSceneDocumentRaster:\s*true/);
  assert.match(
    viewerSource,
    /return entry\.record\?\.clipsContent === true \? childClipRectFromNode\(entry\.record\) : null/,
  );
});
