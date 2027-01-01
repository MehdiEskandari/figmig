import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.resolve(here, '..', 'viewer-app.js'), 'utf8');
const viewerCss = fs.readFileSync(path.resolve(here, '..', 'viewer.css'), 'utf8');

function functionSource(name) {
  const start = viewerSource.indexOf(`function ${name}`);
  const end = viewerSource.indexOf('\n    function ', start + 24);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${name} boundary must exist`);
  return viewerSource.slice(start, end);
}

test('instance boolean properties match the live compact toggle row', () => {
  const inputMarkup = functionSource('componentPropInputMarkup');
  const booleanBranch = inputMarkup.slice(
    inputMarkup.indexOf("if (type === 'BOOL' || type === 'BOOLEAN')"),
    inputMarkup.indexOf("if ((type === 'INSTANCE_SWAP' || type === 'SYMBOL_ID')"),
  );

  assert.doesNotMatch(booleanBranch, />Enabled</);
  assert.match(
    booleanBranch,
    /aria-label="\$\{escapeHtml\(propDef\?\.name \|\| propId\)\}"/,
  );
  assert.match(
    viewerCss,
    /\.design-component-prop-row \.design-toggle-field\s*\{[^}]*justify-content:\s*flex-end;/s,
  );
});

test('instance boolean variants use compact toggles while authored variants keep value menus', () => {
  const inputMarkup = functionSource('componentPropInputMarkup');
  const rawValue = functionSource('componentVariantBooleanRawValue');

  assert.match(inputMarkup, /const booleanValues = componentVariantBooleanValues\(variantOptions\)/);
  assert.match(inputMarkup, /const canAuthorVariantValues = !nestedPathKey && isVariantNode\(propertyOwner\)/);
  assert.match(inputMarkup, /if \(booleanValues && !canAuthorVariantValues\)/);
  assert.match(inputMarkup, /type="checkbox"/);
  assert.match(inputMarkup, /data-design-component-type="VARIANT"/);
  assert.match(inputMarkup, /data-design-component-variant-true="\$\{escapeHtml\(booleanValues\.trueValue\)\}"/);
  assert.match(inputMarkup, /data-design-component-variant-false="\$\{escapeHtml\(booleanValues\.falseValue\)\}"/);
  assert.match(inputMarkup, /aria-label="\$\{escapeHtml\(propDef\?\.name \|\| propId\)\}"/);
  assert.match(rawValue, /input\.dataset\.designComponentVariantTrue \|\| 'True'/);
  assert.match(rawValue, /input\.dataset\.designComponentVariantFalse \|\| 'False'/);
});

test('component and instance inspectors use the shared Figma property ordering owner', () => {
  const componentDefinitions = functionSource('designComponentPropDefs');
  const instanceProperties = functionSource('designInstancePropertiesSectionMarkup');

  assert.match(
    componentDefinitions,
    /orderedComponentPropertyDefinitions\(Array\.from\(defsById\.values\(\)\)\)/,
  );
  assert.match(instanceProperties, /orderedComponentPropertyEntries\(/);
  assert.match(instanceProperties, /componentPropDefById\.get\(propId\) \|\| null/);
});

test('instance variant values open a selection-only menu while variants retain authoring', () => {
  const inputMarkup = functionSource('componentPropInputMarkup');
  const menu = functionSource('designComponentVariantValueMenuMarkup');
  const focus = functionSource('focusComponentVariantValueControl');

  assert.match(inputMarkup, /const canAuthorVariantValues = !nestedPathKey && isVariantNode\(propertyOwner\)/);
  assert.match(inputMarkup, /canAuthorVariantValues\s*\?\s*`data-design-component-variant-edit=/);
  assert.match(inputMarkup, /:\s*`data-design-menu-trigger=/);
  assert.match(menu, /buildComponentVariantValueMenuOptions\(/);
  assert.match(menu, /const allowAuthoring = !nestedPathKey && isVariantNode\(node\)/);
  assert.match(menu, /allowAuthoring,[\s\S]*authoringAction: currentValueVariantCount === 1 \? 'rename' : 'add'/);
  assert.match(focus, /componentVariantValueMenuId\(propId, nestedPathKey\)/);
});

test('component-property edits keep synchronous preview and reload persistence owners', () => {
  const changeStart = viewerSource.indexOf(
    "const componentPropInput = event.target.closest('[data-design-component-prop]');",
  );
  const changeEnd = viewerSource.indexOf(
    "const layoutCheckbox = event.target.closest('[data-design-input=\"layout-clips-content\"]');",
    changeStart,
  );
  assert.notEqual(changeStart, -1);
  assert.notEqual(changeEnd, -1);
  const changeBranch = viewerSource.slice(changeStart, changeEnd);
  const commit = functionSource('commitSelectedNodeMutation');
  const interactive = functionSource('updateSelectedNodeInteractive');

  assert.match(changeBranch, /upsertComponentPropAssignment\(node, propId, nextValue\)/);
  assert.match(changeBranch, /componentVariantBooleanRawValue\(componentPropInput\)/);
  assert.match(changeBranch, /kind:\s*'layout'/);
  assert.match(changeBranch, /historyLabel:\s*'component property value'/);
  assert.match(changeBranch, /preserveCurrentCanvasOnPendingRaster:\s*true/);
  assert.match(commit, /const realtimePreview = options\.previewRealtime !== false/);
  assert.match(commit, /const nextInteractiveNode = updateSelectedNodeInteractive/);
  assert.match(interactive, /syncSelectedNodeFast\(\(\) => draft/);
  assert.match(interactive, /renderInteractiveInspectorPreviewLayer\(\)/);
  assert.match(interactive, /preserveCurrentCanvasOnPendingRaster:\s*options\.preserveCurrentCanvasOnPendingRaster !== false/);
  assert.match(commit, /if \(nextInteractiveNode && options\.interactive !== true[\s\S]*?persistLocalScene\(\);/);
});
