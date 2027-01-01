import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const appSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const htmlSource = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const projectMenuData = await readFile(new URL('../src/features/project-menu/data.ts', import.meta.url), 'utf8');
const branchingData = await readFile(new URL('../src/features/branching/data.ts', import.meta.url), 'utf8');
const branchingModal = await readFile(new URL('../src/components/organisms/BranchingModal.tsx', import.meta.url), 'utf8');
const cssSource = await readFile(new URL('../viewer.css', import.meta.url), 'utf8');

test('file menu and modal expose the complete local branch workflow', () => {
  assert.match(projectMenuData, /action: 'create-branch'/);
  assert.match(projectMenuData, /action: 'see-all-branches'/);
  assert.match(projectMenuData, /action: 'return-to-main'/);
  assert.match(projectMenuData, /action: 'review-merge-branch'/);
  assert.match(htmlSource, /id="editor-branching-root"/);
  assert.match(branchingModal, /id="branching-modal-root"/);
  assert.match(branchingModal, /DialogSurface/);
  assert.match(branchingModal, /BranchNameForm/);
  assert.match(branchingModal, /BranchReview/);
  assert.match(appSource, /createBranchingReactAdapter/);
  assert.doesNotMatch(appSource, /branchingModalRoot.*(?:innerHTML|addEventListener)/);
});

test('branch records are durable replicas with isolated snapshots', () => {
  assert.match(appSource, /:branches:v1/);
  assert.match(appSource, /baseSnapshot:\s*cloneHistoryValue\(snapshot\)/);
  assert.match(appSource, /snapshot:\s*cloneHistoryValue\(snapshot\)/);
  assert.match(appSource, /if \(branching\.activeId && !branching\.applying\) \{\s*queueActiveBranchPersist\(\);[\s\S]*?return;/);
  assert.match(appSource, /branching\.mainSnapshot = createLocalHistorySnapshot\('Main file'\)/);
});

test('ordinary persistence does not clone the whole document for branch state', () => {
  const persistStart = appSource.indexOf('function persistLocalScene()');
  const persistEnd = appSource.indexOf('\n    function portableEditorStateForStorage()', persistStart);
  const persistOwner = appSource.slice(persistStart, persistEnd);
  assert.ok(persistStart >= 0 && persistEnd > persistStart);
  assert.doesNotMatch(
    persistOwner,
    /branching\.mainSnapshot\s*=\s*createLocalHistorySnapshot\('Main file'\)/,
  );

  const mergeStart = appSource.indexOf('async function mergeLocalBranch');
  const mergeEnd = appSource.indexOf('\n    async function updateServerBranchFromMain', mergeStart);
  const mergeOwner = appSource.slice(mergeStart, mergeEnd);
  assert.match(
    mergeOwner,
    /if \(!branching\.activeId\) \{\s*branching\.mainSnapshot = createLocalHistorySnapshot\('Main file'\)/,
  );

  const reviewStart = appSource.indexOf('async function prepareBranchReview');
  const reviewEnd = appSource.indexOf('\n    function getBranchingSnapshot', reviewStart);
  assert.ok(reviewStart >= 0 && reviewEnd > reviewStart);
  const reviewOwner = appSource.slice(reviewStart, reviewEnd);
  assert.match(
    reviewOwner,
    /if \(!record\.serverOwned && !branching\.activeId\) \{\s*branching\.mainSnapshot = createLocalHistorySnapshot\('Main file'\)/,
  );
});

test('branch identity survives direct links without a main-canvas flash', () => {
  assert.match(appSource, /searchParams\.get\('branch-id'\)/);
  assert.match(appSource, /searchParams\.set\('branch-id', branchId\)/);
  assert.match(appSource, /document\.body\.classList\.add\('branch-link-hydrating'\)/);
  assert.match(cssSource, /body\.branch-link-hydrating #viewport\s*\{\s*visibility:\s*hidden/);
  assert.match(appSource, /openLocalBranch\(branching\.requestedId, \{ fromUrl: true, silent: true \}, context\)/);
});

test('switching scopes restores snapshots off-screen then renders once', () => {
  assert.match(appSource, /restoreLocalHistorySnapshot\(cloneHistoryValue\(record\.snapshot\), \{\s*persist: false,\s*render: false/);
  assert.match(appSource, /restoreLocalHistorySnapshot\(cloneHistoryValue\(mainSnapshot\), \{\s*persist: false,\s*render: false/);
  assert.match(appSource, /function renderAfterBranchSwitch\(\)[\s\S]*?preserveCurrentCanvasOnPendingRaster: true/);
  assert.match(appSource, /suppressSceneRender: true/);
});

test('branch lifecycle includes manage, rename, archive, restore, and share', () => {
  assert.match(appSource, /async function renameLocalBranch/);
  assert.match(appSource, /async function archiveLocalBranch/);
  assert.match(appSource, /async function restoreArchivedBranch/);
  assert.match(appSource, /function copyLocalBranchLink/);
  assert.match(branchingData, /\['active', 'archived', 'yours'\]/);
});

test('merge uses the branch base for conflict-safe three-way resolution', () => {
  assert.match(appSource, /function mergeBranchingCollection/);
  assert.match(appSource, /else if \(!mainChanged \|\| branchingValuesEqual\(mainValue, branchValue\)\)/);
  assert.match(appSource, /conflicts\.push\(\{ collectionName, key \}\)/);
  assert.match(appSource, /async function mergeLocalBranch/);
  assert.match(appSource, /Branch merged · \$\{record\.name\}/);
});

test('version history is scoped per branch and records branch checkpoints', () => {
  assert.match(appSource, /const branchScope = branching\.activeId \? `:branch:\$\{branching\.activeId\}` : ''/);
  assert.match(appSource, /Branch created · \$\{name\}/);
  assert.match(appSource, /Branch merged · \$\{record\.name\}/);
  assert.match(appSource, /function resetVersionHistoryScope/);
  assert.match(appSource, /async function ensureVersionHistoryRecordsHydrated/);
  assert.match(appSource, /const mergedById = new Map\(indexedRecords\.map/);
});
