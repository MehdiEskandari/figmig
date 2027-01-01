import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.resolve(here, '..', 'viewer-app.js'), 'utf8');
const indexSource = fs.readFileSync(path.resolve(here, '..', 'index.html'), 'utf8');
const viewerCss = fs.readFileSync(path.resolve(here, '..', 'viewer.css'), 'utf8');

test('Pages header exposes the live expanded and collapsed state contract', () => {
  const component = fs.readFileSync(path.resolve(here, '..', 'src/components/organisms/SidebarPages.tsx'), 'utf8');
  const store = fs.readFileSync(path.resolve(here, '..', 'src/features/sidebar/store.ts'), 'utf8');
  assert.match(indexSource, /id="editor-sidebar-pages-root"/);
  assert.match(component, /id="pages-section-toggle" type="button" aria-expanded=\{expanded\} aria-controls="page-tabs"/);
  assert.match(store, /pagesExpanded: true/);
  assert.match(component, /expanded \? 'Pages' : state\.snapshot\.pages\.find/);
  assert.match(component, /name=\{expanded \? 'down' : 'right'\}/);
  assert.match(component, /display: visible && expanded \? '' : 'none'/);
  assert.match(component, /patchUi\(\{ pagesExpanded: !store\.getState\(\)\.ui\.pagesExpanded \}\)/);
  assert.doesNotMatch(viewerSource, /let pagesSectionExpanded|el\.pageTabs\.innerHTML/);
  assert.match(
    viewerCss,
    /\.section-head-copy \{[\s\S]*position: absolute;[\s\S]*width: 180px;[\s\S]*height: 40px;[\s\S]*padding: 0;/,
  );
  assert.match(
    viewerCss,
    /\.section-head-toggle \.section-head-chevron \{\s*position: static;/,
  );
});
