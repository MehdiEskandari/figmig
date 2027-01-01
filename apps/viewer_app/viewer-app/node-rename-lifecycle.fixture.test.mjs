import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const viewerSource = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const iosManifest = JSON.parse(fs.readFileSync(
  new URL('../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json', import.meta.url),
  'utf8',
));
const videosManifest = JSON.parse(fs.readFileSync(
  new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url),
  'utf8',
));

function functionSource(name) {
  const start = viewerSource.indexOf(`function ${name}`);
  const end = viewerSource.indexOf('\n    function ', start + 24);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${name} boundary must exist`);
  return viewerSource.slice(start, end);
}

function nodeById(manifest, nodeId) {
  return manifest.nodes.find((node) => node.id === nodeId) || null;
}

test('registered iOS and Videos records cover duplicate, locked, regular, and instance names', () => {
  const iosDuplicateA = nodeById(iosManifest, '5:26');
  const iosDuplicateB = nodeById(iosManifest, '5:46');
  const iosLocked = nodeById(iosManifest, '5:137');
  const videosRegular = nodeById(videosManifest, '1307:2013');
  const videosInstance = nodeById(videosManifest, '1307:2022');

  assert.equal(iosManifest.meta?.file_name, 'iOS 16 UI Kit for Figma (Community)');
  assert.equal(videosManifest.meta?.file_name, 'Videos in prototypes playground (Community)');
  assert.equal(iosDuplicateA?.name, '_Header');
  assert.equal(iosDuplicateB?.name, '_Header');
  assert.equal(iosLocked?.locked, true);
  assert.equal(videosRegular?.name, 'instructions');
  assert.equal(videosInstance?.type, 'INSTANCE');
  assert.equal(videosInstance?.name, '002');
});

test('Inspector rename owns Enter, Escape, blur, empty-name rollback, and one terminal mutation', () => {
  const commit = functionSource('commitInspectorLayerNameInput');
  const cancel = functionSource('cancelInspectorLayerNameInput');
  const keydown = functionSource('handleInspectorLayerNameKeydown');
  const focusoutStart = viewerSource.indexOf("el.inspectorBody.addEventListener('focusout'");
  const focusoutEnd = viewerSource.indexOf("el.inspectorBody.addEventListener('change'", focusoutStart);
  const focusout = viewerSource.slice(focusoutStart, focusoutEnd);

  assert.match(commit, /String\(nameInput\.value \|\| ''\)\.trim\(\)\s*\|\| String\(currentName \|\| nameInput\.defaultValue \|\| 'Untitled layer'\)/);
  assert.match(commit, /nameInput\.dataset\.designInput = ''/);
  assert.ok(
    commit.indexOf("nameInput.dataset.designInput = ''")
      < commit.indexOf('updateNodeById(targetNodeId'),
    'the input must release its owner before synchronous mutation rendering',
  );
  assert.match(commit, /commitSelectedNodeMutation/);
  assert.equal((commit.match(/historyLabel: 'rename layer'/g) || []).length, 2);
  assert.equal(
    (commit.match(/renderQuickToolbar\(\)/g) || []).length,
    2,
    'both Inspector rename owners must refresh selected-name accessibility after mutation',
  );
  assert.match(cancel, /nameInput\.value = nameInput\.defaultValue \|\| ''/);
  assert.match(cancel, /renderInspector\(\)/);
  assert.match(cancel, /focusCanvasApplicationTarget\(\)/);
  assert.match(keydown, /event\.key !== 'Enter' && event\.key !== 'Escape'/);
  assert.match(keydown, /event\.preventDefault\(\)/);
  assert.match(keydown, /event\.stopImmediatePropagation\(\)/);
  assert.match(keydown, /commitInspectorLayerNameInput\(nameInput\)/);
  assert.match(keydown, /cancelInspectorLayerNameInput\(nameInput\)/);
  assert.match(focusout, /commitInspectorLayerNameInput\(nameInput\)/);
});

test('Layers and Inspector rename preserve their separate selection and same-frame publication owners', () => {
  const layers = functionSource('applyLayerRename');
  const documentMutation = functionSource('updateNodeById');
  const localMutation = functionSource('updateSelectedLocalObjectFromInspector');
  const accessibility = functionSource('focusCanvasApplicationTarget');

  assert.match(layers, /renameLocalObject\(layerNode\.layerLocalObjectId, finalName\)/);
  assert.match(layers, /renameVirtualLayer\(layerNodeId, nextName, layerTree\)/);
  assert.match(layers, /historyDomain: 'layers-metadata'/);
  assert.match(documentMutation, /pushLocalHistorySnapshot\(options\.historyLabel \|\| 'node'/);
  assert.match(documentMutation, /applyMixedAutoLayoutEntries\(nextEntries\)/);
  assert.match(documentMutation, /refreshAfterNodeMutation\(\{/);
  assert.match(localMutation, /setLocalObjects\(localReflow\.objects, \{/);
  assert.match(localMutation, /historyLabel: options\.historyLabel \|\| 'local inspector'/);
  assert.match(accessibility, /syncCanvasApplicationAccessibilityTarget\(\)/);
});
