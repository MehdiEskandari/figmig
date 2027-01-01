import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const menuSource = await readFile(new URL('./menu-data.js', import.meta.url), 'utf8');
const indexSource = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const loaderSource = await readFile(new URL('../viewer-loader.js', import.meta.url), 'utf8');

test('File menu routes local copy and version history through active owners', () => {
  assert.match(menuSource, /Save local copy…', action: 'file\.save-local-copy'/);
  assert.match(menuSource, /Save to version history…'.*action: 'file\.save-version-history'/);
  assert.match(menuSource, /Show version history', action: 'file\.show-version-history'/);
  assert.match(viewerSource, /case 'file\.save-local-copy':\s*void savePortableLocalCopy\(\)/);
  assert.match(viewerSource, /case 'file\.save-version-history':\s*openVersionHistory\(\);\s*openVersionHistoryDialog\('add'\)/);
  assert.match(viewerSource, /case 'file\.show-version-history':\s*openVersionHistory\(\)/);
});

test('portable snapshot materializes the complete edited manifest and viewer-owned state', () => {
  assert.match(viewerSource, /function buildPortableManifestSnapshot\(\)/);
  assert.match(viewerSource, /pages: \(data\.pages \|\| \[\]\)\.map\(\(page\) => clonePageRecord\(page\)\)/);
  assert.match(viewerSource, /nodes: nodes\.map\(\(node\) => cloneNodeRecord\(node\)\)/);
  assert.match(viewerSource, /figmigEditorState: portableEditorStateForStorage\(\)/);
  assert.match(viewerSource, /comments: cloneHistoryValue\(state\.comments \|\| \[\]\)/);
  assert.match(viewerSource, /localObjects: cloneHistoryValue\(state\.localObjects \|\| \[\]\)/);
  assert.match(viewerSource, /variableDefinitionPersistenceState/);
  assert.match(viewerSource, /motionKeyframes: cloneHistoryValue\(state\.motionKeyframes \|\| \{\}\)/);
});

test('converter-backed save downloads .figmig and imported editor state hydrates before local storage', () => {
  assert.match(viewerSource, /function converterLocalCopyEndpoint\(\)/);
  assert.match(viewerSource, /\/api\/jobs\/\$\{match\[1\]\}\/save-local-copy/);
  assert.match(viewerSource, /method: 'POST'/);
  assert.match(viewerSource, /capturePortableDocumentAssets\(buildPortableManifestSnapshot\(\)\)/);
  assert.match(viewerSource, /documentAssetResolver\.whenIdle\(\)/);
  assert.match(viewerSource, /rewritePortableDocumentAssetStrings\(manifest, captures\)/);
  assert.match(viewerSource, /form\.append\(`portableAsset\$\{index\}`/);
  assert.match(viewerSource, /triggerBlobDownload\(blob, filename\)/);
  assert.match(viewerSource, /const manifestEditorState = data\.figmigEditorState/);
  assert.match(viewerSource, /tier: 'manifest'/);
});

test('viewer upload surfaces accept both decoded Figma and portable Figmig documents', () => {
  assert.match(indexSource, /accept="\.fig,\.figmig"/);
  assert.match(indexSource, /Open a \.fig or \.figmig file/);
  assert.match(loaderSource, /Choose a \.fig or \.figmig file first\./);
});
