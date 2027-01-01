import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createElement, renderToStaticMarkup, InspectorFrameHistorySlot } from '../inspector-frame-test-support.mjs';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const htmlSource = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const cssSource = await readFile(new URL('../viewer.css', import.meta.url), 'utf8');
const panelSource = await readFile(new URL('../src/components/organisms/VersionHistoryPanel.tsx', import.meta.url), 'utf8');
const dialogSource = await readFile(new URL('../src/components/organisms/VersionHistoryDialog.tsx', import.meta.url), 'utf8');
const actionSource = await readFile(new URL('../src/features/version-history/data.ts', import.meta.url), 'utf8');
const projectMenuSource = await readFile(new URL('../src/features/project-menu/data.ts', import.meta.url), 'utf8');
const adapterSource = await readFile(new URL('./version-history-react-adapter.js', import.meta.url), 'utf8');

test('version history has one React inspector owner and a separate React dialog root', () => {
  assert.match(projectMenuSource, /action: 'show-version-history'/);
  const historySlot = renderToStaticMarkup(createElement(InspectorFrameHistorySlot));
  assert.equal((historySlot.match(/id="editor-version-history-root"/g) || []).length, 1);
  assert.doesNotMatch(htmlSource, /id="editor-version-history-root"/);
  assert.match(htmlSource, /id="editor-version-history-dialog-root"/);
  assert.match(panelSource, /id="version-history-view"/);
  assert.match(panelSource, /id="version-history-list"/);
  assert.match(dialogSource, /id="version-history-modal-root"/);
  assert.doesNotMatch(htmlSource, /id="version-history-(?:view|list|modal-root)"/);
  assert.doesNotMatch(panelSource, /loading|spinner/i);
});

test('version history publishes populated metadata as part of opening the inspector session', () => {
  const openFunction = viewerSource.match(
    /function openVersionHistory\(options = \{\}\) \{[\s\S]*?\n    function closeVersionHistory/,
  )?.[0] || '';
  const renderIndex = openFunction.indexOf('renderVersionHistoryView();');
  assert.ok(renderIndex >= 0, 'openVersionHistory should publish the populated list');
  assert.match(panelSource, /hidden=\{!snapshot\.open\}/);
  assert.doesNotMatch(viewerSource, /el\.versionHistory(?:List|View|FilterMenu|RowMenu|ModalRoot|ModalSave)\.(?:innerHTML|hidden|disabled)\s*=/);
  assert.match(cssSource, /\.inspector-tabs-row\[hidden\],[\s\S]*?display: none !important;/);
  assert.match(cssSource, /\.inspector-scroll\[hidden\],[\s\S]*?display: none !important;/);
});

test('version history wires its recursively observed nested states', () => {
  for (const action of ['name', 'restore', 'duplicate', 'delete', 'copy-link']) {
    assert.match(actionSource, new RegExp(`id: '${action}'`));
  }
  assert.match(panelSource, /event\.metaKey && event\.altKey[\s\S]*?=== 's'/);
  assert.match(panelSource, /state\.showAutosaves/);
  assert.match(panelSource, /state\.autosavesExpanded/);
  assert.match(viewerSource, /restoreLocalHistorySnapshot\(cloneHistoryValue\(entry\.snapshot\), \{[\s\S]*?persist: true,[\s\S]*?render: false/);
  assert.match(viewerSource, /addBranchVersionCheckpoint\([\s\S]*?Branch created · \$\{name\}/);
  assert.match(viewerSource, /addBranchVersionCheckpoint\([\s\S]*?Branch merged · \$\{record\.name\}/);
});

test('historical selection previews a snapshot without persisting or painting intermediate state', () => {
  const previewFunction = viewerSource.match(
    /function previewVersionHistoryEntry\(entryId = 'current', options = \{\}\) \{[\s\S]*?\n    \}/,
  )?.[0] || '';
  const applyFunction = viewerSource.match(
    /function applyVersionHistorySnapshot\(snapshot\) \{[\s\S]*?\n    \}/,
  )?.[0] || '';
  assert.match(applyFunction, /persist: false/);
  assert.match(applyFunction, /render: false/);
  assert.match(previewFunction, /applyVersionHistorySnapshot\(versionHistory\.baselineSnapshot\)/);
  assert.match(previewFunction, /entry\.snapshot \? applyVersionHistorySnapshot\(entry\.snapshot\)/);
  assert.match(previewFunction, /renderVersionHistoryRestoredState\(\)/);
  assert.match(adapterSource, /preview: entryId => previewVersionHistoryEntry\(entryId\)/);
});

test('version history mirrors Figma version links and staged close lifecycle', () => {
  assert.match(viewerSource, /url\.searchParams\.set\('version-id', entryId\)/);
  assert.match(viewerSource, /url\.searchParams\.set\('version-id', entry\.id\)/);
  assert.doesNotMatch(viewerSource, /url\.searchParams\.set\('version', entry\.id\)/);
  assert.match(viewerSource, /if \(versionHistory\.previewEntryId && options\.forceClose !== true\) \{[\s\S]*?previewVersionHistoryEntry\('current'\);[\s\S]*?return;/);
  assert.match(projectMenuSource, /snapshot\.historyOpen \? 'Hide version history' : 'Show version history'/);
  assert.match(viewerSource, /searchParams\.get\('version-id'\)/);
});

test('large named snapshots fall back to durable IndexedDB storage', () => {
  assert.match(viewerSource, /window\.indexedDB\.open\('figma-viewer-version-history', 1\)/);
  assert.match(viewerSource, /createObjectStore\('files'\)/);
  assert.match(viewerSource, /writeIndexedVersionHistoryRecords\(storageKey, records\)/);
  assert.match(viewerSource, /readIndexedVersionHistoryRecords\(storageKey\)/);
  assert.match(viewerSource, /versionHistory\.pendingEntryId = requestedEntryId/);
  assert.match(viewerSource, /previewVersionHistoryEntry\(pendingEntryId\)/);
});
