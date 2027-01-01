import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { transform } from 'esbuild';

const policy = await readFile(new URL('src/features/sidebar/search-policy.ts', import.meta.url), 'utf8');
const { code: compiled } = await transform(policy, { loader: 'ts', format: 'esm', target: 'es2022' });
const workflow = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);

test('Cmd+/ and Ctrl+/ are the only global Files search focus shortcuts', () => {
  assert.equal(workflow.isFocusShortcut({ key: '/', metaKey: true }), true);
  assert.equal(workflow.isFocusShortcut({ key: '/', ctrlKey: true }), true);
  assert.equal(workflow.isFocusShortcut({ key: '/', metaKey: true, altKey: true }), false);
  assert.equal(workflow.isFocusShortcut({ key: 'k', metaKey: true }), false);
  assert.equal(workflow.isFocusShortcut({ key: '/', metaKey: true, shiftKey: true }), true);
});

test('search focus is a no-op when the search field already owns focus', () => {
  const input = {};
  assert.equal(workflow.shouldMoveFocus({}, input), true);
  assert.equal(workflow.shouldMoveFocus(input, input), false);
  assert.equal(workflow.shouldMoveFocus({}, null), false);
});

test('blank, Type, By, and In values expose the locked Figma filter suggestions', () => {
  assert.deepEqual(
    workflow.suggestionsForValue('').map(({ prefix, label }) => [prefix, label]),
    [
      ['Type:', 'Filter by resource type'],
      ['By:', 'Filter by file creator'],
      ['In:', 'Filter by folder, team, or organization'],
    ],
  );
  assert.deepEqual(
    workflow.suggestionsForValue('Type:').map((item) => item.label),
    ['Design', 'FigJam', 'Make', 'Slides', 'Buzz', 'Site'],
  );
  assert.deepEqual(
    workflow.suggestionsForValue('Type: des').map((item) => item.label),
    ['Design'],
  );
  assert.deepEqual(
    workflow.suggestionsForValue('By:').map((item) => item.label),
    ['Filter by file creator'],
  );
  assert.deepEqual(workflow.suggestionsForValue('anything else'), []);
});

test('search suggestions support wraparound arrow navigation plus Home and End', () => {
  assert.equal(workflow.nextSuggestionIndex('ArrowDown', -1, 3), 0);
  assert.equal(workflow.nextSuggestionIndex('ArrowUp', -1, 3), 2);
  assert.equal(workflow.nextSuggestionIndex('ArrowDown', 2, 3), 0);
  assert.equal(workflow.nextSuggestionIndex('ArrowUp', 0, 3), 2);
  assert.equal(workflow.nextSuggestionIndex('Home', 2, 3), 0);
  assert.equal(workflow.nextSuggestionIndex('End', 0, 3), 2);
});

test('active Files graph exposes and handles the official search shortcut', async () => {
  const root = new URL('.', import.meta.url);
  const [entry, markup, carrierHost] = await Promise.all([
    readFile(new URL('src/main.tsx', root), 'utf8'),
    readFile(new URL('src/components/molecules/SidebarSearch.tsx', root), 'utf8'),
    readFile(new URL('modules/modals/plan.js', root), 'utf8'),
  ]);
  // Key dispatch and teardown behavior are exercised in menu-carrier.test.mjs.
  // This contract verifies the shipped component advertises that same shortcut
  // and the platform connects the typed owner with the real modal guard.
  assert.match(entry, /legacy\/menu-carrier-adapter/);
  assert.match(markup, /aria-keyshortcuts="Meta\+\/ Control\+\/"/);
  assert.match(markup, /role="combobox"/);
  assert.match(carrierHost, /connectMenuCarriers/);
  assert.match(carrierHost, /modalOpen: \(\) => isUpgradeModalOpen\(\) \|\| isProfileModalOpen\(\)/);
  const lifecycleOwner = markup;
  assert.match(lifecycleOwner, /className="files-search-filter-chip"/);
  assert.match(lifecycleOwner, /aria-label="Dismiss"/);
  assert.match(lifecycleOwner, /selectSearchType\(''\)/);
  assert.match(lifecycleOwner, /collectionFiltersStore/);
  assert.doesNotMatch(lifecycleOwner, /setTimeout/);
});
