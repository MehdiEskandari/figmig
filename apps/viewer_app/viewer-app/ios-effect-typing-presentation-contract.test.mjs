import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const fixtureManifest = JSON.parse(await readFile(
  new URL('../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json', import.meta.url),
  'utf8',
));

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

test('iOS effect fixture locks a positive numeric shadow editing record', () => {
  const node = fixtureManifest.nodes.find((entry) => entry.id === '23:1300');
  assert.deepEqual(
    [node?.name, node?.type, node?.pageId],
    ['Dark Mode=False', 'SYMBOL', '5:54'],
  );
  assert.deepEqual(node.effects?.map((effect) => ({
    type: effect.type,
    color: effect.color,
    radius: effect.radius,
    offset: effect.offset,
    blendMode: effect.blendMode,
  })), [
    {
      type: 'DROP_SHADOW',
      color: 'rgba(0, 0, 0, 0.1)',
      radius: 64,
      offset: { x: 0, y: 8 },
      blendMode: 'NORMAL',
    },
    {
      type: 'BACKGROUND_BLUR',
      color: 'rgba(0, 0, 0, 1)',
      radius: 80,
      offset: { x: 0, y: 0 },
      blendMode: 'NORMAL',
    },
  ]);
});

test('Apple Pay light payment panel is a vector-backed translucent backdrop surface', () => {
  const node = fixtureManifest.nodes.find((entry) => entry.id === '126:6448');
  assert.deepEqual(
    {
      name: node?.name,
      type: node?.type,
      width: node?.width,
      height: node?.height,
      vectorPaths: node?.vectorPaths?.length,
      fill: node?.fills?.[0],
      backgroundBlur: node?.effects?.find((effect) => effect.type === 'BACKGROUND_BLUR'),
    },
    {
      name: 'Dark Mode=False, Auth. Type=FaceID',
      type: 'SYMBOL',
      width: 375,
      height: 187,
      vectorPaths: 1,
      fill: {
        type: 'SOLID',
        opacity: 0.93,
        color: 'rgba(250, 250, 250, 1)',
        blendMode: 'NORMAL',
      },
      backgroundBlur: {
        type: 'BACKGROUND_BLUR',
        color: 'rgba(0, 0, 0, 1)',
        offset: { x: 0, y: 0 },
        radius: 80,
        spread: 0,
        showShadowBehindNode: true,
        blendMode: 'NORMAL',
      },
    },
  );
});

test('Homescreen labeled app icon locks image paint with expanded shadow bounds', () => {
  const imageNode = fixtureManifest.nodes.find((entry) => entry.id === '839:9849');
  const nestedIconInstance = fixtureManifest.nodes.find((entry) => entry.id === '839:9925');
  const outerWidgetInstance = fixtureManifest.nodes.find((entry) => entry.id === '839:9993');

  assert.deepEqual(
    {
      nestedIconSymbolId: nestedIconInstance?.symbolId,
      outerWidgetSymbolId: outerWidgetInstance?.symbolId,
      imageType: imageNode?.fills?.[0]?.type,
      imageRef: imageNode?.fills?.[0]?.imageRef,
      imageSize: [imageNode?.width, imageNode?.height],
      shadow: imageNode?.effects?.[0],
    },
    {
      nestedIconSymbolId: '839:9847',
      outerWidgetSymbolId: '839:9921',
      imageType: 'IMAGE',
      imageRef: '90ddf17897348211e1ab87b25aae60cf0223e2eb',
      imageSize: [68, 68],
      shadow: {
        type: 'DROP_SHADOW',
        color: 'rgba(0, 0, 0, 0.1)',
        offset: { x: 0, y: 10 },
        radius: 60,
        spread: 0,
        showShadowBehindNode: true,
        blendMode: 'NORMAL',
      },
    },
  );
});

test('effect numeric typing publishes immediately and Escape restores record and history', () => {
  const update = sourceBetween(
    'function updateEffectLayer(index, mutator, options = {})',
    'function syncActiveEffectMenuIndex(',
  );
  const commit = sourceBetween(
    'function commitEffectPopoverField(input',
    'function commitEffectColorField(input, options = {})',
  );
  const inputOwner = sourceBetween(
    "el.designFlyoutRoot?.addEventListener('input', (event) => {",
    "el.designFlyoutRoot?.addEventListener('pointercancel', (event) => {",
  );
  const keyStartMarker = "const effectField = event.target.closest('[data-design-effect-field]');";
  const keyEndMarker = "const effectColorField = event.target.closest('[data-design-effect-color-field]');";
  const keyStart = viewerSource.lastIndexOf(keyStartMarker);
  const keyEnd = viewerSource.indexOf(keyEndMarker, keyStart + keyStartMarker.length);
  assert.notEqual(keyStart, -1, `missing source marker: ${keyStartMarker}`);
  assert.notEqual(keyEnd, -1, `missing source marker: ${keyEndMarker}`);
  const keyOwner = viewerSource.slice(keyStart, keyEnd);
  const cancel = sourceBetween(
    'function cancelEffectPopoverFieldPreview(input)',
    'function commitEffectColorField(input, options = {})',
  );
  const preview = sourceBetween(
    'function beginInspectorMutationPreview(',
    'function inspectorReconcileElementPath(element)',
  );

  assert.match(inputOwner, /data-design-effect-field[\s\S]*commitEffectPopoverField\([\s\S]*interactive:\s*true/);
  assert.match(inputOwner, /data-design-effect-color-field[\s\S]*commitEffectColorField\([\s\S]*interactive:\s*true/);
  assert.match(update, /interactive:\s*options\.interactive === true/);
  assert.match(update, /source:\s*options\.source \|\| 'inspector-effect-field'/);
  assert.match(commit, /updateEffectLayer\(index,[\s\S]*interactive:\s*options\.interactive === true/);
  assert.match(preview, /historyCursor:\s*preservePreview[\s\S]*captureLocalHistoryCursor\(\)/);
  assert.match(cancel, /originalSelectionNode/);
  assert.match(cancel, /const originalEffects = cloneEffectList\(preview\.originalSelectionNode\.effects\) \|\| \[\]/);
  assert.match(cancel, /\(node\) => \(\{[\s\S]*\.\.\.node,[\s\S]*effects: originalEffects/);
  assert.doesNotMatch(cancel, /\(\) => original/);
  assert.match(cancel, /restoreLocalHistoryCursor\(preview\.historyCursor\)/);
  assert.match(cancel, /source:\s*'inspector-effect-field-cancel'/);
  assert.match(cancel, /persistLocalScene\(\)/);
  assert.match(keyOwner, /event\.key === 'Escape'[\s\S]*cancelEffectPopoverFieldPreview\(effectField\)/);
  assert.match(viewerSource, /const effectColorField = event\.target\.closest\('\[data-design-effect-color-field\]'\)[\s\S]*event\.key === 'Escape'[\s\S]*cancelEffectPopoverFieldPreview\(effectColorField\)/);
});
