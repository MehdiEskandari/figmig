import { existsSync as hasFixture } from 'node:fs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const viewerUrl = new URL('../viewer-app.js', import.meta.url);
const fixtureUrl = new URL(
  '../../converter_app/jobs/1f0f7e9c9d20417a80896ff80c4d9f9c/manifest.json',
  import.meta.url,
);

test('Videos fixture exposes reloadable navigation, overlay, media, and swap state', { skip: !hasFixture(new URL('../../converter_app/jobs/1f0f7e9c9d20417a80896ff80c4d9f9c/manifest.json', import.meta.url)) && 'Optional local design not imported' }, async () => {
  const manifest = JSON.parse(await readFile(fixtureUrl, 'utf8'));
  const nodeById = new Map(manifest.nodes.map((node) => [String(node.id), node]));

  for (const frameId of ['62:3070', '62:3100', '62:3130']) {
    assert.equal(nodeById.get(frameId)?.type, 'FRAME');
  }
  assert.ok(
    (nodeById.get('62:3072')?.fills || [])
      .some((paint) => String(paint?.type || '').includes('VIDEO')),
  );
  assert.equal(nodeById.get('1507:2757')?.name, 'Carousel overlay');
  assert.ok(
    (nodeById.get('1507:2638')?.prototypeInteractions || [])
      .flatMap((interaction) => interaction.actions || [])
      .some((action) => (
        action.navigationType === 'OVERLAY'
        && action.destinationId === '1507:2757'
      )),
  );
  assert.ok(
    (nodeById.get('403:1897')?.prototypeInteractions || [])
      .flatMap((interaction) => interaction.actions || [])
      .some((action) => (
        action.navigationType === 'SWAP_STATE'
        && action.destinationId === '774:4779'
      )),
  );
  assert.equal(
    Array.isArray(manifest.variables) || Array.isArray(manifest.variableCollections),
    false,
    'the Videos fixture cannot provide positive variable-reload evidence',
  );
});

test('Present reload is captured on pagehide and restored before the first render', async () => {
  const source = await readFile(viewerUrl, 'utf8');
  assert.match(
    source,
    /window\.addEventListener\('pagehide', persistPrototypePlaybackReloadSession\)/,
  );
  assert.match(
    source,
    /function persistPrototypePlaybackReloadSession\(\)[\s\S]*?capturePrototypePlaybackMediaRuntimeState\(\)[\s\S]*?createPrototypePlaybackReloadSnapshot\(\{[\s\S]*?prototypePlaybackScrollOffsets[\s\S]*?prototypePlaybackSharedScrollOffsets[\s\S]*?prototypePlaybackMediaRuntimeState/,
  );
  assert.match(
    source,
    /function exitPrototypePlayback\(\)[\s\S]*?clearPrototypePlaybackTimers\(\);[\s\S]*?clearPrototypePlaybackReloadSession\(\)/,
  );

  const restoreIndex = source.indexOf(
    'const prototypePlaybackReloadRestored = (',
  );
  const initialRenderIndex = source.indexOf(
    'await renderInitialBootstrapFrame({',
    restoreIndex,
  );
  assert.ok(restoreIndex >= 0);
  assert.ok(initialRenderIndex > restoreIndex);
  assert.match(
    source.slice(restoreIndex, initialRenderIndex),
    /restorePrototypePlaybackReloadSessionBeforeInitialRender\(\)/,
  );
  assert.match(
    source,
    /applyPrototypePlaybackReloadSnapshot\(snapshot, \{[\s\S]*?prototypePlaybackScrollOffsets[\s\S]*?prototypePlaybackSharedScrollOffsets[\s\S]*?prototypePlaybackMediaRuntimeState[\s\S]*?state\.pageId = frame\.pageId[\s\S]*?state\.selectedId = frame\.id/,
  );
  assert.match(
    source,
    /function restorePrototypePlaybackReloadSessionBeforeInitialRender\(\)[\s\S]*?viewerLocationState\(\)[\s\S]*?prototypePlaybackFrameForNode\(requestedSelectionNode\)[\s\S]*?prototypePlaybackReloadRouteDecision\(snapshot,[\s\S]*?clearPrototypePlaybackReloadSession\(\);[\s\S]*?return startPrototypePlayback\(snapshot\.mode\);[\s\S]*?applyPrototypePlaybackReloadSnapshot\(snapshot/,
  );
  assert.match(
    source,
    /function applyViewerLocationState\(options = \{\}\)[\s\S]*?if \(state\.prototypePlaybackActive\) \{[\s\S]*?prototypePlaybackFrameForNode\(selectionNode\)[\s\S]*?prototypePlaybackReloadRouteDecision\(\{[\s\S]*?startFrameId: playbackStartFrame[\s\S]*?requestedPageId: nextPageId[\s\S]*?state\.prototypePlaybackSavedState = \{[\s\S]*?pageId: state\.pageId[\s\S]*?selectedId: state\.selectedId[\s\S]*?clearPrototypePlaybackTimers\(\);[\s\S]*?return startPrototypePlayback\(state\.prototypeViewMode\);/,
  );
});
