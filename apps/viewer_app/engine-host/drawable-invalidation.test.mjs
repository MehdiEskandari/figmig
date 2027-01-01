import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { EngineHost } from './host.js';
import { directCommandSignature, sceneDrawableSourceSignature } from './batches.js';

const red = [1, 0, 0, 1];
const green = [0, 0.6, 0, 1];
const rect = { x: 20, y: 20, w: 120, h: 120, fillKind: 'solid', fillColor: red };
const scene = (paintedRects, extra = {}) => ({ pageId: 'audit', bounds: { x: 0, y: 0, w: 500, h: 500 }, paintedRects, ...extra });

test('the viewer frame gate observes paint edits beyond the first 24 entries', () => {
  const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
  const start = source.indexOf('    function renderHostHash(');
  const end = source.indexOf('    function buildRenderHostSnapshots(', start);
  const context = vm.createContext({ roundMetric: n => Math.round(n * 100) / 100, sceneDrawableSourceSignature });
  const signature = vm.runInContext(source.slice(start, end) + ';renderHostSnapshotSignature', context);
  const before = scene(Array.from({ length: 30 }, (_, i) => ({ ...rect, x: i * 130 })));
  const after = scene(before.paintedRects.map((entry, i) => i === 25 ? { ...entry, fillColor: green } : entry));
  assert.notEqual(signature('base', before, before), signature('base', after, after));
  const radius = scene([{ ...rect, cornerRadius: 24 }]);
  assert.notEqual(signature('base', scene([rect]), scene([rect])), signature('base', radius, radius));
});

test('a fill edit at unchanged bounds replaces cached drawing commands', () => {
  const host = new EngineHost({ forceMockEngine: true });
  host.setScene(scene([rect]));
  const before = host.sceneDirectCommands;
  const beforeVersion = host.directCommandVersion();
  host.setScene(scene([{ ...rect, fillColor: green }]));
  assert.deepEqual(host.sceneDirectCommands[0].color, green);
  assert.notEqual(host.sceneDirectCommands, before);
  assert.notEqual(host.directCommandVersion(), beforeVersion);
  const after = host.sceneDirectCommands;
  host.setScene(scene([{ ...rect, fillColor: green }], { selectedRect: { x: 5, y: 5, w: 50, h: 50 } }));
  assert.equal(host.sceneDirectCommands, after, 'query-only changes must still reuse the drawable commands');
});

test('snapshot paint, stroke, geometry, ordering and effect edits invalidate cached commands', () => {
  const changes = [
    { cornerRadius: 24 }, { shapeKind: 'ellipse' }, { rotation: 30 },
    { fillColor: green }, { strokeColor: green, strokeWidth: 4 },
    { strokeAlign: 'OUTSIDE' }, { drawOrder: 2 },
    { fillKind: 'backgroundBlur', shadowSigma: 20 },
    { shadowInner: [2, 3, 40, 50] }, { shadowCorner: 12 }, { shadowColor: green },
  ];
  const before = sceneDrawableSourceSignature(scene([rect]));
  for (const change of changes) {
    assert.notEqual(sceneDrawableSourceSignature(scene([{ ...rect, ...change }])), before, JSON.stringify(change));
  }
  const host = new EngineHost({ forceMockEngine: true });
  host.setScene(scene([rect]));
  host.setScene(scene([{ ...rect, cornerRadius: 24, strokeColor: green, strokeWidth: 4, strokeAlign: 'OUTSIDE' }]));
  assert.equal(host.sceneDirectCommands[0].cornerRadius, 24);
  assert.equal(host.sceneDirectCommands[1].x, 16);
  assert.equal(host.sceneDirectCommands[1].w, 128);
  host.setScene(scene([{ ...rect, rotation: 90 }]));
  assert.equal(host.sceneDirectCommands[0].kind, 'fillTriangle');
  assert.equal(host.sceneDirectCommands[0].y1, 140);
});

test('unversioned image and gradient edits keep their new resource metadata', () => {
  const cases = [
    [{ ...rect, fillKind: 'image', imageId: 1, imageOpacity: 1, imageUrl: '/red.png' }, { imageUrl: '/green.png' }, 'imageUrl', '/green.png'],
    [{ ...rect, fillKind: 'image', imageId: 1, imageOpacity: 1 }, { imageId: 2 }, 'imageId', 2],
    [{ ...rect, fillKind: 'linearGradient', gradientId: 1 }, { gradientTransform: [0.5, 0.123456, 0.4, -0.2, 1, 0.5] }, 'gradientTransform', [0.5, 0.123456, 0.4, -0.2, 1, 0.5]],
    [{ ...rect, fillKind: 'linearGradient', gradientId: 1 }, { gradientColor0: green }, 'gradientColor0', green],
  ];
  for (const [before, edit, field, expected] of cases) {
    const host = new EngineHost({ forceMockEngine: true });
    host.setScene(scene([before]));
    const version = host.directCommandVersion();
    host.setScene(scene([{ ...before, ...edit }]));
    assert.deepEqual(host.sceneDirectCommands[0][field], expected);
    assert.notEqual(host.directCommandVersion(), version, field);
  }
  const image = {};
  image.self = image; // A DOM/canvas image must never be JSON-serialized.
  const before = scene([{ ...rect, fillKind: 'image', imageId: 1, imageSource: { image, revision: 1 } }]);
  const after = scene([{ ...rect, fillKind: 'image', imageId: 1, imageSource: { image, revision: 2 } }]);
  assert.notEqual(sceneDrawableSourceSignature(before), sceneDrawableSourceSignature(after));
});

test('triangle geometry and vertex-color edits invalidate both snapshot and command caches', () => {
  const triangle = { x0: 0, y0: 0, x1: 40, y1: 0, x2: 20, y2: 40, fillColor: red };
  const host = new EngineHost({ forceMockEngine: true });
  host.setScene(scene([], { vectorTriangles: [triangle] }));
  let version = host.directCommandVersion();
  host.setScene(scene([], { vectorTriangles: [{ ...triangle, x2: 30 }] }));
  assert.equal(host.sceneDirectCommands[0].x2, 30);
  assert.notEqual(host.directCommandVersion(), version);
  version = host.directCommandVersion();
  host.setScene(scene([], { vectorTriangles: [{ ...triangle, x2: 30, fillColor2: green }] }));
  assert.deepEqual(host.sceneDirectCommands[0].color2, green);
  assert.notEqual(host.directCommandVersion(), version);
  const command = { kind: 'fillTriangle', ...triangle, color: red };
  assert.notEqual(directCommandSignature([command]), directCommandSignature([{ ...command, color2: green }]));
});

test('a signature for a direct-command suffix cannot hide edits to earlier scene drawables', () => {
  const extra = { directCommandSignature: 'stable-vector-suffix', directCommands: [{ kind: 'fillRect', x: 200, y: 20, w: 40, h: 40, color: red }] };
  const host = new EngineHost({ forceMockEngine: true });
  host.setScene(scene([rect], extra));
  const version = host.directCommandVersion();
  host.setScene(scene([{ ...rect, fillColor: green }], extra));
  assert.notEqual(host.directCommandVersion(), version);
  assert.deepEqual(host.sceneDirectCommands[0].color, green);
});
