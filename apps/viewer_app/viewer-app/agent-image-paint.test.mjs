import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import * as utils from '../core/utils.js';
import { agentImagePaint, prepareAgentImageFills } from './agent-image-paint.js';
import { normalizeMcpOperations, operationsSchema } from '../../agent_app/mcp-operations.mjs';
import { prepareAgentsOperations } from './agents-operation-plan.js';
import { createDocumentAssetResolver } from './document-asset-resolver.js';
import { portableDocumentAssetCandidates, rewritePortableDocumentAssetStrings } from './portable-local-copy-utils.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';

const { PNG, jpegjs } = createRequire(import.meta.url)('playwright-core/lib/utilsBundle');
const layer = { id: 'hero', type: 'FRAME', pageId: 'page', width: 100, height: 100 };
const target = { rootId: layer.id, pageId: layer.pageId, nodeById: new Map([[layer.id, layer]]), isLocked: () => false };
const image = (data, format = 'png') => ({ type: 'IMAGE', dataUrl: 'data:image/' + format + ';base64,' + data.toString('base64') });
const sample = { width: 4, height: 2, data: Buffer.alloc(32, 255) };
const png = PNG.sync.write(sample);
const jpeg = jpegjs.encode(sample).data;
const patch = fields => ({ type: 'patch_node', targetId: layer.id, payload: JSON.stringify(fields) });
const decode = async blob => {
  const data = Buffer.from(await blob.arrayBuffer());
  return blob.type === 'image/png' ? PNG.sync.read(data) : jpegjs.decode(data);
};

async function plan(actions, decoder = decode) {
  const imageFills = await prepareAgentImageFills(actions, decoder);
  return prepareAgentsOperations(actions, { ...target, imageFills }).map(op => JSON.parse(op.payload));
}

test('JPEG create and PNG patch produce native self-contained image fills and close decoded bitmaps', async () => {
  let closed = 0;
  const [created, patched] = await plan([
    { type: 'create_node', ref: 'new:photo', payload: JSON.stringify({ type: 'RECTANGLE', fill: image(jpeg, 'jpeg') }) },
    patch({ fills: ['#FFFFFF', { ...image(png), scaleMode: 'FIT', opacity: 0.6 }] }),
  ], async blob => ({ ...await decode(blob), close() { closed++; } }));
  assert.equal(closed, 2);
  const a = agentImagePaint(created.fill), b = agentImagePaint(patched.fills[1]);
  assert.match(a.imageRef, /^local-asset-[0-9a-f]{32}$/);
  assert.notEqual(a.imageRef, b.imageRef);
  assert.equal(a.imageHash, a.imageRef);
  assert.equal(a.imageUrl, image(jpeg, 'jpeg').dataUrl);
  assert.equal(a.imageScaleMode, 'FILL');
  assert.equal(b.imageScaleMode, 'FIT');
  assert.equal(b.opacity, 0.6);
  assert.equal(b.originalImageWidth, 4);
  assert.equal(b.originalImageHeight, 2);
  assert.equal(JSON.stringify(b).split('data:image/').length, 2);
});

test('portable save and cold reload retain the same raster for GPU and SVG screenshot paths', async () => {
  const [fields] = await plan([patch({ fill: image(png) })]);
  const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
  const native = ['escapeHtml', 'agentsProfessionalPaint', 'sceneDocumentImageHref', 'sceneDocumentImagePaintMarkup', 'imagePreserveAspectRatio',
    'gpuImageFillForNode', 'isMediaAssetPaint'].map(name => viewerFunctionSource(source, name)).join('\n');
  const data = { imageMap: {} };
  const env = {
    data, documentAssetResolver: createDocumentAssetResolver({ documentId: 'doc', imageMap: data.imageMap }),
    utils, agentImagePaint, roundMetric: utils.roundMetric, figmaCornerRadiiValues: () => 0,
    imageHasAdjustments: () => false, imageTransformRotationDegrees: () => 0,
    imageAdjustmentFilterStyle: () => '', cssMixBlendModeForPaint: () => '', imageTransformRotationSvgAttr: () => '',
    sceneDocumentShapeMarkup: () => '<rect/>',
  };
  const { gpu, svg, paintFor } = Function('env', 'with(env){' + native +
    '\nreturn {gpu:gpuImageFillForNode,svg:sceneDocumentImagePaintMarkup,paintFor:agentsProfessionalPaint}}')(env);
  const manifest = { nodes: [{ ...layer, fills: [paintFor(fields.fill)] }] };
  assert.deepEqual(portableDocumentAssetCandidates({ documentId: 'doc', manifest }), []);
  const [paint] = JSON.parse(JSON.stringify(rewritePortableDocumentAssetStrings(manifest))).nodes[0].fills;
  const tile = gpu(layer, paint);
  assert.equal(tile.imageUrl, image(png).dataUrl);
  assert.deepEqual(tile.uvMin, [0.25, 0]);
  assert.deepEqual(tile.uvMax, [0.75, 1]);
  for (const [imageScaleMode, aspect] of [['FILL', 'slice'], ['FIT', 'meet']]) {
    const { bodyMarkup } = svg(layer, { ...paint, imageScaleMode }, 'rect', 100, 100, 'photo');
    assert.ok(bodyMarkup.includes('href="' + image(png).dataUrl + '"'));
    assert.ok(bodyMarkup.includes('xMidYMid ' + aspect));
  }
  assert.deepEqual(data.imageMap, {});
});

test('a photo larger than the normal properties budget passes through the real MCP schema', async () => {
  const data = Buffer.alloc(384 * 256 * 4);
  let seed = 21;
  for (let i = 0; i < data.length; i++) {
    seed = seed * 16807 % 2147483647;
    data[i] = seed & 255;
  }
  const fill = image(jpegjs.encode({ width: 384, height: 256, data }, 70).data, 'jpeg');
  assert.ok(fill.dataUrl.length > 100_000);
  const actions = normalizeMcpOperations(operationsSchema.parse([patch({ fill })]), layer.id);
  const [fields] = await plan(actions);
  assert.equal(agentImagePaint(fields.fill).imageUrl, fill.dataUrl);
  await assert.rejects(plan([patch({ name: 'a'.repeat(100_001) })]), /100,000/);
});

test('valid WebP lossless header passes to the decoder once per unique raster', async () => {
  const webp = image(Buffer.from('UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==', 'base64'), 'webp');
  let decoded = 0;
  const [fields] = await plan([patch({ fills: [webp, webp] })], async blob => {
    assert.equal(blob.type, 'image/webp');
    decoded++;
    return { width: 1, height: 1 };
  });
  assert.equal(decoded, 1);
  assert.equal(fields.fills[0].imageRef, fields.fills[1].imageRef);
});

test('untrusted URLs, mismatched signatures and oversized dimensions never reach a decoder', async () => {
  const giant = Buffer.from(png);
  giant.writeUInt32BE(20000, 16);
  let attempts = 0;
  for (const dataUrl of ['https://example.com/image.jpg', 'javascript:alert(1)', 'data:image/svg+xml;base64,PHN2Zy8+',
    'data:image/png;base64,PHN2Zy8+', image(giant).dataUrl, image(jpeg).dataUrl, image(png).dataUrl + '"',
    image(Buffer.concat([png, Buffer.alloc(700 * 1024)])).dataUrl]) {
    await assert.rejects(plan([patch({ fill: { type: 'IMAGE', dataUrl } })], () => { attempts++; }));
  }
  assert.equal(attempts, 0);
  await assert.rejects(plan([patch({ fill: image(png.subarray(0, 49)) })]), /decoded/);
});

test('batch and operation constraints reject invalid image fields without changing the layer', async () => {
  const fill = image(png);
  for (const fields of [{ stroke: fill }, { fill: { ...fill, imageRef: 'remote' } },
    { fill: { ...fill, opacity: 2 } }, { fill: { ...fill, scaleMode: 'CROP' } }]) {
    await assert.rejects(plan([patch(fields)]));
  }
  assert.throws(() => prepareAgentsOperations([patch({ fill })], target), /not decoded/);
  const large = image(Buffer.concat([png, Buffer.alloc(360 * 1024)]));
  await assert.rejects(plan([patch({ fills: [large, large] })], () => sample), /700 KiB/);
  assert.equal(layer.fills, undefined);
});
