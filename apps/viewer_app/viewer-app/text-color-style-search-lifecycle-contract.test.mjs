import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { readStyleCatalog, typographyPicker } from './style-catalog-test-support.mjs';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const layoutGuideSource = readFileSync(
  new URL('../src/features/inspector-guides/host.tsx', import.meta.url),
  'utf8',
);

function sourceBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `${startMarker} must exist`);
  assert.notEqual(end, -1, `${endMarker} must follow ${startMarker}`);
  return source.slice(start, end);
}

test('Text style search retains its separate two-step Escape and input timing contract', () => {
  const flyoutKeydown = sourceBetween(
    viewerSource,
    "el.designFlyoutRoot?.addEventListener('keydown', (event) => {",
    "el.designFlyoutRoot?.addEventListener('input', (event) => {",
  );
  const textKeydown = sourceBetween(
    flyoutKeydown,
    "const textStyleSearchInput = event.target.closest('[data-design-text-style-search]');",
    "const effectStyleSearchInput = event.target.closest('[data-design-effect-style-search]');",
  );
  assert.match(textKeydown, /event\.key === 'Escape'/);
  assert.match(
    textKeydown,
    /String\(textStyleSearchInput\.value \|\| ''\)[\s\S]*state\.designTextStyleSearch = ''[\s\S]*renderDesignFlyouts\(\)[\s\S]*data-design-text-style-search/,
  );
  assert.match(textKeydown, /closeActiveTypographyMenuAndRestoreFocus\(\)/);
  assert.doesNotMatch(textKeydown, /state\.designTextStyleSearch = nextValue/);

  const flyoutInput = sourceBetween(
    viewerSource,
    "el.designFlyoutRoot?.addEventListener('input', (event) => {",
    "el.designFlyoutRoot?.addEventListener('keydown', (event) => {",
  );
  const textInput = sourceBetween(
    flyoutInput,
    "const textStyleSearchInput = event.target.closest('[data-design-text-style-search]');",
    "const effectStyleSearchInput = event.target.closest('[data-design-effect-style-search]');",
  );
  assert.match(
    textInput,
    /const nextValue = textStyleSearchInput\.value[\s\S]*state\.designTextStyleSearch = nextValue[\s\S]*renderDesignFlyouts\(\)/,
  );
  assert.match(textInput, /nextInput\.focus\(\)[\s\S]*setSelectionRange\(selectionStart, selectionEnd\)/);
});

test('Text slash paths filter by full breadcrumb, leaf, group, and metric with keyboard-safe rows', () => {
  const styles = [
    { id: 'primary', styleType: 'TEXT', name: 'Forms/Labels/Medium', fontSize: 14, lineHeight: 20 },
    { id: 'other', styleType: 'TEXT', name: 'Text/Body', fontSize: 16, lineHeight: 24 },
  ];
  const catalog = readStyleCatalog(viewerSource, styles);
  const consumer = { type: 'TEXT', textStyleRef: { nodeId: 'primary' } };
  for (const query of ['Forms/Labels/Medium', ' medium ', 'FORMS/labels', '14/20']) {
    const picker = typographyPicker(catalog, query);
    const markup = picker.designTypographyStylePickerPopoverMarkup(consumer, { left: 240, top: 80 });
    assert.match(markup, /data-design-text-style-group="Forms\/Labels"/);
    assert.match(markup, /<button class="design-text-style-row-main" type="button" role="rowheader"[^>]*data-design-action="apply-document-style" data-design-value="primary"/);
    assert.match(markup, /<input type="search" role="searchbox" aria-label="Search"[^>]*data-design-text-style-search/);
    assert.doesNotMatch(markup, /data-design-text-style-id="other"/);
  }
  assert.deepEqual(typographyPicker(catalog).readTypographyStyles(consumer, { query: 'missing' }).rows, []);
});

test('Color search commits on input and groups matching Digital Health slash paths', () => {
  const flyoutInput = sourceBetween(
    viewerSource,
    "el.designFlyoutRoot?.addEventListener('input', (event) => {",
    "el.designFlyoutRoot?.addEventListener('keydown', (event) => {",
  );
  const colorInput = sourceBetween(
    flyoutInput,
    "const colorPickerLibrarySearch = event.target.closest('[data-color-picker-library-search]');",
    "const liveStrokeField = event.target.closest('[data-design-stroke-field]');",
  );
  assert.match(
    colorInput,
    /const nextValue = colorPickerLibrarySearch\.value[\s\S]*state\.colorPickerLibrarySearch = nextValue[\s\S]*renderDesignFlyouts\(\)/,
  );
  assert.match(
    colorInput,
    /nextInput\.focus\(\{ preventScroll: true \}\)[\s\S]*setSelectionRange\(selectionStart, selectionEnd\)/,
  );

  assert.match(
    viewerSource,
    /!styleLibrarySearchQuery\s*\|\|\s*normalizeStyleCatalogSearch\(style\.name\)\.includes\(styleLibrarySearchQuery\)/,
  );
  assert.match(
    viewerSource,
    /styleCatalogPathSegments\(style\.name \|\| 'Color style'\)[\s\S]*const leaf = nameParts\[nameParts\.length - 1\][\s\S]*group: nameParts\.slice\(0, -1\)\.join\('\/'\)[\s\S]*\n\s*leaf,/,
  );
  const colorStyleRows = sourceBetween(
    viewerSource,
    'const libraryStyleEntries = styleCatalogIdentityEntries(fillStyles).map((identity) => {',
    'const libraryMenuMarkup = state.colorPickerLibraryMenuOpen',
  );
  assert.match(
    colorStyleRows,
    /attributes: `data-design-menu-option="true" data-design-action="apply-document-style"/,
  );
  assert.match(
    colorStyleRows,
    /const applyButton = `<button class="design-color-picker-library-row design-color-picker-library-variable-row\$\{entry\.active \? ' is-active' : ''\}" type="button"[\s\S]*\$\{entry\.attributes\}/,
  );
});

test('Color Escape closes once, clears reopen state, and restores canvas focus without touching GRID', () => {
  const menuOpenSource = sourceBetween(
    viewerSource,
    'function setActiveDesignMenu(menuId, options = {})',
    'function setActiveColorEditor(collection, index)',
  );
  assert.match(
    menuOpenSource,
    /willOpen && \/\^paint-apply-styles-\(fills\|strokes\)\$\/\.test[\s\S]*state\.colorPickerTab = 'libraries'[\s\S]*state\.colorPickerLibrarySearch = ''/,
  );

  const escapeBranch = sourceBetween(
    viewerSource,
    "if (/^paint-apply-styles-(fills|strokes)$/.test(activeMenuId)) {",
    'const effectSettingsEscape = effectSettingsEscapeTransition(activeMenuId);',
  );
  assert.match(escapeBranch, /event\.stopImmediatePropagation\(\)/);
  assert.match(escapeBranch, /state\.activeDesignMenu = null/);
  assert.match(escapeBranch, /state\.colorPickerLibrarySearch = ''/);
  assert.match(escapeBranch, /state\.providerFillStyleViewerId = ''/);
  assert.match(escapeBranch, /renderInspector\(\)/);
  assert.match(escapeBranch, /requestAnimationFrame\(\(\) => focusCanvasApplicationTarget\(\)\)/);
  assert.doesNotMatch(escapeBranch, /typography|effect|layout-guide/i);

  assert.match(
    layoutGuideSource,
    /data-design-menu-trigger="layout-guide-apply-styles"[\s\S]*role="listbox" aria-label="Layout guide styles"/,
  );
  assert.doesNotMatch(layoutGuideSource, /data-color-picker-library-search|data-design-text-style-search/);
});
