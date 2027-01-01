import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const boardHtml = await readFile(new URL('./index.html', import.meta.url), 'utf8');

test('board auth is tab-scoped and never restores legacy persistent credentials', () => {
  assert.match(boardHtml, /window\.localStorage\.removeItem\('figma\.auth'\)/);
  assert.match(boardHtml, /window\.localStorage\.removeItem\('figma\.accounts'\)/);
  assert.match(boardHtml, /window\.sessionStorage\.getItem\('figma\.auth'\)/);
  assert.match(boardHtml, /window\.sessionStorage\.getItem\('figma\.accounts'\)/);
  assert.match(boardHtml, /window\.sessionStorage\.setItem\('figma\.auth'/);
  assert.doesNotMatch(boardHtml, /window\.localStorage\.(?:getItem|setItem)\('figma\.(?:auth|accounts)'/);
  assert.doesNotMatch(boardHtml, /refresh_token\s*:/);
});
