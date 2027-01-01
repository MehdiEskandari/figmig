import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.resolve(here, '..', 'viewer-app.js'), 'utf8');
const viewerCss = fs.readFileSync(path.resolve(here, '..', 'viewer.css'), 'utf8');

test('decoded divider pages keep page wiring while matching the live rule row', () => {
  const row = fs.readFileSync(path.resolve(here, '..', 'src/components/molecules/SidebarPageRow.tsx'), 'utf8');
  assert.match(viewerSource, /divider: isFigmaPageDivider\(page\)/);
  assert.match(row, /page\.divider \? ' page-button--divider'/);
  assert.match(row, /data-page-id=\{page\.id\} aria-current=\{active \? 'page'/);
  assert.match(row, /aria-label=\{page\.divider \? 'Page divider'/);
  assert.match(row, /<span className="page-divider-line" aria-hidden="true" \/>/);
  assert.match(viewerCss, /\.page-button--divider \{\s*justify-content: center;/);
  assert.match(
    viewerCss,
    /\.page-divider-line \{[\s\S]*width: calc\(100% - 16px\);[\s\S]*height: 1px;[\s\S]*background: var\(--ui-surface-hover, #444444\);/,
  );
});
