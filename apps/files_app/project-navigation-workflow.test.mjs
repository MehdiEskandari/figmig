import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const workflow = require('./project-navigation-workflow.js');

test('All projects sort menu matches the locked Figma contract', () => {
  const config = workflow.allProjectsSortConfig;
  assert.equal(config.ariaLabel, 'Last modified');
  assert.deepEqual(
    config.groups.map((group) => ({
      title: group.title,
      labels: group.options.map((option) => option.label),
    })),
    [
      { title: 'Sort by', labels: ['Alphabetical', 'Last modified'] },
      { title: 'Order', labels: ['Oldest first', 'Newest first'] },
    ],
  );
});

test('Alphabetical switches the order group to Figma A-Z and Z-A labels', () => {
  const config = workflow.allProjectsSortConfigForState({
    sort: 'Alphabetical',
    order: 'A-Z',
  });
  assert.equal(config.ariaLabel, 'Alphabetical');
  assert.deepEqual(
    config.groups[1].options.map((option) => option.label),
    ['A-Z', 'Z-A'],
  );
});

test('Drafts uses Last modified and mode-dependent Figma order labels', () => {
  const defaults = workflow.draftsSortConfig;
  assert.equal(defaults.ariaLabel, 'Last modified');
  assert.deepEqual(
    defaults.groups[0].options.map((option) => option.label),
    ['Alphabetical', 'Date created', 'Last modified'],
  );
  assert.deepEqual(
    defaults.groups[1].options.map((option) => option.label),
    ['Oldest first', 'Newest first'],
  );
  const alphabetical = workflow.draftsSortConfigForState({
    sort: 'Alphabetical',
    order: 'A-Z',
  });
  assert.deepEqual(
    alphabetical.groups[1].options.map((option) => option.label),
    ['A-Z', 'Z-A'],
  );
});

test('project sort state uses route-specific defaults and rejects file-sort values', () => {
  assert.deepEqual(workflow.normalizeProjectSortState({}), {
    sort: 'Last modified',
    order: 'Newest first',
  });
  assert.deepEqual(workflow.normalizeProjectSortState({
    projectSort: 'Last viewed',
    projectOrder: 'Descending',
  }), {
    sort: 'Last modified',
    order: 'Newest first',
  });
  assert.deepEqual(workflow.normalizeProjectSortState({
    projectSort: 'Alphabetical',
    projectOrder: 'A-Z',
  }), {
    sort: 'Alphabetical',
    order: 'A-Z',
  });
  assert.deepEqual(workflow.normalizeProjectSortState({
    projectSort: 'Alphabetical',
    projectOrder: 'Oldest first',
  }), {
    sort: 'Alphabetical',
    order: 'A-Z',
  });
});

test('project ordering is deterministic for name and modified-time modes', () => {
  const projects = [
    { id: 'b', name: 'Beta', updated_at: '2026-07-28T09:00:00Z' },
    { id: 'a', name: 'Alpha', updated_at: '2026-07-27T09:00:00Z' },
    { id: 'c', name: 'Charlie', updated_at: '2026-07-29T09:00:00Z' },
  ];
  assert.deepEqual(
    workflow.sortProjects(projects, { sort: 'Alphabetical', order: 'A-Z' })
      .map((project) => project.id),
    ['a', 'b', 'c'],
  );
  assert.deepEqual(
    workflow.sortProjects(projects, { sort: 'Last modified', order: 'Newest first' })
      .map((project) => project.id),
    ['c', 'b', 'a'],
  );
  assert.deepEqual(projects.map((project) => project.id), ['b', 'a', 'c']);
});

test('Trash projects stay newest-deleted-first with an id tie-breaker', () => {
  const projects = [
    { id: 'a', name: 'Older', deleted_at: '2026-07-27T09:00:00Z' },
    { id: 'b', name: 'Newest B', deleted_at: '2026-07-29T09:00:00Z' },
    { id: 'c', name: 'Newest C', deleted_at: '2026-07-29T09:00:00Z' },
    { id: 'missing', name: 'Missing timestamp', deleted_at: null },
  ];
  assert.deepEqual(
    workflow.sortTrashedProjects(projects).map((project) => project.id),
    ['c', 'b', 'a', 'missing'],
  );
  assert.deepEqual(projects.map((project) => project.id), ['a', 'b', 'c', 'missing']);
  assert.equal(
    workflow.trashedProjectDateLabel(
      '2026-07-28T09:00:00Z',
      Date.parse('2026-07-28T11:00:00Z'),
    ),
    'Trashed 2 hours ago',
  );
  assert.equal(workflow.trashedProjectDateLabel(null, 0), 'Date trashed unavailable');
});

test('browser Project Trash fixture is localhost-only and uses non-API ids', () => {
  assert.equal(workflow.syntheticProjectTrashFixture({
    hostname: 'figmig.example.com',
    search: '?projectTrashFixture=1',
    nowMs: 0,
  }), null);
  const fixture = workflow.syntheticProjectTrashFixture({
    hostname: '127.0.0.1',
    search: '?projectTrashFixture=1&projectTrashFixtureRole=viewer',
    nowMs: Date.parse('2026-07-28T12:00:00Z'),
  });
  assert.equal(fixture.role, 'viewer');
  assert.deepEqual(fixture.projects.map((project) => project.id), [
    'fixture-trash-newer',
    'fixture-trash-older',
  ]);
  assert.equal(fixture.projects[0].deleted_at, '2026-07-28T11:00:00.000Z');
  assert.equal(workflow.isSyntheticTrashedProjectId(fixture.projects[0].id), true);
  assert.equal(workflow.isSyntheticTrashedProjectId('019fa000-0000-7000-8000-000000000000'), false);
});

test('project pin presentation exposes Figma pressed-button semantics', () => {
  const ids = new Set(['project-1']);
  assert.deepEqual(
    workflow.projectStarPresentation({ id: 'project-1' }, ids),
    { isStarred: true, label: 'Remove from sidebar' },
  );
  assert.deepEqual(
    workflow.projectStarPresentation({ id: 'project-2' }, ids),
    { isStarred: false, label: 'Add to sidebar' },
  );
});

test('active Files graph wires the project-only lifecycle without changing file sorting', async () => {
  const root = new URL('.', import.meta.url);
  const [loader, stateOwner, menuOwner, selectionOwner, gridOwner, eventOwner, projectCard] = await Promise.all([
    readFile(new URL('src/platform/host-manifest.mjs', root), 'utf8'),
    readFile(new URL('modules/ui/avatar.js', root), 'utf8'),
    readFile(new URL('modules/modals/plan.js', root), 'utf8'),
    readFile(new URL('modules/projects/picker.js', root), 'utf8'),
    readFile(new URL('modules/docs/core-state.js', root), 'utf8'),
    readFile(new URL('modules/bootstrap/files-grid-events.js', root), 'utf8'),
    readFile(new URL('src/components/organisms/ProjectFolderCard.tsx', root), 'utf8'),
  ]);

  assert.ok(loader.indexOf('./project-navigation-workflow.js') < loader.indexOf('./modules/ui/avatar.js'));
  assert.match(stateOwner, /initializeCollectionFilters\(loadUiPrefs\(\), COMMUNITY_ENABLED\)/);
  assert.match(menuOwner, /collectionFilterMenu\(kind\)/);
  assert.match(selectionOwner, /selectCollectionFilter\(kind, value\)/);
  assert.match(selectionOwner, /sortCollectionFiles\(cards, activePageRoute\)/);
  assert.doesNotMatch(selectionOwner, /(?:projectSortState|draftsSortState)\.(?:sort|order)\s*=/);
  assert.match(gridOwner, /FigmaFilesProjectNavigation\.sortProjects\(/);
  assert.match(gridOwner, /projectSortState/);
  assert.match(projectCard, /data-project-tile-star/);
  assert.match(eventOwner, /toggleProjectStar\(id\)/);
});

test('Project Trash UI uses only the tested trash endpoints and leaves active delete unchanged', async () => {
  const root = new URL('.', import.meta.url);
  const [markup, apiOwner, renderOwner, actionOwner, eventOwner, trashRow] = await Promise.all([
    readFile(new URL('src/components/organisms/CollectionTabs.tsx', root), 'utf8'),
    readFile(new URL('src/features/project-collection/api.ts', root), 'utf8'),
    readFile(new URL('modules/docs/core-state.js', root), 'utf8'),
    readFile(new URL('modules/admin/workspace.js', root), 'utf8'),
    readFile(new URL('modules/bootstrap/files-grid-events.js', root), 'utf8'),
    readFile(new URL('src/components/organisms/TrashedProjectRow.tsx', root), 'utf8'),
  ]);

  assert.match(markup, /aria-label="Trash views"/);
  assert.match(markup, /\['files', 'Files'\]/);
  assert.match(markup, /\['projects', 'Projects'\]/);
  assert.match(markup, /data-trash-tab=\{id\}/);

  assert.match(apiOwner, /export async function fetchProjectCollection/);
  assert.match(apiOwner, /if \(trash\) params\.set\('trash', 'true'\)/);
  const commandsApi = await readFile(new URL('src/features/project-commands/api.ts', root), 'utf8');
  const commandsHost = await readFile(new URL('modules/contexts/menus.js', root), 'utf8');
  assert.doesNotMatch(apiOwner, /async function (?:deleteProject|restoreTrashedProject|purgeTrashedProject)/);
  assert.match(commandsApi, /export async function trashProject/);
  assert.match(commandsApi, /export async function restoreProject/);
  assert.match(commandsApi, /export async function purgeProject/);
  assert.match(commandsHost, /isSyntheticTrashedProjectId\(id\)/);
  assert.match(renderOwner, /sortTrashedProjects\(trashedProjects\)/);
  assert.match(renderOwner, /project\.deleted_at/);
  assert.match(trashRow, /Only workspace admins can restore or permanently delete projects/);
  assert.match(actionOwner, /showAppConfirmModal\(/);
  assert.match(commandsHost, /Delete project permanently\?/);
  assert.match(actionOwner, /runProjectCommand\('restore'/);
  assert.match(actionOwner, /runProjectCommand\('purge'/);
  assert.match(trashRow, /data-project-trash-restore/);
  assert.match(eventOwner, /restoreProjectFromTrash\(id\)/);
  assert.match(trashRow, /data-project-trash-purge/);
  assert.match(eventOwner, /purgeProjectFromTrash\(id, anchor\)/);
});
