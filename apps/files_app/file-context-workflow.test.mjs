import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const workflow = require('./file-context-workflow.js');

test('active file menu uses the locked Figma action names', () => {
  const items = workflow.menuItemsForCard({ id: 'ios', starred: false, isTrashed: false });
  const labels = items.filter((item) => !item.separator).map((item) => item.label);
  assert.ok(labels.includes('Rename'));
  assert.ok(labels.includes('Duplicate'));
  assert.ok(labels.includes('Move file…'));
  assert.equal(labels.at(-1), 'Move to trash');
  assert.equal(labels.includes('Delete'), false);
  assert.equal(labels.includes('Create public link'), false);
});

test('public link actions are fail-closed until the server feature flag is true', () => {
  const disabled = workflow.menuItemsForCard(
    { id: 'ios', starred: false, isTrashed: false },
    { publicShareEnabled: false },
  );
  assert.equal(disabled.some((item) => item.id === 'public-link'), false);
  assert.equal(disabled.some((item) => item.id === 'revoke-public-links'), false);

  const enabled = workflow.menuItemsForCard(
    { id: 'ios', starred: false, isTrashed: false, yourRole: 'editor' },
    { publicShareEnabled: true, hasFreshPublicToken: true },
  );
  assert.equal(enabled.find((item) => item.id === 'public-link')?.label, 'Copy public link');
  assert.equal(enabled.some((item) => item.id === 'revoke-public-links'), true);
});

test('trash menu preserves action order without claiming a destination the API does not implement', () => {
  const items = workflow.menuItemsForCard({ id: 'trashed', isTrashed: true });
  assert.deepEqual(
    items.map((item) => [item.id, item.label]),
    [
      ['duplicate', 'Duplicate'],
      ['restore', 'Restore'],
      ['delete-forever', 'Permanently delete'],
    ],
  );
});

test('menu keyboard focus enters, wraps, and supports Home and End', () => {
  assert.equal(workflow.nextMenuItemIndex('ArrowDown', -1, 4), 0);
  assert.equal(workflow.nextMenuItemIndex('ArrowUp', -1, 4), 3);
  assert.equal(workflow.nextMenuItemIndex('ArrowDown', 3, 4), 0);
  assert.equal(workflow.nextMenuItemIndex('ArrowUp', 0, 4), 3);
  assert.equal(workflow.nextMenuItemIndex('Home', 2, 4), 0);
  assert.equal(workflow.nextMenuItemIndex('End', 1, 4), 3);
  assert.equal(workflow.nextMenuItemIndex('Tab', 2, 4), 2);
});

test('rename candidates are deterministic before persistence', () => {
  assert.equal(workflow.normalizeRenameCandidate('Old', '  New  '), 'New');
  assert.equal(workflow.normalizeRenameCandidate('Old', ' Old '), null);
  assert.equal(workflow.normalizeRenameCandidate('Old', '   '), null);
});

test('trash confirmations match the locked live copy and safe initial focus', () => {
  assert.deepEqual(workflow.moveToTrashDialog('Fixture'), {
    title: 'Move file to trash',
    message: "You're about to move the file Fixture to trash.\nYou can always restore it later from the Trash section.",
    confirmLabel: 'Move file to trash',
    tone: 'danger',
    initialFocus: 'confirm',
  });
  assert.deepEqual(workflow.permanentDeleteDialog('Fixture'), {
    title: 'Permanently delete file',
    message: "You're about to permanently delete the file Fixture. You won't be able to restore it.",
    confirmLabel: 'Permanently delete',
    tone: 'danger',
    initialFocus: 'cancel',
  });
});

test('first-workspace validation stays in the modal and free-plan copy is usage-driven', () => {
  assert.equal(workflow.workspaceNameValidationMessage(''), 'Name is required');
  assert.equal(workflow.workspaceNameValidationMessage('   '), 'Name is required');
  assert.equal(workflow.workspaceNameValidationMessage('  Product  '), '');

  assert.deepEqual(
    workflow.freePlanUpgradeNudge({ hasWorkspace: false, paid: false, documentCount: 0 }),
    { hidden: true, message: '' },
  );
  assert.deepEqual(
    workflow.freePlanUpgradeNudge({ hasWorkspace: true, paid: false, documentCount: 0 }),
    { hidden: true, message: '' },
  );
  assert.deepEqual(
    workflow.freePlanUpgradeNudge({ hasWorkspace: true, paid: false, documentCount: 2 }),
    { hidden: false, message: "You're using 2 files on your Free team. Upgrade when you need more room." },
  );
  assert.deepEqual(
    workflow.freePlanUpgradeNudge({ hasWorkspace: true, paid: true, documentCount: 5 }),
    { hidden: true, message: '' },
  );
});

test('active Files graph owns inline rename, staged move, and confirmed trash', async () => {
  const root = new URL('.', import.meta.url);
  const [loader, menuOwner, pickerOwner, actionOwner, eventOwner, cardsOwner, modalOwner] = await Promise.all([
    readFile(new URL('src/platform/host-manifest.mjs', root), 'utf8'),
    readFile(new URL('modules/contexts/menus.js', root), 'utf8'),
    readFile(new URL('modules/projects/picker.js', root), 'utf8'),
    readFile(new URL('modules/admin/workspace.js', root), 'utf8'),
    readFile(new URL('modules/bootstrap/files-grid-events.js', root), 'utf8'),
    readFile(new URL('modules/bootstrap/files-cards.js', root), 'utf8'),
    readFile(new URL('modules/modals/plan.js', root), 'utf8'),
  ]);

  assert.ok(loader.indexOf('./file-context-workflow.js') < loader.indexOf('./modules/modals/plan.js'));
  const title = await readFile(new URL('src/components/molecules/FileCardTitle.tsx', root), 'utf8');
  assert.match(title, /data-card-rename-input/);
  assert.match(title, /useLayoutEffect/);
  assert.match(menuOwner, /FigmigFilesReact\.beginFileRename\(cardId\)/);
  assert.doesNotMatch(menuOwner, /renameDocument\(/);
  assert.match(cardsOwner, /FigmigFilesReact\.renderCollection\(grid,/);
  assert.match(cardsOwner, /renameId: window\.FigmigFilesReact\.getFileRenameId\(\)/);
  assert.match(pickerOwner, /showProjectAction\('move'/);
  assert.doesNotMatch(pickerOwner, /createElement|innerHTML/);
  const moveDialog = await readFile(new URL('src/components/templates/ProjectActionsDialog.tsx', root), 'utf8');
  assert.match(moveDialog, /data-project-picker-move/);
  assert.match(moveDialog, /s\.selected === undefined/);
  assert.match(actionOwner, /void deleteCard\(cardId/);
  assert.match(eventOwner, /FigmigFilesReact\.connectContextMenu/);
  assert.match(modalOwner, /FigmigFilesReact\.showDialog/);
  assert.match(modalOwner, /createWorkspace: \(\) => handleCreateWorkspace\(\)/);
  assert.match(modalOwner, /FigmigFilesReact\.createDesignFile\(/);
  const dialog = await readFile(new URL('src/components/organisms/AppDialog.tsx', root), 'utf8');
  assert.match(dialog, /data-app-prompt-error/);
  assert.match(actionOwner, /showWorkspaceLifecycle\('create'/);
  assert.doesNotMatch(actionOwner, /authFetch\('\/v1\/workspaces'/);
});
