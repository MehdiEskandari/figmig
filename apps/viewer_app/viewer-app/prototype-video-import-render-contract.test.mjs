import assert from 'node:assert/strict';
import {
  readFileSync,
  readdirSync,
} from 'node:fs';
import test from 'node:test';

import {
  prototypeTopVisibleVideoPaint,
} from './prototype-playback-utils.js';
import {
  prototypeVideoElementLayout,
} from './prototype-video-geometry.js';

const jobUrl = new URL(
  '../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/',
  import.meta.url,
);
const manifest = JSON.parse(readFileSync(new URL('manifest.json', jobUrl), 'utf8'));
const nodeById = new Map(
  manifest.nodes.map((node) => [String(node.id), node]),
);
const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

function visibleVideoPaints(node) {
  return (node?.fills || []).filter((paint) => (
    paint?.visible !== false
    && String(paint?.type || '').toUpperCase() === 'VIDEO'
  ));
}

function videoAssetBytes(videoRef) {
  return readFileSync(new URL(`assets/videos/${videoRef}.mp4`, jobUrl));
}

test('registered Videos fixture preserves 34 playable H264 MP4 assets and manifest bindings', () => {
  const videoAssets = readdirSync(new URL('assets/videos/', jobUrl))
    .filter((name) => name.endsWith('.mp4'));
  assert.equal(videoAssets.length, 34);
  for (const assetName of videoAssets) {
    const bytes = readFileSync(new URL(`assets/videos/${assetName}`, jobUrl));
    assert.equal(bytes.subarray(4, 8).toString('ascii'), 'ftyp');
    assert.equal(
      bytes.includes(Buffer.from('avc1')),
      true,
      `${assetName} must retain an H264/AVC video stream`,
    );
  }

  const videoNodes = manifest.nodes.filter((node) => visibleVideoPaints(node).length);
  assert.equal(videoNodes.length, 60);
  const videoPaintEntries = videoNodes.flatMap((node) => (
    visibleVideoPaints(node).map((paint) => ({ node, paint }))
  ));
  assert.equal(videoPaintEntries.length, 62);
  assert.deepEqual(
    videoPaintEntries
      .filter(({ paint }) => !paint.videoRef)
      .map(({ node }) => String(node.id)),
    ['1454:2544'],
    'the authored empty video fill has no source bytes or intrinsic dimensions',
  );
  assert.equal(
    videoPaintEntries.filter(({ paint }) => !!paint.videoRef).length,
    61,
  );
  for (const node of videoNodes) {
    for (const paint of visibleVideoPaints(node)) {
      if (!paint.videoRef) continue;
      assert.match(String(paint.videoRef || ''), /^[a-f0-9]{40}$/);
      assert.match(
        String(manifest.imageMap?.[paint.videoRef] || ''),
        new RegExp(`/assets/videos/${paint.videoRef}\\.mp4$`),
      );
      assert.ok(videoAssetBytes(paint.videoRef).length > 12);
    }
  }
});

test('registered transformed video fills retain exact crop geometry', () => {
  const node = nodeById.get('1534:2746');
  const paint = visibleVideoPaints(node)[0];
  assert.deepEqual(paint.transform, {
    m00: 0.602679,
    m01: 0,
    m02: 0.197656,
    m10: 0,
    m11: 1.007143,
    m12: 0,
  });
  const layout = prototypeVideoElementLayout(paint, node.width, node.height);
  assert.equal(layout.mode, 'STRETCH');
  assert.equal(layout.objectFit, 'fill');
  assert.ok(Math.abs(layout.left - -98.3886944791506) < 1e-9);
  assert.ok(Math.abs(layout.top) < 1e-9);
  assert.ok(Math.abs(layout.width - 497.7774238027209) < 1e-9);
  assert.ok(Math.abs(layout.height - 279.9999602836936) < 1e-9);
});

test('registered two-video fills bind the live topmost video and its own poster', () => {
  for (const nodeId of ['1307:2289', '1536:2770']) {
    const node = nodeById.get(nodeId);
    const videoPaints = visibleVideoPaints(node);
    assert.deepEqual(
      videoPaints.map((paint) => ({
        videoRef: paint.videoRef,
        posterRef: paint.imageRef,
        mode: paint.imageScaleMode,
        opacity: paint.opacity,
        visible: paint.visible !== false,
      })),
      [
        {
          videoRef: '28d810dbc93d67a17716f10d117396c8aeb4bdb9',
          posterRef: 'bf712c86a0255e744d1b6725685ef9a30e007a52',
          mode: 'FILL',
          opacity: 1,
          visible: true,
        },
        {
          videoRef: 'fb1577f343b391f66a2b16256f703607efdf60ea',
          posterRef: '2af1b473ead67dc7d2dd4a7445c803465fa23285',
          mode: 'FILL',
          opacity: 1,
          visible: true,
        },
      ],
    );
    const owner = prototypeTopVisibleVideoPaint(node.fills);
    assert.equal(owner, videoPaints[1]);
    assert.match(
      String(manifest.imageMap?.[owner.videoRef] || ''),
      /\/assets\/videos\/fb1577f343b391f66a2b16256f703607efdf60ea\.mp4$/,
    );
    assert.match(
      String(manifest.imageMap?.[owner.imageRef] || ''),
      /\/assets\/images\/2af1b473ead67dc7d2dd4a7445c803465fa23285\.png$/,
    );
    assert.equal(
      prototypeVideoElementLayout(owner, node.width, node.height).objectFit,
      'cover',
    );
  }
});

test('registered Boolean video keeps authored clip geometry and topmost composite owner', () => {
  const node = nodeById.get('1536:2770');
  const videoPaints = visibleVideoPaints(node);
  assert.equal(node.type, 'BOOLEAN_OPERATION');
  assert.equal(node.vectorPaths.length, 1);
  assert.equal(node.vectorPaths[0].windingRule, 'ODD');
  assert.match(node.vectorPaths[0].svgPath, /^M 269\.24 53\.58/);
  assert.equal(videoPaints.length, 2);
  assert.equal(prototypeTopVisibleVideoPaint(node.fills), videoPaints[1]);

  assert.match(
    viewerSource,
    /function prototypeVideoShapePath\([\s\S]*?const authoredPath = \(node\?\.vectorPaths \|\| \[\]\)[\s\S]*?return authoredPath;/,
  );
  assert.match(
    viewerSource,
    /const shapeClip = shapePath[\s\S]*?clip-path:path\([\s\S]*?prototype-video-shape-clip/,
  );
  assert.match(
    viewerSource,
    /videoPaintStackLayerMarkup\(renderNode, paint, 'before'\)[\s\S]*?videoPaintStackLayerMarkup\(renderNode, paint, 'after'\)/,
  );
  assert.match(
    viewerSource,
    /buildPrototypePlaybackDocumentSceneNodes\(page\)[\s\S]*?filter\(\(node\) => !prototypeVideoOwnerPaint\(node\)\)/,
  );
});

test('registered Scrolling homepage keeps STRETCH media under its authored blend stack and instance clip', () => {
  const instance = nodeById.get('557:1819');
  const component = nodeById.get('453:2266');
  const background = nodeById.get('451:2369');
  const paint = visibleVideoPaints(background)[0];

  assert.equal(instance.type, 'INSTANCE');
  assert.equal(instance.symbolId, component.id);
  assert.equal(instance.clipsContent, true);
  assert.equal(
    instance.instanceDerived.some((entry) => entry.pathKey === background.id),
    true,
  );
  assert.deepEqual(
    background.fills.map((fill) => ({
      type: fill.type,
      blendMode: fill.blendMode,
      mode: fill.imageScaleMode,
    })),
    [
      { type: 'SOLID', blendMode: 'NORMAL', mode: undefined },
      { type: 'VIDEO', blendMode: 'NORMAL', mode: 'STRETCH' },
      { type: 'SOLID', blendMode: 'SATURATION', mode: undefined },
      { type: 'SOLID', blendMode: 'MULTIPLY', mode: undefined },
      { type: 'SOLID', blendMode: 'LIGHTEN', mode: undefined },
    ],
  );
  assert.deepEqual(paint.transform, {
    m00: 1,
    m01: 0,
    m02: 0,
    m10: 0,
    m11: 0.957265,
    m12: 0.04416,
  });
  const layout = prototypeVideoElementLayout(paint, background.width, background.height);
  assert.equal(layout.mode, 'STRETCH');
  assert.equal(layout.objectFit, 'fill');
  assert.ok(Math.abs(layout.left) < 1e-9);
  assert.ok(Math.abs(layout.top - -15.500159308028602) < 1e-9);
  assert.ok(Math.abs(layout.width - 624) < 1e-9);
  assert.ok(Math.abs(layout.height - 350.99998433035785) < 1e-9);

  assert.match(
    viewerSource,
    /videoPaintStackLayerMarkup\(renderNode, paint, 'before'\)[\s\S]*?videoPaintStackLayerMarkup\(renderNode, paint, 'after'\)/,
  );
  assert.match(
    viewerSource,
    /background-blend-mode:\$\{layer\.blendMode \|\| 'normal'\}[\s\S]*?mix-blend-mode:\$\{layer\.blendMode \|\| 'normal'\}/,
  );
  assert.match(
    viewerSource,
    /data-prototype-video-scale-mode="\$\{escapeHtml\(videoLayout\.mode\)\}"[\s\S]*?\$\{clipInsetStyle\(renderNode\)\}/,
  );
});

test('Inspector preview and Present runtime resolve video and poster independently across reload', () => {
  assert.match(
    viewerSource,
    /function sceneDocumentVideoHref\(paint\)[\s\S]*?documentAssetResolver\.renderUrlForAsset\(videoRef, videoUrl\)/,
  );
  assert.match(
    viewerSource,
    /<video src="\$\{escapeHtml\(src\)\}"\$\{poster \? ` poster="/,
  );
  assert.match(
    viewerSource,
    /data-prototype-video-node-id[\s\S]*?preload="metadata" playsinline/,
  );
  assert.match(
    viewerSource,
    /capturePrototypePlaybackMediaRuntimeState\(\)[\s\S]*?prototypePlaybackMediaRuntimeState/,
  );
});
