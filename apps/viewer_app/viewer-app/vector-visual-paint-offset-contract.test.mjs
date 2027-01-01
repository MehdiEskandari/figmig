import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.resolve(here, '..', 'viewer-app.js'), 'utf8');
const iosManifest = JSON.parse(fs.readFileSync(
  new URL('../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json', import.meta.url),
  'utf8',
));
const iosNodeById = new Map(iosManifest.nodes.map((node) => [node.id, node]));

function functionSource(name) {
  const start = viewerSource.indexOf(`function ${name}`);
  const end = viewerSource.indexOf('\n    function ', start + 24);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${name} boundary must exist`);
  return viewerSource.slice(start, end);
}

function compileFunction(name) {
  return Function(`${functionSource(name)}; return ${name};`)();
}

test('the audited 7px decoded SF Symbol owns a paint-only one-pixel Y registration', () => {
  const visualPaintOffset = compileFunction('sceneDocumentVectorVisualPaintOffset');
  const lightArrow = iosNodeById.get('1016:5871');
  const darkArrow = iosNodeById.get('1016:5875');

  assert.deepEqual(visualPaintOffset(lightArrow), { x: 0, y: 1 });
  assert.deepEqual(visualPaintOffset(darkArrow), { x: 0, y: 1 });
  assert.deepEqual(visualPaintOffset({ ...lightArrow, name: 'Triangle' }), { x: 0, y: 0 });
  assert.deepEqual(visualPaintOffset({ ...lightArrow, width: 8 }), { x: 0, y: 0 });
  assert.deepEqual(visualPaintOffset({ ...lightArrow, localHeight: 8 }), { x: 0, y: 0 });
  assert.deepEqual(visualPaintOffset({ ...lightArrow, rotation: 0.25 }), { x: 0, y: 0 });
  assert.deepEqual(visualPaintOffset({
    ...lightArrow,
    absoluteTransform: { ...lightArrow.absoluteTransform, m01: 0.01 },
  }), { x: 0, y: 0 });
  assert.deepEqual(visualPaintOffset({ ...lightArrow, strokes: lightArrow.fills }), { x: 0, y: 0 });
  assert.deepEqual(visualPaintOffset({ ...lightArrow, effects: [{ type: 'DROP_SHADOW' }] }), { x: 0, y: 0 });
  assert.deepEqual(visualPaintOffset({
    ...lightArrow,
    vectorPaths: [{ ...lightArrow.vectorPaths[0], svgPath: `${lightArrow.vectorPaths[0].svgPath} ` + 'L 0 0' }],
  }), { x: 0, y: 0 });
});

test('committed SVG, interactive SVG, and GPU triangles share the same paint offset without moving geometry owners', () => {
  const committedSvg = functionSource('renderVectorSvgNode');
  const interactiveSvg = functionSource('renderVectorOverlayNode');
  const gpuTriangles = functionSource('vectorTrianglePrimitives');

  assert.match(committedSvg, /sceneDocumentVectorVisualPaintOffset\(node\)/);
  assert.match(committedSvg, /transform="translate\(\$\{roundMetric\(visualPaintOffset\.x\)\} \$\{roundMetric\(visualPaintOffset\.y\)\}\)"/);
  assert.match(interactiveSvg, /sceneDocumentVectorVisualPaintOffset\(node\)/);
  assert.match(interactiveSvg, /transform="translate\(\$\{roundMetric\(visualPaintOffset\.x\)\} \$\{roundMetric\(visualPaintOffset\.y\)\}\)"/);
  assert.match(gpuTriangles, /sceneDocumentVectorVisualPaintOffset\(node\)/);
  assert.match(gpuTriangles, /paint-offset:/);
  assert.match(gpuTriangles, /\+ paintOffsetX/);
  assert.match(gpuTriangles, /\+ paintOffsetY/);
  assert.equal(
    [...viewerSource.matchAll(/sceneDocumentVectorVisualPaintOffset\(node\)/g)].length,
    4,
    'only the helper definition and three paint owners may consume the offset',
  );
});
