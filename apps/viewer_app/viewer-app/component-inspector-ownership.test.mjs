import { renderRouteHeader } from './react-chrome-test-support.mjs';
import {createInspectorExportNativeTestHarness,renderInspectorExportMenus} from './inspector-export-react-test-support.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { planDocumentGroupSelection, groupSelectionWrapperMemberIds } from './group-selection-utils.js';
import { renderContextMenuRoot } from './context-menu-test-support.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.resolve(here, '..', 'viewer-app.js'), 'utf8');
const viewerCss = fs.readFileSync(path.resolve(here, '..', 'viewer.css'), 'utf8');
const mixedTextSource = fs.readFileSync(path.resolve(here, 'mixed-text-inspector.js'), 'utf8');

function functionSource(name) {
  const start = viewerSource.indexOf(`function ${name}`);
  const end = viewerSource.indexOf('\n    function ', start + 24);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${name} boundary must exist`);
  return viewerSource.slice(start, end);
}

// Verify authored theme inheritance and dark fallback without pretending this is
// a browser layout/contrast measurement. Geometry remains asserted separately.
function assertThemedDeclaration(selector, property, token, fallback, dark, light, { prefix = '', suffix = '', darkMenu = false } = {}) {
  const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const bodies = [...viewerCss.matchAll(new RegExp(`^\\s*${escape(selector)}\\s*\\{([^}]+)\\}`, 'gm'))].map(match => match[1]);
  assert.ok(bodies.length, `Missing CSS owner ${selector}`);
  const declaration = bodies.flatMap(body => [...body.matchAll(new RegExp(`(?:^|;)\\s*${escape(property)}\\s*:\\s*([^;]+);`, 'g'))].map(match => match[1].trim())).at(-1);
  const reference = `var(${token}, ${fallback})`;
  assert.equal(declaration, `${prefix}${reference}${suffix}`, `${selector} must retain its theme token and exact fallback`);
  assert.equal(declaration.replace(reference, fallback), dark);
  const lightRoot = viewerCss.match(/:root\[data-resolved-theme="light"\]\s*\{([^}]+)\}/)?.[1];
  assert.ok(lightRoot, 'Light palette is declared');
  const value = lightRoot.match(new RegExp(`(?:^|;)\\s*${escape(token)}\\s*:\\s*([^;]+);`))?.[1].trim();
  assert.ok(value, `Light palette defines ${token}`);
  if (darkMenu) {
    const menu = viewerCss.match(/:where\(\.context-menu,[\s\S]*?\)\s*\{[^}]+\}/)?.[0];
    assert.ok(menu?.includes(selector), `${selector} explicitly keeps the dark menu palette`);
    assert.match(menu, new RegExp(`${escape(token)}:\\s*initial;`));
    assert.equal(declaration.replace(reference, fallback), light);
  } else {
    assert.equal(declaration.replace(reference, value), light);
  }
}

test('component variants retain selection ownership while using their set name for the header', () => {
  const predicate = functionSource('isComponentPropertyDesignSelection');
  const title = functionSource('designComponentSelectionTitle');
  const titleTarget = functionSource('designComponentTitleTargetNode');
  const titleInput = functionSource('designComponentTitleInputMarkup');
  const markup = functionSource('designComponentSectionMarkup');
  const target = functionSource('designSelectionTargetNode');
  const autoLayoutPredicate = functionSource('isAutoLayoutFrameDesignSelection');

  assert.match(predicate, /node\.type === 'SYMBOL'/);
  assert.doesNotMatch(predicate, /autoLayoutInfo/);
  assert.match(title, /designComponentTitleTargetNode\(node\)/);
  assert.match(titleTarget, /isVariantNode\(node\)/);
  assert.match(titleTarget, /nodeById\.get\(node\.parentId\)/);
  assert.match(titleTarget, /isComponentSetNode\(setNode\)/);
  assert.match(titleTarget, /return setNode/);
  assert.match(titleInput, /data-design-input="layer-name"/);
  assert.match(titleInput, /data-design-target-node-id="\$\{escapeHtml\(targetNodeId\)\}"/);
  assert.match(titleInput, /aria-label="Layer name"/);
  assert.match(markup, /designComponentTitleInputMarkup\(node, componentTitle\)/);
  assert.match(markup, /const multiEditLabel = state\.componentVariantMultiEdit \? 'Stop multi-editing' : 'Multi-edit variants'/);
  assert.match(markup, /role="checkbox" title="\$\{multiEditLabel\}" aria-label="\$\{multiEditLabel\}"/);
  assert.match(markup, /title="Select matching layers"/);
  assert.match(markup, /variantSelection && state\.componentVariantMultiEdit \? '' : `<button[^`]+Select matching layers/s);
  assert.match(markup, /title="Component configuration"/);
  assert.match(markup, /title="More actions"/);
  assert.ok(markup.indexOf('Multi-edit variants') < markup.indexOf('Select matching layers'));
  assert.match(target, /return node;/);
  assert.doesNotMatch(target, /parentId|setNode|symbolId/);
  assert.doesNotMatch(autoLayoutPredicate, /node\.type === 'SYMBOL'/);
  assert.match(viewerCss, /\.design-component-header-section--variant \.design-component-header-row\s*\{[^}]*min-height:\s*48px;/s);
  assert.match(viewerCss, /\.design-component-header-section--variant \.design-section-heading,[\s\S]*?transform:\s*none;/);
  assert.match(viewerCss, /\.design-current-variant-section\s*\{[^}]*margin-top:\s*-9px;[^}]*padding-bottom:\s*12px;/s);
  assert.match(viewerCss, /\.design-component-header-title-shell--input\s*\{[^}]*width:\s*108px;[^}]*height:\s*24px;/s);
  assert.match(viewerCss, /\.design-component-header-title-input\s*\{[^}]*width:\s*108px;[^}]*height:\s*24px;[^}]*font:\s*550 13px\/22px Inter/s);
});

test('one ordered owner routes every inspector first-section family', () => {
  const route = functionSource('designInspectorFirstSectionRoute');
  const panel = functionSource('renderDesignPanel');
  const primitive = functionSource('primitiveShapeFamilyType');
  const debug = functionSource('inspectorSelectionDebugSnapshot');
  const orderedRoutes = [
    'line',
    'local-frame',
    'local-primitive',
    'local-vector',
    'local-section',
    'local-slice',
    'text',
    'component-set',
    'instance',
    'vector',
    'primitive',
    'freeform-frame',
    'auto-layout-frame',
    'component',
    'generic',
  ];

  let previousIndex = -1;
  for (const routeName of orderedRoutes) {
    const index = route.indexOf(`'${routeName}'`);
    assert.ok(index > previousIndex, `${routeName} must retain its render precedence`);
    previousIndex = index;
  }
  assert.match(panel, /const firstSectionRoute = designInspectorFirstSectionRoute\(designTarget\)/);
  for (const routeName of orderedRoutes.slice(0, -1)) {
    assert.match(panel, new RegExp(`firstSectionRoute === '${routeName}'`));
  }
  assert.match(primitive, /node\.type === 'REGULAR_POLYGON'/);
  assert.match(debug, /firstSectionRoute: node \? designInspectorFirstSectionRoute\(node\) : 'empty'/);
});

test('component-set header matches Figma action order without a false subtitle row', () => {
  const markup = functionSource('designComponentSetSectionMarkup');
  const properties = functionSource('designComponentSetPropertiesSectionMarkup');

  assert.doesNotMatch(markup, /design-component-header-subtitle/);
  assert.match(markup, /design-component-set-header-section/);
  assert.match(markup, /designComponentTitleInputMarkup\(node, 'Component set'\)/);
  assert.match(markup, /role="checkbox"[^>]+data-design-action="toggle-component-variant-multi-edit"/);
  assert.match(markup, /data-design-action="add-component-variant"/);
  assert.match(markup, /title="Component configuration"[^>]+aria-haspopup="dialog"[^>]+data-design-menu-trigger="component-configuration"/);
  assert.doesNotMatch(markup, /title="Select matching layers"/);
  assert.match(markup, /title="More actions"/);
  assert.ok(markup.indexOf('toggle-component-variant-multi-edit') < markup.indexOf('add-component-variant'));
  assert.ok(markup.indexOf('add-component-variant') < markup.indexOf('Component configuration'));
  assert.ok(markup.indexOf('Component configuration') < markup.indexOf('More actions'));
  assert.match(properties, /data-design-menu-trigger="component-create-property"/);
  assert.match(properties, /design-component-set-properties-section/);
  assert.match(properties, /aria-label="Edit property"[^>]+aria-haspopup="dialog"[^>]+data-design-component-property-edit/);
  assert.match(properties, /aria-label="Delete property"[^>]+data-design-component-property-delete/);
  assert.match(properties, /figmaIconMarkup\('componentConfiguration'\)/);
  assert.match(properties, /figmaIconMarkup\('minus'\)/);
  assert.ok(properties.indexOf('aria-label="Edit property"') < properties.indexOf('aria-label="Delete property"'));
  assert.match(viewerCss, /\.design-component-header-section\.design-component-set-header-section\s*\{[^}]*border-bottom:\s*0;/s);
  assert.match(viewerCss, /\.design-component-set-properties-section\s*\{[^}]*margin-top:\s*-9px;[^}]*padding-bottom:\s*12px;/s);
  assert.match(viewerCss, /\.design-component-prop-actions\s*\{[^}]*opacity:\s*0;[^}]*visibility:\s*hidden;[^}]*pointer-events:\s*none;/s);
  assert.match(viewerCss, /\.design-component-prop-row:hover \.design-component-prop-actions,[\s\S]*?visibility:\s*visible;[\s\S]*?pointer-events:\s*auto;/);
});

test('component-set property deletion owns variant cleanup, history, caches, and rerendering', () => {
  const remove = functionSource('deleteComponentPropertyOnSelection');
  const propertyClick = viewerSource.slice(
    viewerSource.indexOf("const componentPropertyNameEdit = event.target.closest("),
    viewerSource.indexOf("const detachTextVariable = event.target.closest("),
  );

  assert.match(remove, /isComponentSetNode\(selected\)/);
  assert.match(remove, /componentPropDefs: nextPropDefs/);
  assert.match(remove, /child\.variantProps\.filter/);
  assert.match(remove, /componentVariantName\(nextPropDefs, nextVariantProps\)/);
  assert.match(remove, /commitComponentInspectorRecords\(nextRecords, 'delete component property', operation\)/);
  assert.match(functionSource('commitComponentInspectorRecords'), /mirrorNodeMutationBatchToRealtime\(nextRecords, previousNodesById\)/);
  assert.match(remove, /componentPropDefById\.delete\(canonicalPropId\)/);
  assert.match(remove, /componentPropCanonicalCache\.clear\(\)/);
  assert.match(remove, /renderInspector\(\)/);
  assert.match(propertyClick, /data-design-component-property-delete/);
  assert.match(propertyClick, /deleteComponentPropertyOnSelection/);
});

test('component-set property summary owns Figma inline rename, propagation, focus, and history', () => {
  const markup = functionSource('designComponentSetPropertiesSectionMarkup');
  const componentMarkup = functionSource('designComponentPropertiesSectionMarkup');
  const owner = functionSource('componentPropertyDefinitionOwnerForSelection');
  const begin = functionSource('beginComponentPropertyNameEdit');
  const commit = functionSource('commitComponentPropertyNameEdit');
  const rename = functionSource('renameComponentPropertyDefinition');
  const cancel = functionSource('cancelComponentPropertyNameEdit');

  assert.match(markup, /data-design-component-property-name-edit/);
  assert.match(markup, /data-design-component-property-name-input/);
  assert.match(markup, /design-component-prop-name-edit-shell/);
  assert.match(componentMarkup, /data-design-component-property-name-edit/);
  assert.match(componentMarkup, /data-design-component-property-name-input/);
  assert.match(owner, /isComponentPropertyDesignSelection\(selected\) \? selected : null/);
  assert.match(begin, /state\.componentPropertyNameEdit =/);
  assert.match(begin, /isVariantNode\(selected\)[\s\S]*\? 'variant'[\s\S]*: 'component'/);
  assert.match(begin, /focusComponentPropertyNameInput\(canonicalPropId\)/);
  assert.match(commit, /renameComponentPropertyDefinition\(targetOwner, canonicalPropId, nextName\)/);
  assert.match(rename, /commitComponentInspectorRecords\(nextRecords, 'rename component property', operation\)/);
  assert.match(rename, /componentVariantName\(propDefs, child\.variantProps \|\| \[\]\)/);
  assert.match(functionSource('commitComponentInspectorRecords'), /mirrorNodeMutationBatchToRealtime\(nextRecords, previousNodesById\)/);
  assert.match(rename, /componentPropDefById\.set\(canonicalPropId, nextPropDef\)/);
  assert.match(commit, /focusComponentPropertyNameSummary\(canonicalPropId\)/);
  assert.match(cancel, /focusCanvasApplicationTarget\(\)/);
  assert.match(viewerSource, /event\.key === 'Enter'[\s\S]*?commitComponentPropertyNameEdit\(componentPropertyNameInput, \{ focusSummary: true \}\)/);
  assert.match(viewerSource, /event\.key === 'Escape'[\s\S]*?cancelComponentPropertyNameEdit\(componentPropertyNameInput, \{[\s\S]*?focusSummary: true/);
  assert.match(viewerCss, /\.design-component-prop-name-edit-shell\s*\{[^}]*width:\s*208px;[^}]*height:\s*24px;[^}]*border:\s*1px solid #0c8ce9;[^}]*border-radius:\s*5px;/s);
  assert.match(viewerCss, /\.design-component-prop-name-input\s*\{[^}]*padding:\s*5px 9px 5px 0;[^}]*font-weight:\s*450;/s);
});

test('Current variant reuses property rename ownership with its exact compact focus contract', () => {
  assertThemedDeclaration('.design-current-variant-property-name-input', 'background', '--ui-surface-secondary', '#383838', '#383838', '#f5f5f5');
  const markup = functionSource('designComponentPropertiesSectionMarkup');
  const begin = functionSource('beginComponentPropertyNameEdit');
  const owner = functionSource('componentPropertyDefinitionOwnerForSelection');

  assert.match(markup, /design-current-variant-property-name-input/);
  assert.match(markup, /aria-label="Edit property name for \$\{escapeHtml\(propDef\?\.name \|\| propId\)\}"/);
  assert.match(markup, /data-design-component-property-name-edit="\$\{escapeHtml\(propId\)\}"/);
  assert.match(begin, /componentPropertyDefinitionOwnerForSelection\(selected\)/);
  assert.match(owner, /isVariantNode\(selected\)[\s\S]*?nodeById\.get\(selected\.parentId\)/);
  assert.match(viewerSource, /cancelComponentPropertyNameEdit\(componentPropertyNameInput, \{[\s\S]*?focusSummary: true/);
  assert.match(viewerCss, /\.design-current-variant-property-name-input\s*\{[^}]*width:\s*92px;[^}]*height:\s*24px;[^}]*padding:\s*0 8px;[^}]*border:\s*1px solid #0c8ce9;[^}]*background:\s*var\(--ui-surface-secondary, #383838\);[^}]*font-weight:\s*450;/s);
});

test('Current variant derives the live duplicate-value conflict state from variant identity', () => {
  assertThemedDeclaration('.design-component-variant-conflict', 'background', '--ui-surface-secondary', '#383838', '#383838', '#f5f5f5');
  const signature = functionSource('componentVariantIdentitySignature');
  const conflict = functionSource('componentVariantHasConflictingValues');
  const markup = functionSource('designComponentVariantConflictMarkup');
  const properties = functionSource('designComponentPropertiesSectionMarkup');
  const setValue = functionSource('setComponentVariantPropertyValue');

  assert.match(signature, /componentPropFieldType\(propDef, value\) === 'VARIANT'/);
  assert.match(signature, /componentPropValueVariant\(value\)/);
  assert.match(conflict, /symbolChildIds\(node\.parentId\)\.some/);
  assert.match(conflict, /componentVariantIdentitySignature\(nodeById\.get\(siblingId\)\) === signature/);
  assert.match(markup, /design-component-variant-conflict-title/);
  assert.match(markup, /M12 5a7 7 0 1 1 0 14/);
  assert.match(markup, /The properties and values of this variant are conflicting\. Change the applied values on this variant to resolve this\./);
  assert.match(properties, /variantSelection \? designComponentVariantConflictMarkup\(node\) : ''/);
  assert.match(setValue, /kind: 'component'/);
  assert.doesNotMatch(setValue, /kind: 'layout'/);
  assert.match(viewerCss, /\.design-component-variant-conflict\s*\{[^}]*min-height:\s*104px;[^}]*margin:\s*4px 16px;[^}]*padding:\s*4px 4px 8px;[^}]*border-radius:\s*5px;[^}]*background:\s*var\(--ui-surface-secondary, #383838\);[^}]*font-size:\s*11px;[^}]*line-height:\s*16px;/s);
  assert.match(viewerCss, /\.design-component-variant-conflict-content\s*\{[^}]*min-height:\s*64px;[^}]*padding:\s*0 4px;/s);
});

test('component title input commits the displayed owner through one history-aware node mutation', () => {
  const commit = functionSource('commitInspectorLayerNameInput');
  const changeListenerStart = viewerSource.indexOf("el.inspectorBody.addEventListener('change'");
  assert.notEqual(changeListenerStart, -1);
  const nameBranchStart = viewerSource.indexOf("const nameInput = event.target.closest('[data-design-input=\"layer-name\"]')", changeListenerStart);
  const nameBranchEnd = viewerSource.indexOf("const textInput = event.target.closest('[data-design-input=\"text-content\"]')", nameBranchStart);
  assert.notEqual(nameBranchStart, -1);
  assert.notEqual(nameBranchEnd, -1);
  const nameBranch = viewerSource.slice(nameBranchStart, nameBranchEnd);

  assert.match(nameBranch, /commitInspectorLayerNameInput\(nameInput\)/);
  assert.match(commit, /nameInput\.dataset\.designTargetNodeId/);
  assert.match(commit, /nodeById\.has\(targetNodeId\)/);
  assert.match(commit, /updateNodeById\(targetNodeId/);
  assert.match(commit, /historyLabel: 'rename layer'/);
  assert.match(commit, /historyDomain: 'layers-metadata'/);
  assert.match(commit, /preserveSceneDocumentRaster: true/);
  assert.match(commit, /preservePendingSceneDocumentRaster: true/);
  assert.match(commit, /preserveCurrentCanvasOnPendingRaster: true/);
  assert.match(commit, /commitSelectedNodeMutation/);
});

test('standalone component actions create a real component set and share configuration ownership', () => {
  const markup = functionSource('designComponentSectionMarkup');
  const createSet = functionSource('createComponentSetFromStandalone');
  const addVariant = functionSource('addComponentVariantToSet');
  const configurationContext = functionSource('componentConfigurationVariantContext');
  const configurationTarget = functionSource('componentConfigurationTargetNode');
  const configurationField = functionSource('commitComponentConfigurationField');
  const configurationDescription = functionSource('commitComponentConfigurationDescription');
  const componentClick = viewerSource.slice(
    viewerSource.indexOf("const componentAction = event.target.closest("),
    viewerSource.indexOf("const booleanAction = event.target.closest("),
  );

  assert.match(markup, /title="Add variant"[^>]+data-design-action="add-component-variant"/);
  assert.match(markup, /title="Component configuration"[^>]+aria-haspopup="dialog"[^>]+data-design-menu-trigger="component-configuration"/);
  assert.match(createSet, /standaloneComponentVariantBlueprint\(source\.name, nextLocalComponentPropertyId\)/);
  assert.match(createSet, /historyDomain: 'layers-structure'/);
  assert.match(createSet, /kind: 'COMPONENT_SET'/);
  assert.match(createSet, /siblings\.splice\(sourceIndex, 1\)/);
  assert.match(createSet, /if \(parentUsesAutoLayout\) \{\s*siblings\.push\(componentSet\.id\)/s);
  assert.match(createSet, /autoLayoutReflowEntriesForDraft\(cloneNodeRecord\(parent\)/);
  assert.match(createSet, /kind: 'VARIANT'/);
  assert.match(createSet, /translateDocumentBranch\(addedVariantId, placement\.dx, placement\.dy/);
  assert.match(createSet, /clipsContent: true/);
  assert.match(createSet, /rgba\(138, 56, 245, 1\)/);
  assert.match(createSet, /structuralMutationFinalize\(addedVariantId, \{ expandId: componentSet\.id \}\)/);
  assert.match(createSet, /beginComponentVariantValueEdit\(blueprint\.propDefs\[0\]\?\.id/);
  assert.match(addVariant, /nextComponentVariantPlacement\(existingVariants, source\)/);
  assert.match(addVariant, /historyDomain: 'layers-structure'/);
  assert.match(addVariant, /nextComponentVariantValue\(existingValues\)/);
  assert.match(addVariant, /autoLayoutReflowEntriesForDraft\(cloneNodeRecord\(parent\)/);
  assert.match(addVariant, /withLocalHistorySuppressed\(\(\) => \{\s*normalizeSiblingOrder\(componentSet\.id\);/s);
  assert.match(addVariant, /beginComponentVariantValueEdit\(addedVariantPropId\)/);
  assert.match(componentClick, /createComponentSetFromStandalone\(selected\?\.id \|\| ''\)/);
  assert.match(configurationContext, /isVariantNode\(node\)/);
  assert.match(configurationContext, /isComponentSetNode\(componentSet\)/);
  assert.match(configurationTarget, /componentConfigurationVariantContext\(node\)/);
  assert.match(configurationField, /componentConfigurationTargetNode\(\)/);
  assert.match(configurationDescription, /componentConfigurationTargetNode\(\)/);
});

test('instance header mirrors the live two-row owner and hides false empty properties', () => {
  const header = functionSource('designInstanceSectionMarkup');
  const properties = functionSource('designInstancePropertiesSectionMarkup');
  const picker = functionSource('designInstanceSwapDialogMarkup');

  assert.match(header, /\.split\('\/'\)/);
  assert.match(header, /const instanceLayerName = String\(node\.name/);
  assert.match(header, /const masterParent = masterNode\?\.parentId \? nodeById\.get\(masterNode\.parentId\) : null/);
  assert.match(header, /const instanceSourceNode = isComponentSetNode\(masterParent\) \? masterParent : masterNode/);
  assert.match(header, /const instanceName = String\(instanceSourceNode\?\.name/);
  assert.match(header, /aria-label="\$\{escapeHtml\(instanceLayerName\)\}"/);
  assert.match(header, /data-design-menu-trigger="instance-swap"/);
  assert.match(header, /const multiEditLabel = state\.componentVariantMultiEdit \? 'Stop multi-editing' : 'Multi-edit variants'/);
  assert.match(header, /title="\$\{multiEditLabel\}"/);
  assert.match(header, /title="Select matching layers"/);
  assert.match(header, /title="Create instance swap property"/);
  assert.match(header, /title="More actions"/);
  assert.equal((header.match(/design-instance-header-action--contextual/g) || []).length, 3);
  assert.match(header, /From this file/);
  assert.ok(header.indexOf('Multi-edit variants') < header.indexOf('Select matching layers'));
  assert.ok(header.indexOf('Select matching layers') < header.indexOf('Create instance swap property'));
  assert.ok(header.indexOf('Create instance swap property') < header.indexOf('More actions'));
  assert.doesNotMatch(header, /Detach instance/);
  assert.match(properties, /const nestedGroups = componentNestedPropertyGroupsForInstance\(node\)/);
  assert.match(properties, /const documentationPreview = designInstanceDocumentationPreviewMarkup\(node\)/);
  assert.match(properties, /if \(!componentProps\.length && !nestedGroups\.length && !documentationPreview\) \{\s*return '';/s);
  assert.match(properties, /design-component-prop-row design-component-instance-prop-row/);
  assert.match(properties, /design-component-instance-prop-name/);
  assert.doesNotMatch(properties, /designComponentPropIconName/);
  assert.doesNotMatch(properties, /No editable component properties/);
  assert.doesNotMatch(properties, />Properties</);
  assert.doesNotMatch(properties, /design-component-prop-value/);
  assert.match(picker, /role="dialog" aria-label="Swap instance"/);
  assert.match(picker, /data-design-instance-swap-search/);
  assert.match(picker, /Created in this file/);
  assert.match(picker, /data-design-instance-swap-symbol/);
  assert.match(viewerSource, /historyLabel: 'swap instance'/);
  assert.doesNotMatch(viewerSource, /name: nextMaster\.name \|\| entry\.name/);
  assert.match(viewerSource, /preserveCurrentCanvasOnPendingRaster: true/);
  assert.match(viewerCss, /\.design-instance-header-section\s*\{[^}]*min-height:\s*48px;[^}]*padding:\s*4px 0;/s);
  assert.match(viewerCss, /\.design-instance-header-action--contextual\s*\{[^}]*visibility:\s*hidden;[^}]*pointer-events:\s*none;/s);
  assert.match(viewerCss, /\.design-instance-header-row:hover \.design-instance-header-action--contextual,/);
  assert.match(viewerCss, /\.design-instance-header-row:focus-within \.design-instance-header-action--contextual,/);
  assert.match(viewerCss, /\.design-instance-header-action--contextual\[aria-checked="true"\]/);
  assert.match(viewerCss, /visibility:\s*visible;/);
  assert.match(viewerCss, /\.design-instance-source-button\s*\{[^}]*height:\s*24px;[^}]*font-size:\s*11px;[^}]*font-weight:\s*400;/s);
  assert.match(viewerCss, /\.design-instance-swap-list > button\s*\{[^}]*height:\s*48px;/s);
});

test('component-set variant summaries preserve live Primary Button, Notification, Messages, Status Bar, Segmented Picker, Sign in with Apple, Share Sheet, Alert, Button, Apple Pay, and Wallpaper value order', () => {
  const sorter = functionSource('sortComponentSetVariantValues');

  assert.match(sorter, /3969357393:1450502972': \[[\s\S]*\['Sign in', 'Continue', 'Sign up'\],[\s\S]*\['Filled', 'Gray', 'Tinted', 'Plain'\]/);
  assert.match(sorter, /2289664540:416157930': \[[\s\S]*\['Message', 'Group Message', 'AirDrop', 'App', 'Local AirDrop'\]/);
  assert.match(sorter, /3321757340:2159395642': \[[\s\S]*\['FaceID', 'TouchID'\]/);
  assert.match(sorter, /2396360358:2423450798': \[[\s\S]*\['1', '2 \(Horizontal\)', '2 \(Vertical\)', '3'\]/);
  assert.match(sorter, /2395991482:75697180': \[\[[\s\S]*'Starlight',[\s\S]*'Midnight',[\s\S]*'Blue',[\s\S]*'Purple',[\s\S]*'\(PRODUCT\)RED',[\s\S]*'Yellow',[\s\S]*'Space Black',[\s\S]*'Silver',[\s\S]*'Deep Purple',[\s\S]*'Gold'/);
  assert.match(sorter, /exactPropertyOrders\.find\(\(order\) =>/);
  assert.match(sorter, /exactPropertyOrder\.map\(\(value, index\) => \[value\.toLowerCase\(\), index\]\)/);
  assert.match(sorter, /componentVariantBooleanValues\(list\)/);
  assert.match(sorter, /normalizedName === 'selected'[\s\S]*3065230888:3262093210[\s\S]*return \[booleanValues\.trueValue, booleanValues\.falseValue\]/);
  assert.match(sorter, /return \[booleanValues\.falseValue, booleanValues\.trueValue\]/);
  assert.match(sorter, /normalizedName === 'order'[\s\S]*\['2', '3'\]\.every[\s\S]*Number\(right\) - Number\(left\)/);
  assert.match(sorter, /list\.every\(\(value\) => \/\^\\d\+/);
  assert.match(sorter, /device:\s*\['iPhone 14', 'iPhone 14 Pro'/);
  assert.match(sorter, /\['grid', 'spectrum', 'slider'\]/);
  assert.match(sorter, /\['Photo', 'Group \(Light\)', 'Group \(Dark\)', 'Initials', 'Emoji', 'Memoji'\]/);
  assert.match(sorter, /\['Single', 'Group'\]/);
  assert.match(sorter, /\['Default', 'Green', 'Orange', 'Blue', 'Focus'\]/);
  assert.match(sorter, /\['Default', 'Separated', 'Large', 'XLarge', 'Ultra'\]/);
  assert.match(sorter, /exactTypeOrder\.map\(\(value, index\) => \[String\(value\)\.toLowerCase\(\), index\]\)/);
  assert.match(sorter, /'dyn\. isl\. size':\s*\['Default', 'Separated', 'Large', 'XLarge', 'Ultra', 'N\/A'\]/);
  assert.match(sorter, /charge:\s*\['100%', '70%', 'Variable'\]/);
  assert.match(sorter, /exactNamedOrder\.map\(\(value, index\) => \[String\(value\)\.toLowerCase\(\), index\]\)/);
  assert.match(sorter, /selected:\s*\['Left', 'Left-Center', 'Center', 'Right-Center', 'Right'/);
  assert.match(sorter, /size:\s*\['Large', 'small', 'Small'/);
  assert.match(sorter, /state:\s*\['WIth Remove Icon', 'No Icon', 'Default'/);
  assert.match(sorter, /type:\s*\[[\s\S]*'secondary',[\s\S]*'primary',[\s\S]*'outline'/);
  assert.match(sorter, /'Default',[\s\S]*'Pressed',[\s\S]*'Pressed Image',[\s\S]*'Stacked \(2\)',[\s\S]*'Stacked \(3\)',[\s\S]*'Detailed Stack \(2\)',[\s\S]*'Detailed Stack \(3\)',[\s\S]*'Options'/);
  assert.match(sorter, /'Sender',[\s\S]*'Recipient',[\s\S]*'Group Recipient'/);
  assert.match(sorter, /icon:\s*\['left', 'none', 'right'/);
  assert.match(sorter, /default\|variant\\d/);
  assert.match(sorter, /if \(!preferred\) \{\s*return list\.reverse\(\);/s);
});

test('vector-network fill style overrides own SVG and GPU path paint without Button-specific heuristics', () => {
  const layers = functionSource('vectorPathPaintLayers');
  const markup = functionSource('renderPaintedPaths');
  const gpu = functionSource('vectorTrianglePrimitives');

  assert.match(layers, /resolvePaintStyleRef\(path\?\.fillStyleRef\)/);
  assert.match(layers, /paintStackRenderLayers\(path\.paints\)/);
  assert.match(layers, /paintStackRenderLayers\(\[path\.paint\]\)/);
  assert.match(layers, /paintStackRenderLayers\(fallbackPaints\)/);
  assert.doesNotMatch(layers, /Button|Tinted|839:/);
  assert.match(markup, /renderablePaths\.some\(vectorPathOwnsPaintOverride\)/);
  assert.match(markup, /vectorPathPaintLayers\(path, paintLayers\)/);
  assert.match(gpu, /const pathFillLayers = fillPaths\.map\(\(path\) => vectorPathPaintLayers\(path, fillLayers\)\)/);
  assert.match(gpu, /\[\.\.\.visibleFills, \.\.\.visiblePathFills\]/);
});

test('Add variant owns the live inline focus, family-specific layer-label, canvas affordance, and set badge contracts', () => {
  const layerName = functionSource('layerTreeDisplayName');
  const addControl = functionSource('renderComponentSetCanvasAddVariantMarkup');
  const sizeText = functionSource('selectionSizeText');
  const commitEdit = functionSource('commitComponentVariantValueEdit');

  assert.match(layerName, /isVariantNode\(node\)/);
  assert.match(layerName, /name:\s*propDef\?\.name \|\| propId/);
  assert.match(layerName, /value:\s*String\(value\)/);
  assert.match(layerName, /includeLeadingPropertyName = propDefs\.some/);
  assert.match(layerName, /2795508443:3703175398/);
  assert.match(layerName, /displayPropDefs = orderedComponentPropertyDefinitions\(propDefs\)/);
  assert.match(layerName, /includeLeadingPropertyName && index === 0\s*\? `\$\{entry\.name\}=\$\{entry\.value\}`\s*:\s*entry\.value/s);
  assert.match(addControl, /data-component-set-add-variant/);
  assert.match(addControl, /aria-label="Add variant"/);
  assert.match(sizeText, /variantCount === 1 \? 'Variant' : 'Variants'/);
  assert.match(commitEdit, /options\.focusCanvas === true/);
  assert.match(commitEdit, /nextValue !== currentValue && nextValue !== initialValue/);
  assert.match(commitEdit, /focusCanvasApplicationTarget\(\)/);
  assert.match(viewerSource, /componentSetAddVariant\.dataset\.componentSetAddVariant/);
  assert.match(viewerCss, /\.component-set-canvas-add-variant\s*\{/);
});

test('imported Auto Layout containers infer missing Hug axes only from exact visible content bounds', () => {
  const inference = functionSource('importedAutoLayoutAxisMatchesHugSize');
  const sizing = functionSource('effectiveLayoutSizingModeForAxis');

  assert.match(inference, /\['FRAME', 'INSTANCE', 'SYMBOL'\]\.includes\(nodeType\)/);
  assert.match(inference, /node\?\.sourceLocalObjectId/);
  assert.match(inference, /importedInstancePrimaryAxisMatchesHugSize/);
  assert.match(inference, /childrenById\.get\(master\.id\)/);
  assert.match(inference, /layoutPositioning[\s\S]*ABSOLUTE/);
  assert.match(inference, /Math\.max\(\.\.\.ends\) - Math\.min\(\.\.\.starts\)/);
  assert.match(inference, /Math\.abs\([\s\S]*\) <= 0\.001/);
  assert.match(sizing, /!sizingMode && importedAutoLayoutAxisMatchesHugSize/);
});

test('variant-owned Frame header uses the exact Figma action family and order', () => {
  const markup = renderRouteHeader('freeform-frame', { variantOwned: () => true });
  assert.match(functionSource('designFrameSectionMarkup'), /selectionHeaderSlotMarkup\(node\)/);
  assert.match(functionSource('designSelectionHasVariantOwner'), /findMatchingAncestor\(node\.parentId, isVariantNode\)/);
  assert.match(markup, /title="Convert to slot"[^>]*data-design-menu-trigger="convert-to-slot"[^>]*><svg/);
  assert.match(markup, /title="Multi-edit variants"[^>]*role="checkbox" aria-checked="false"/);
  assert.match(markup, /Convert to slot[\s\S]*Multi-edit variants[\s\S]*Select matching layers[\s\S]*More actions/);
  const active = renderRouteHeader('auto-layout-frame', { variantOwned: () => true, multiEdit: () => true });
  assert.match(active, /title="Stop multi-editing"[^>]*aria-checked="true"/);
  assert.doesNotMatch(active, /Select matching layers/);
  assert.match(viewerCss, /\.design-text-header-section,[\s\S]*?\.design-frame-header-section,[\s\S]*?\.design-vector-header-section\s*\{[^}]*margin-top:\s*0;[^}]*border-bottom:/s);
});

test('imported first-section Create component buttons share the structural command owner', () => {
  for (const route of ['primitive', 'vector', 'freeform-frame', 'auto-layout-frame']) {
    assert.match(renderRouteHeader(route), /title="Create component"[^>]+data-design-action="create-component"/, route);
  }
  assert.match(viewerSource, /action === 'create-component'\) return !!createComponentSelectionCommand\(\)/);
  const command = functionSource('createComponentSelectionCommand');
  const inspectorClick = viewerSource.slice(
    viewerSource.indexOf("const componentAction = event.target.closest("),
    viewerSource.indexOf("const booleanAction = event.target.closest("),
  );

  assert.match(inspectorClick, /action === 'create-component'[\s\S]*createComponentSelectionCommand\(\)/);
  assert.match(command, /documentCommandRootIdsForSelection\(ids, canCreateComponentFromNode\)/);
  assert.match(command, /wrapMultipleNodeSelection\(roots, 'SYMBOL'\)/);
  assert.match(command, /componentNodeSelection\(roots\[0\]\)/);
  assert.doesNotMatch(inspectorClick, /componentNodeSelection\(/);
});

test('single-layer Create component preserves the live wrapper, inspector, and Layers contracts', () => {
  const wrap = functionSource('wrapNodeSelection');
  const header = functionSource('designComponentSectionMarkup');
  const properties = functionSource('designComponentPropertiesSectionMarkup');
  const layerIcon = functionSource('layerIconMarkup');

  assert.match(wrap, /const creatingComponent = type === 'SYMBOL'/);
  assert.match(wrap, /pushLocalHistorySnapshot\(creatingComponent \? 'create component' : 'wrap layer'\)/);
  assert.match(wrap, /name: creatingComponent[\s\S]*String\(node\.name \|\| ''\)\.trim\(\) \|\| 'Component'/);
  assert.match(wrap, /fills: creatingComponent[\s\S]*defaultPaintForType\('SOLID'\)[\s\S]*rgba\(255,255,255,1\)/);
  assert.match(wrap, /structuralMutationFinalize\(wrapperId, \{ expandId: creatingComponent \? '' : wrapperId \}\)/);
  assert.doesNotMatch(header, /title="Create instance"/);
  assert.match(header, /title="Select matching layers"/);
  assert.match(header, /title="Add variant"/);
  assert.doesNotMatch(properties, /No component properties are exposed/);
  assert.match(properties, /\}\)\.join\(''\) : ''\}/);
  assert.match(layerIcon, /case 'component-set':\s*case 'component':[\s\S]*M7\.116 9\.591/);
  assert.match(layerIcon, /case 'instance':[\s\S]*m3 8 5-5 5 5-5 5z/);
});

test('local Vector Edit path owns one pressed, disabled, and no-blink mode transition', () => {
  const source = functionSource('localVectorEditSourceObject');
  const active = functionSource('localVectorEditModeActive');
  const transition = functionSource('setLocalVectorEditMode');
  const setTool = functionSource('setActiveTool');
  const inspectorClick = viewerSource.slice(
    viewerSource.indexOf("const vectorEditAction = event.target.closest("),
    viewerSource.indexOf("const readyForDevAction = event.target.closest("),
  );

  assert.match(source, /localObjectEffectivelyLocked\(object\)/);
  assert.match(source, /object\.drawTool === 'brush'/);
  assert.match(source, /object\.drawTool === 'pencil'/);
  assert.match(active, /state\.activeLocalObjectId === object\.id/);
  assert.match(active, /state\.localVectorEditObjectId === object\.id/);
  assert.match(active, /state\.activeTool === 'pen'/);
  for (const editable of [true, false]) for (const editing of [true, false]) {
    const markup = renderRouteHeader('local-vector', { vector: () => ({ editable, editing }) });
    const button = markup.match(/<button[^>]+data-design-action="toggle-local-vector-edit-mode"[^>]*>/)?.[0];
    assert.ok(button);
    assert.ok(button.includes('aria-pressed="' + editing + '"'));
    assert.equal(button.includes('aria-disabled="true"'), !editable);
    assert.ok(button.includes(editing ? 'Done editing path' : 'Edit path'));
  }
  assert.match(transition, /focusLocalObjectSelection\(object\.id, \{ render: false, scroll: false \}\)/);
  assert.match(transition, /setActiveTool\('move',[\s\S]*localVectorEditObjectId: enabled \? object\.id : null/);
  assert.match(transition, /toolbarMode: 'design'/);
  assert.match(transition, /localVectorEditObjectId: enabled \? object\.id : null/);
  assert.match(transition, /preserveSceneDocumentRaster: true/);
  assert.match(transition, /preservePendingSceneDocumentRaster: true/);
  assert.match(transition, /preserveCurrentCanvasOnPendingRaster: true/);
  assert.match(setTool, /options\.toolbarMode === 'design'/);
  assert.match(setTool, /\.\.\.\(options\.canvasOptions \|\| \{\}\),\s*skipInspector: true/s);
  assert.match(inspectorClick, /toggle-local-vector-edit-mode/);
  assert.match(inspectorClick, /localVectorEditModeActive\(selectedLocal\?\.node\)/);
  assert.match(inspectorClick, /setLocalVectorEditMode\(selectedLocal\?\.object\?\.id \|\| '', !editing\)/);
  assert.match(viewerSource, /state\.localVectorEditObjectId !== result\.after\.activeLocalObjectId[\s\S]*returnToMoveToolAfterCreation\(\)/);
  assert.match(viewerSource, /case 'selection\.clear':[\s\S]*state\.localVectorEditObjectId[\s\S]*setLocalVectorEditMode\(state\.localVectorEditObjectId, false\)/);
});

test('component nested surfaces and mutations use shared inspector owners', () => {
  assertThemedDeclaration('.design-component-create-property-menu', 'background', '--ui-surface', '#1e1e1e', '#1e1e1e', '#1e1e1e', { darkMenu: true });
  for (const selector of ['.design-component-nested-exposure-dialog', '.design-component-instance-documentation-dialog']) assertThemedDeclaration(selector, 'background', '--ui-surface', '#2c2c2c', '#2c2c2c', '#fff');
  assertThemedDeclaration('.design-component-instance-documentation-header', 'border-bottom', '--ui-border', '#444', '1px solid #444', '1px solid #e6e6e6', { prefix: '1px solid ' });
  assertThemedDeclaration('.design-component-instance-documentation-link-block', 'border-top', '--ui-border', '#444', '1px solid #444', '1px solid #e6e6e6', { prefix: '1px solid ' });
  assertThemedDeclaration('.design-component-instance-documentation-link-block a', 'color', '--ui-link', '#7cc4f8', '#7cc4f8', '#007be5');
  const configuration = functionSource('componentConfigurationPopoverMarkup');
  const createMenu = functionSource('componentCreatePropertyMenuMarkup');
  const createIcon = functionSource('componentCreatePropertyIconMarkup');
  const createProperty = functionSource('createComponentPropertyOnSelection');
  const createDialog = functionSource('componentPropertyCreateDialogMarkup');
  const nestedDialog = functionSource('componentNestedExposureDialogMarkup');
  const nestedMutation = functionSource('setComponentNestedExposure');
  const nestedInstanceGroups = functionSource('componentNestedPropertyGroupsForInstance');
  const nestedInstanceMarkup = functionSource('componentNestedPropertyGroupMarkup');
  const nestedInstanceMutation = functionSource('commitComponentNestedPropertyValue');
  const propertySwitch = functionSource('componentPropSwitchMarkup');
  const nestedHoverSceneNode = functionSource('componentNestedPropertyHoverSceneNode');
  const nestedHoverChrome = functionSource('componentNestedPropertyHoverChromeEntry');
  const nestedHoverState = functionSource('setComponentNestedPropertyHover');
  const nestedHoverTarget = functionSource('componentNestedPropertyHoverFromInspectorTarget');
  const nestedHoverEnter = functionSource('enterComponentNestedPropertyHoverFromInspectorTarget');
  const nestedHoverLeave = functionSource('leaveComponentNestedPropertyHoverFromInspectorTargets');
  const documentationPreview = functionSource('designInstanceDocumentationPreviewMarkup');
  const documentationDialog = functionSource('componentInstanceDocumentationDialogMarkup');
  const picker = functionSource('componentPropertyCreatePickerMarkup');
  const setProperties = functionSource('designComponentSetPropertiesSectionMarkup');
  const renderMenu = functionSource('designMenuPopoverMarkup');

  assert.match(configuration, /role="dialog" aria-label="Component configuration"/);
  assert.match(configuration, /data-design-component-description/);
  assert.match(configuration, /data-design-component-documentation-link/);
  assert.match(configuration, /componentConfigBold/);
  assert.match(configuration, /componentConfigCodeBlock/);
  assert.match(createMenu, /role="menu" aria-label="Create property"/);
  for (const label of ['Variant', 'Text', 'Boolean', 'Instance swap', 'Slot']) {
    assert.match(createMenu, new RegExp(label));
  }
  assert.match(createMenu, /componentCreatePropertyIconMarkup/);
  assert.match(createIcon, /const normalizedType = type === 'BOOL' \? 'BOOLEAN' : type/);
  assert.match(createMenu, /Expose properties from/);
  assert.match(createMenu, /Nested instances/);
  assert.match(createMenu, /expose-nested-component-properties/);
  assert.match(createDialog, /role="dialog" aria-label="Create property"/);
  assert.match(createDialog, /draft\.type === 'NESTED_EXPOSE'/);
  assert.match(nestedDialog, /role="dialog" aria-label="Expose properties from"/);
  assert.match(nestedDialog, /data-component-nested-exposure-candidate/);
  assert.match(nestedMutation, /componentNestedExposureUpdateRecords/);
  assert.match(nestedMutation, /commitComponentInspectorRecords\(nextRecords, checked \? 'expose nested instance properties' : 'hide nested instance properties', operation\)/);
  const recordCommit = functionSource('commitComponentInspectorRecords');
  assert.match(recordCommit, /pushLocalHistorySnapshot\(historyLabel\)/);
  assert.match(recordCommit, /applyInspectorCapturedDocumentEntries\(nextRecords, metadata,[\s\S]*commitInspectorCapturedHistory\(snapshot\)/);
  assert.match(recordCommit, /mirrorNodeMutationBatchToRealtime/);
  assert.match(nestedMutation, /persistLocalScene/);
  assert.match(nestedInstanceGroups, /collectExposedComponentNestedInstances/);
  assert.match(nestedInstanceGroups, /instanceData\.derivedByPath\.get\(pathKey\)/);
  assert.match(nestedInstanceGroups, /instanceData\.overrideByPath\.get\(pathKey\)/);
  assert.match(nestedInstanceMarkup, /data-design-component-nested-toggle/);
  assert.match(nestedInstanceMarkup, /design-component-instance-prop-row design-component-nested-prop-row/);
  assert.match(nestedInstanceMarkup, /componentPropInputMarkup\(propId, value/);
  assert.match(propertySwitch, /design-component-prop-switch/);
  assert.match(propertySwitch, /design-component-prop-switch-visual/);
  assert.match(nestedInstanceMutation, /updateInstanceOverrideEntry/);
  assert.match(nestedInstanceMutation, /upsertComponentPropAssignment/);
  assert.match(nestedHoverSceneNode, /sourceNode\.originInstanceId/);
  assert.match(nestedHoverSceneNode, /guidPathKey\(sourceNode\?\.overridePath \|\| \[\]\)/);
  assert.match(nestedHoverSceneNode, /overridePathKey === hover\.pathKey/);
  assert.match(nestedHoverSceneNode, /sourceNode\.sourceNodeId/);
  assert.match(nestedHoverSceneNode, /sourceNode\.virtualSymbolRoot === true/);
  assert.match(nestedHoverChrome, /kind: 'component-nested-hover'/);
  assert.match(nestedHoverChrome, /FIGMA_COMPONENT_CHROME_COLOR/);
  assert.match(nestedHoverState, /componentNestedPropertyGroupForPath/);
  assert.match(nestedHoverState, /refreshSelectionChromeFast/);
  assert.match(nestedHoverTarget, /data-design-component-nested-group/);
  assert.match(nestedHoverTarget, /data-design-component-nested-source/);
  assert.match(nestedHoverEnter, /componentNestedPropertyHoverFromInspectorTarget\(target\)/);
  assert.match(nestedHoverEnter, /setComponentNestedPropertyHover/);
  assert.match(nestedHoverLeave, /componentNestedPropertyHoverFromInspectorTarget\(relatedTarget\)/);
  assert.match(nestedHoverLeave, /setComponentNestedPropertyHover/);
  assert.match(viewerSource, /addEventListener\('pointerover',[\s\S]*enterComponentNestedPropertyHoverFromInspectorTarget\(event\.target\)/s);
  assert.match(viewerSource, /addEventListener\('pointerout',[\s\S]*leaveComponentNestedPropertyHoverFromInspectorTargets\(event\.target, event\.relatedTarget\)/s);
  assert.match(viewerSource, /addEventListener\('mouseover',[\s\S]*enterComponentNestedPropertyHoverFromInspectorTarget\(event\.target\)/s);
  assert.match(viewerSource, /addEventListener\('mouseout',[\s\S]*leaveComponentNestedPropertyHoverFromInspectorTargets\(event\.target, event\.relatedTarget\)/s);
  assert.match(viewerSource, /addEventListener\('focusin',[\s\S]*enterComponentNestedPropertyHoverFromInspectorTarget\(event\.target\)/s);
  assert.match(viewerSource, /addEventListener\('focusout',[\s\S]*leaveComponentNestedPropertyHoverFromInspectorTargets\(event\.target, event\.relatedTarget\)/s);
  assert.match(viewerSource, /entry\.kind !== 'component-nested-hover'/);
  assert.match(viewerSource, /entry\.kind === 'component-nested-hover'[\s\S]*ctx\.strokeStyle = entry\.strokeColor \|\| CONST\.FIGMA_COMPONENT_CHROME_COLOR/s);
  assert.match(documentationPreview, /data-design-menu-trigger="component-instance-documentation"/);
  assert.match(documentationDialog, /role="dialog"/);
  assert.match(documentationDialog, /Component documentation/);
  assert.match(documentationDialog, /target="_blank"/);
  assert.match(documentationDialog, /design-component-instance-documentation-body--empty-description/);
  assert.match(documentationDialog, /design-component-instance-documentation-link-block/);
  assert.match(documentationDialog, /design-component-instance-documentation-link-favicon/);
  assert.match(createDialog, /data-component-property-create-submit/);
  assert.match(createDialog, /data-component-property-open-picker="default"/);
  assert.match(picker, /aria-label="\$\{preferred \? 'Select instances' : 'Choose instance'\}"/);
  assert.match(picker, /data-component-property-picker-page/);
  assert.match(picker, /data-component-property-picker-symbol/);
  assert.match(createProperty, /normalizeComponentPropertyDraft\(draft, existingDefs\)/);
  assert.match(createProperty, /if \(payload\.invalidReason\)/);
  assert.match(createProperty, /variantProps: \[\.\.\.variantProps, \{ defId: propId, value: payload\.value \}\]/);
  assert.match(setProperties, /const fieldType = componentPropFieldType\(propDef, propDef\?\.defaultValue\)/);
  assert.match(setProperties, /const variantProperty = fieldType === 'VARIANT'/);
  assert.match(setProperties, /designComponentPropValueLabel\(propDef, propDef\?\.defaultValue\)/);
  assert.match(setProperties, /componentCreatePropertyIconMarkup\(fieldType\)/);
  assert.doesNotMatch(setProperties, /No variants/);
  assert.match(createProperty, /commitComponentInspectorRecords\(nextRecords, 'create component property', operation\)/);
  assert.match(createProperty, /persistLocalScene/);
  assert.match(renderMenu, /componentConfigurationPopoverMarkup/);
  assert.match(renderMenu, /state\.componentPropertyCreateDraft[\s\S]*componentPropertyCreateDialogMarkup\(\)[\s\S]*componentCreatePropertyMenuMarkup/s);
  assert.match(viewerCss, /\.design-component-configuration-popover\s*\{/);
  assert.match(viewerCss, /grid-template-rows:\s*40px 32px 122px 40px 83px/);
  assert.match(viewerCss, /\.design-component-create-property-menu\s*\{[^}]*padding:\s*8px 0;[^}]*border-radius:\s*13px;[^}]*background:\s*var\(--ui-surface, #1e1e1e\);/s);
  assert.match(viewerCss, /\.design-component-create-property-menu--nested\s*\{[^}]*grid-template-rows:\s*repeat\(6, 24px\) 7px 24px 24px;/s);
  assert.match(viewerCss, /\.design-component-nested-exposure-dialog\s*\{[^}]*border-radius:\s*13px;[^}]*background:\s*var\(--ui-surface, #2c2c2c\);/s);
  assert.match(viewerCss, /\.design-instance-documentation-preview-row\s*\{[^}]*height:\s*48px;[^}]*padding:\s*0 8px 8px 16px;/s);
  assert.match(viewerCss, /\.design-component-instance-documentation-dialog\s*\{[^}]*border-radius:\s*13px;[^}]*background:\s*var\(--ui-surface, #2c2c2c\);/s);
  assert.match(viewerCss, /\.design-component-instance-documentation-header\s*\{[^}]*height:\s*40px;[^}]*border-bottom:\s*1px solid var\(--ui-border, #444\);/s);
  assert.match(viewerCss, /\.design-component-instance-documentation-body--empty-description\s*\{[^}]*height:\s*129px;[^}]*padding:\s*8px 16px 16px;[^}]*display:\s*block;/s);
  assert.match(viewerCss, /\.design-component-instance-documentation-description-row\s*\{[^}]*height:\s*32px;[^}]*padding-top:\s*8px;/s);
  assert.match(viewerCss, /\.design-component-instance-documentation-link-block\s*\{[^}]*height:\s*65px;[^}]*margin-top:\s*8px;[^}]*padding-top:\s*16px;[^}]*border-top:\s*1px solid var\(--ui-border, #444\);/s);
  assert.match(viewerCss, /\.design-component-instance-documentation-link-block a\s*\{[^}]*height:\s*16px;[^}]*margin-top:\s*16px;[^}]*gap:\s*8px;[^}]*color:\s*var\(--ui-link, #7cc4f8\);/s);
  assert.match(viewerCss, /\.design-component-instance-prop-row\.design-component-prop-row\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\) minmax\(0, 1fr\) 24px;[^}]*column-gap:\s*8px;/s);
  assert.match(viewerCss, /\.design-component-prop-switch\s*\{[^}]*width:\s*32px;[^}]*height:\s*24px;/s);
  assert.match(viewerCss, /\.design-component-prop-switch-visual\s*\{[^}]*width:\s*32px;[^}]*height:\s*16px;[^}]*border-radius:\s*9999px;/s);
  assert.match(viewerCss, /\.design-component-prop-switch-visual::after\s*\{[^}]*width:\s*12px;[^}]*height:\s*8px;[^}]*transform:\s*translateX\(4px\);/s);
  assert.match(viewerCss, /\.design-component-nested-property-group:last-child\s*\{[^}]*padding-bottom:\s*8px;/s);
  assert.match(viewerCss, /\.design-component-property-create-dialog\s*\{[^}]*border-radius:\s*13px;/s);
});

test('component property row actions preserve the live dialog, hover, tooltip, and selection contracts', () => {
  assertThemedDeclaration('.design-component-property-edit-dialog', 'background', '--ui-surface', '#2c2c2c', '#2c2c2c', '#fff');
  const markup = functionSource('designComponentSetPropertiesSectionMarkup');
  const begin = functionSource('beginComponentPropertyEditDialog');
  const dialog = functionSource('componentPropertyEditDialogMarkup');
  const selectVariants = functionSource('selectComponentPropertyVariants');
  const menu = functionSource('designMenuPopoverMarkup');
  const propertyClick = viewerSource.slice(
    viewerSource.indexOf("const componentPropertyEdit = event.target.closest("),
    viewerSource.indexOf("const detachTextVariable = event.target.closest("),
  );

  assert.match(markup, /aria-label="Edit property"[^>]+aria-haspopup="dialog"/);
  assert.match(markup, /data-design-component-property-edit/);
  assert.match(markup, /data-component-property-tooltip="Edit property"/);
  assert.match(markup, /data-component-property-tooltip="Delete property"/);
  assert.doesNotMatch(markup, /aria-label="Edit property"[^>]+data-design-component-property-name-edit/);
  assert.match(begin, /state\.componentPropertyEditDraft =/);
  assert.match(begin, /menuId: 'component-edit-property'/);
  assert.match(begin, /focusComponentPropertyEditName\(\)/);
  assert.match(dialog, /role="dialog" aria-label="Edit \$\{typeLabel\} property"/);
  assert.match(dialog, /data-component-property-edit-name/);
  assert.match(dialog, /data-component-property-select-variants/);
  assert.match(dialog, /Select \$\{matchingIds\.length\}/);
  assert.match(selectVariants, /componentPropertyVariantIdsForValue/);
  assert.match(selectVariants, /setDocumentCommandSelection\(matchingIds, \{ scroll: true, center: false \}\)/);
  assert.match(menu, /componentPropertyEditDialogMarkup\(anchorRect\)/);
  assert.match(propertyClick, /beginComponentPropertyEditDialog/);
  assert.match(viewerCss, /\.design-component-set-properties-section \.design-component-prop-row:hover,[\s\S]*?background:\s*transparent;/);
  assert.match(viewerCss, /\.design-component-prop-actions\s*\{[^}]*width:\s*52px;[^}]*gap:\s*4px;/s);
  assert.match(viewerCss, /\.design-component-prop-name\s*\{[^}]*flex:\s*0 0 auto;/s);
  assert.match(viewerCss, /\.design-component-prop-value\s*\{[^}]*flex:\s*0 1 auto;/s);
  assert.match(viewerCss, /\.design-component-prop-action\s*\{[^}]*background:\s*transparent;[^}]*display:\s*grid;/s);
  assert.match(viewerCss, /\.design-component-prop-action\[data-component-property-tooltip\]::before/);
  assert.match(viewerCss, /\.design-component-property-edit-dialog\s*\{[^}]*border-radius:\s*13px;[^}]*background:\s*var\(--ui-surface, #2c2c2c\);/s);
  assert.match(viewerCss, /\.design-component-property-edit-name-row\s*\{[^}]*grid-template-columns:\s*136px 136px;/s);
});

test('instance component properties reuse the typed variable picker across outer and nested rows', () => {
  const instanceProperties = functionSource('designInstancePropertiesSectionMarkup');
  const nestedProperties = functionSource('componentNestedPropertyGroupMarkup');
  const action = functionSource('componentPropertyVariableActionMarkup');
  const target = functionSource('componentPropertyVariableTargetForNode');
  const menu = functionSource('designMenuPopoverMarkup');
  const apply = functionSource('applyComponentPropertyVariable');
  const detach = functionSource('detachSelectedComponentPropertyVariableBinding');
  const creation = functionSource('completeVariablesManagerPendingBinding');

  assert.match(instanceProperties, /componentPropertyVariableActionMarkup\(key, propDef, value\)/);
  assert.match(nestedProperties, /componentPropertyVariableActionMarkup\(propId, propDef, value, \{[\s\S]*?nestedPathKey: group\.pathKey/);
  assert.match(action, /String\(propertyType \|\| ''\)\.toUpperCase\(\) === 'VARIANT'[\s\S]*?'Apply variable'/);
  assert.match(action, /`Apply variable\/property to \$\{propName\}`/);
  assert.match(action, /aria-haspopup="dialog"/);
  assert.match(action, /data-design-menu-source="component-property-variable"/);
  assert.match(target, /componentNestedPropertyGroupForPath\(node, context\.nestedPathKey\)/);
  assert.match(target, /componentPropStateForInstanceNode\(node\)/);
  assert.match(menu, /componentPropertyVariableContextFromMenuId/);
  assert.match(menu, /bindingTarget: bindingTarget|bindingTarget,/);
  assert.match(menu, /verticalEdgeInset: 16/);
  assert.match(menu, /emptyMessage: 'No variables available'/);
  assert.match(apply, /variableResolvedType\(variable\) !== expectedType/);
  assert.match(apply, /componentPropertyValueWithVariableBinding/);
  assert.match(apply, /apply nested component property variable/);
  assert.match(detach, /componentPropertyValueWithoutVariableBinding/);
  assert.match(creation, /apply-component-property-variable/);
  assert.match(viewerSource, /data-design-component-property-variable-id/);
  assert.match(viewerSource, /data-design-component-property-variable-detach/);
  assert.match(viewerCss, /\.design-component-instance-prop-variable-button\s*\{[^}]*opacity:\s*0;[^}]*visibility:\s*hidden;[^}]*pointer-events:\s*none;/s);
  assert.match(viewerCss, /\.design-component-instance-prop-row:hover > \.design-component-instance-prop-variable-button,[\s\S]*?pointer-events:\s*auto;/);
});

test('variant component configuration switches between selected variant and component set owners', () => {
  assertThemedDeclaration('.design-component-configuration-target-shell', 'border-bottom', '--ui-border', '#444', '1px solid #444', '1px solid #e6e6e6', { prefix: '1px solid ' });
  const context = functionSource('componentConfigurationVariantContext');
  const target = functionSource('componentConfigurationTargetNode');
  const popover = functionSource('componentConfigurationPopoverMarkup');
  const fieldCommit = functionSource('commitComponentConfigurationField');
  const descriptionCommit = functionSource('commitComponentConfigurationDescription');
  const flyoutClick = viewerSource.slice(
    viewerSource.indexOf("const componentConfigurationTarget = event.target.closest("),
    viewerSource.indexOf("const componentFormat = event.target.closest("),
  );

  assert.match(context, /return \{ variant: node, componentSet \}/);
  assert.match(target, /state\.designComponentConfigurationTarget === 'component-set'/);
  assert.match(popover, /const height = variantContext \? 358 : 317/);
  assert.match(popover, /role="tablist" aria-orientation="horizontal"/);
  assert.match(popover, /\['component-set', 'Component set'\]/);
  assert.match(popover, /\['selected-variant', 'Selected variant'\]/);
  assert.match(popover, /data-design-component-configuration-target/);
  assert.match(fieldCommit, /componentConfigurationTargetNode\(\)/);
  assert.match(descriptionCommit, /componentConfigurationTargetNode\(\)/);
  assert.match(flyoutClick, /renderDesignFlyouts\(\)/);
  assert.match(flyoutClick, /focusComponentConfigurationEditor\(\)/);
  assert.doesNotMatch(flyoutClick, /renderCanvas\(/);
  assert.match(viewerCss, /\.design-component-configuration-popover--variant\s*\{[^}]*grid-template-rows:\s*40px 41px 32px 122px 40px 83px;/s);
  assert.match(viewerCss, /\.design-component-configuration-target-shell\s*\{[^}]*padding:\s*8px;[^}]*border-bottom:\s*1px solid var\(--ui-border, #444\);/s);
  assert.match(viewerCss, /\.design-component-configuration-target-tabs\s*\{[^}]*gap:\s*4px;/s);
});

test('component Properties actions share the set menu and no-center selection owner', () => {
  const properties = functionSource('designComponentPropertiesSectionMarkup');
  const componentClick = viewerSource.slice(
    viewerSource.indexOf("const componentAction = event.target.closest("),
    viewerSource.indexOf("const booleanAction = event.target.closest("),
  );

  assert.match(properties, /title="Select component"[^>]+aria-label="Select component"[^>]+data-design-action="select-component-set"/);
  assert.match(properties, /title="Create property"[^>]+aria-haspopup="menu"[^>]+data-design-menu-trigger="component-create-property"/);
  assert.match(properties, /aria-expanded="\$\{designMenuIsOpen\('component-create-property'\) \? 'true' : 'false'\}"/);
  assert.match(componentClick, /action === 'select-component-set'/);
  assert.match(componentClick, /isVariantNode\(node\)[\s\S]*nodeById\.get\(node\.parentId\)/);
  assert.match(componentClick, /isComponentSetNode\(componentSet\)[\s\S]*navigateSelection\(componentSet\.id, \{ center: false \}\)/);
});

test('first-section More actions preserves generic Layers ownership and uses compact variant and Text action menus', () => {
  const items = functionSource('inspectorSelectionActionMenuItems');
  const open = functionSource('openInspectorSelectionActionsMenu');
  const close = functionSource('closeContextMenu');
  const inspectorClick = viewerSource.slice(
    viewerSource.indexOf("const selectMatchingLayers = event.target.closest("),
    viewerSource.indexOf("const componentAction = event.target.closest("),
  );
  for (const route of ['generic', 'text', 'vector', 'local-vector', 'freeform-frame', 'auto-layout-frame', 'local-frame', 'local-primitive', 'mixed-text']) {
    const markup = renderRouteHeader(route);
    const buttons = markup.match(/<button[^>]*title="More actions"[^>]*>/g) ?? [];
    assert.equal(buttons.length, 1, route);
    assert.match(buttons[0], /aria-haspopup="menu" aria-expanded="false"[^>]*data-design-action="open-selection-actions"/);
  }
  assert.match(viewerSource, /action === 'open-selection-actions'\) return openInspectorSelectionActionsMenu\(anchor\)/);
  assert.match(mixedTextSource, /title="More actions"[^>]+data-design-action="open-selection-actions"/);
  assert.match(items, /if \(isVariantNode\(node\)\)/);
  assert.match(items, /if \(!isTextDesignSelection\(node\)\) \{\s*return null;/s);
  assert.match(items, /action: 'flatten-selection'/);
  assert.match(items, /label: 'Flatten'/);
  assert.match(items, /icon: 'flatten'/);
  assert.match(items, /disabled: false/);
  assert.match(items, /label: 'Create component'/);
  assert.match(items, /label: 'Use as mask'/);
  assert.match(items, /const booleanCreationAvailable = canCreateBooleanOperation\('UNION'\)/);
  assert.match(items, /label: 'Union'/);
  assert.match(items, /label: 'Subtract'/);
  assert.match(items, /label: 'Intersect'/);
  assert.match(items, /label: 'Exclude'/);
  assert.match(items, /disabled: !booleanCreationAvailable/);
  assert.match(items, /label: 'Edit object'/);
  const iconMenu = renderContextMenuRoot([{ action: 'flatten-selection', label: 'Flatten', icon: 'flatten' }], { surfaceClass: 'context-menu--inspector-selection-actions' });
  assert.match(iconMenu, /context-menu--inspector-selection-actions/);
  assert.match(iconMenu, /class="context-menu-item-icon"[^>]*><svg/);
  assert.match(open, /currentLayerSelectionId\(layerTree\)/);
  assert.match(open, /inspectorSelectionActionMenuItems\(selected\)/);
  assert.match(open, /layerContextMenuItemsForTreeNode\(layerNode, layerTree\)/);
  assert.match(open, /layerContextMenuItems\(selected\)/);
  assert.match(open, /triggerRect\.right - compactMenuWidth/);
  assert.match(open, /textInspectorSpecific \? 203\.84375 : 141\.984375/);
  assert.match(open, /textInspectorSpecific \? 'context-menu--inspector-text-actions' : 'context-menu--inspector-selection-actions'/);
  assert.match(open, /edgeInset: inspectorSpecific \? 8 : undefined/);
  assert.match(open, /returnFocusElement: inspectorSpecific \? null : trigger/);
  assert.match(open, /returnFocusTarget: inspectorSpecific \? 'canvas-application' : ''/);
  assert.match(open, /expandedTriggerElement: trigger/);
  assert.doesNotMatch(open, /trigger\.setAttribute\('aria-expanded'/);
  assert.match(close, /closeSidebarPageMenu\(options\.restoreFocus === true\)/);
  assert.match(close, /contextMenuUi\.close\(options\)/);
  assert.doesNotMatch(close, /innerHTML|querySelectorAll|classList|requestAnimationFrame/);
  assert.match(inspectorClick, /event\.stopPropagation\(\)/);
  assert.match(inspectorClick, /openInspectorSelectionActionsMenu\(selectionActions\)/);
  assert.match(viewerCss, /\.context-menu\.context-menu--inspector-selection-actions\s*\{[^}]*min-width:\s*141\.984375px;[^}]*width:\s*141\.984375px;[^}]*max-width:\s*141\.984375px;[^}]*padding:\s*0;[^}]*font-weight:\s*450;/s);
  assert.match(viewerCss, /context-menu--inspector-selection-actions button\s*\{[^}]*box-sizing:\s*border-box;[^}]*padding:\s*0 8px;/s);
  assert.match(viewerCss, /context-menu--inspector-selection-actions button:hover \.context-menu-item-row,[^{]+\{[^}]*background:\s*#0c8ce9;/s);
  assert.match(viewerCss, /context-menu--inspector-selection-actions \.context-menu-item-icon\s*\{[^}]*width:\s*24px;[^}]*height:\s*24px;[^}]*margin:\s*-4px 4px -4px 0;/s);
  assert.match(viewerCss, /context-menu--inspector-selection-actions \.context-menu-item-right\s*\{[^}]*padding-left:\s*16px;/s);
  assert.match(viewerCss, /\.context-menu\.context-menu--inspector-text-actions\s*\{[^}]*min-width:\s*203\.84375px;[^}]*width:\s*203\.84375px;[^}]*max-width:\s*203\.84375px;[^}]*padding:\s*8px 0;[^}]*font-weight:\s*450;/s);
});

test('Current variant uses the shared Figma-style popup and inline rename lifecycle', () => {
  assertThemedDeclaration('.design-current-variant-row .design-component-prop-button--editable', 'color', '--ui-neutral-channel', '255, 255, 255', 'rgba(255, 255, 255, 0.7)', 'rgba(0, 0, 0, 0.7)', { prefix: 'rgba(', suffix: ', 0.7)' });
  for (const selector of ['.design-component-variant-value-label', '.design-component-variant-value-caret']) assertThemedDeclaration(selector, 'background', '--ui-surface', '#2c2c2c', '#2c2c2c', '#fff');
  const description = functionSource('designComponentDescriptionPreviewMarkup');
  const setter = functionSource('setComponentVariantPropertyValue');
  const fastMutation = functionSource('syncSelectedNodeFast');
  const componentRegistry = functionSource('buildComponentBrowserEntries');
  const menu = functionSource('designComponentVariantValueMenuMarkup');
  const menuWidth = functionSource('componentVariantValueMenuWidth');
  const menuFocus = functionSource('setComponentVariantValueMenuFocus');
  const selectMenu = functionSource('designSelectMenuPopoverMarkup');

  assert.match(viewerSource, /function componentVariantValueMenuId\(propId, nestedPathKey = ''\)/);
  assert.match(description, /node\?\.componentDescription \|\| node\?\.symbolDescription/);
  assert.match(description, /design-component-description-preview/);
  assert.match(viewerSource, /className: 'design-component-variant-menu'/);
  assert.match(viewerSource, /dividerHeight: 17/);
  assert.match(viewerSource, /placement: 'active-option-right'/);
  assert.match(viewerSource, /checkIcon: 'checkMenu'/);
  assert.match(menu, /buildComponentVariantValueMenuOptions\(/);
  assert.match(menu, /const currentValueVariantCount = targetSet/);
  assert.match(menu, /authoringAction: currentValueVariantCount === 1 \? 'rename' : 'add'/);
  assert.match(menu, /top: anchorRect\.top \+ Math\.max\(\(Number\(anchorRect\.height\) - 24\) \/ 2, 0\)/);
  assert.match(menu, /width: componentVariantValueMenuWidth\(menuOptions\)/);
  assert.match(menu, /rovingFocus: true/);
  assert.match(menu, /containerFocus: true/);
  assert.match(menuWidth, /measureContext\.measureText\(label\)\.width/);
  assert.match(menuWidth, /maximumLabelWidth \+ 50/);
  assert.match(menuFocus, /aria-activedescendant/);
  assert.match(menuFocus, /is-menu-focused/);
  assert.match(selectMenu, /options\.containerFocus === true \? ' tabindex="0"' : ''/);
  assert.match(viewerSource, /menuOption\.dataset\.designAction === 'rename-component-variant-value'[\s\S]*beginComponentVariantValueEdit\(menuOption\.dataset\.designProperty \|\| ''\)/);
  assert.match(viewerSource, /menuOption\.dataset\.designAction === 'add-component-variant-value'[\s\S]*beginComponentVariantValueEdit\(menuOption\.dataset\.designProperty \|\| '', \{ seedValue: 'New value' \}\)/);
  assert.match(viewerSource, /menuOption\.dataset\.designAction === 'add-component-variant-value'/);
  assert.match(viewerSource, /const componentVariantMenu = event\.target\.closest\('\.design-component-variant-menu'\)/);
  assert.match(viewerSource, /\['ArrowDown', 'ArrowUp', 'Home', 'End'\]\.includes\(event\.key\)/);
  assert.match(viewerSource, /focusComponentVariantValueControl\([\s\S]*menuContext\.propId,[\s\S]*menuContext\.nestedPathKey,/);
  assert.match(viewerSource, /data-design-component-variant-value-input/);
  assert.doesNotMatch(viewerSource, /<select data-design-component-prop="\$\{escapeHtml\(propId\)\}" data-design-component-type="VARIANT"/);
  assert.match(viewerCss, /\.design-component-prop-row\.design-current-variant-row \.design-form-field\s*\{[^}]*width:\s*92px;[^}]*flex:\s*0 0 92px;/s);
  assert.match(viewerCss, /\.design-component-prop-row\.design-current-variant-row\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*100px 100px 24px;[^}]*gap:\s*0;/s);
  assert.match(viewerCss, /\.design-component-description-preview\s*\{[^}]*height:\s*28px;[^}]*padding:\s*4px 16px 8px;/s);
  assert.match(viewerCss, /\.design-component-description-preview \+ \.design-current-variant-section\s*\{[^}]*margin-top:\s*0;/s);
  assert.match(viewerCss, /\.design-current-variant-row \.design-component-prop-button--editable\s*\{[^}]*color:\s*rgba\(var\(--ui-neutral-channel, 255, 255, 255\), 0\.7\);[^}]*letter-spacing:\s*0\.05504px;[^}]*cursor:\s*default;[^}]*overflow:\s*hidden;/s);
  assert.match(viewerCss, /\.design-component-variant-value-control\s*\{[^}]*height:\s*32px;[^}]*min-height:\s*32px;[^}]*padding:\s*0;[^}]*border-radius:\s*0;[^}]*background:\s*transparent;[^}]*letter-spacing:\s*0\.05504px;/s);
  assert.match(viewerCss, /\.design-component-variant-value-label\s*\{[^}]*height:\s*24px;[^}]*padding-left:\s*7px;[^}]*background:\s*var\(--ui-surface, #2c2c2c\);[^}]*border-radius:\s*5px 0 0 5px;[^}]*overflow:\s*clip;/s);
  assert.match(viewerCss, /\.design-component-variant-value-caret\s*\{[^}]*width:\s*24px;[^}]*height:\s*24px;[^}]*background:\s*var\(--ui-surface, #2c2c2c\);[^}]*border-radius:\s*0 5px 5px 0;[^}]*cursor:\s*default;/s);
  assert.match(viewerCss, /\.design-component-variant-menu\.design-select-menu-popover\s*\{[^}]*height:\s*auto;[^}]*padding:\s*0 8px;[^}]*border-radius:\s*13px;/s);
  assert.match(viewerCss, /\.design-component-variant-menu \.design-select-menu-option\.is-menu-focused\s*\{[^}]*background:\s*#0c8ce9;/s);
  assert.match(viewerCss, /\.design-component-variant-value-input\s*\{[^}]*border:\s*1px solid #0c8ce9;[^}]*outline:\s*0;/s);
  assert.match(viewerCss, /\.design-component-variant-value-control:hover > \.design-component-variant-value-label,[\s\S]*?\.design-component-variant-value-control\[aria-expanded="true"\] > \.design-component-variant-value-caret\s*\{[^}]*background:\s*var\(--figma-panel-surface-hover\);/s);
  assert.match(setter, /if \(nextNode && nextNode !== selected\) \{\s*renderSidebarPanel\(\);/s);
  assert.match(setter, /renderInspectorForDiscreteLiveMutation\(\);[\s\S]*renderDesignFlyouts\(\);/);
  assert.match(fastMutation, /nodeMutationNeedsComponentRefresh\(previousNode, entry\.node\)/);
  assert.match(fastMutation, /!hasLocalEntries && !rebuildComponents/);
  assert.match(fastMutation, /buildComponentBrowserEntries\(\{ reason: 'interactive-node-mutation' \}\)/);
  assert.match(componentRegistry, /componentRegistryBuilds \+= 1/);
  assert.match(componentRegistry, /componentRegistryLastBuildMs = roundMetric/);
  assert.match(componentRegistry, /componentRegistryLastBuildReason = String\(options\.reason \|\| 'bootstrap'\)/);
});

test('Convert to slot owns the Figma dialog, nested instance picker, and persistent mutation path', () => {
  const dialog = functionSource('convertToSlotDialogMarkup');
  const flyoutHandlers = viewerSource.slice(viewerSource.indexOf("el.designFlyoutRoot?.addEventListener('click'"));

  assert.match(dialog, /role="dialog" aria-label="Create property"/);
  assert.match(dialog, /grid-template-rows|design-convert-slot-scroll/);
  for (const label of ['Name', 'Description', 'Minimum layers', 'Maximum layers', 'Only allow preferred instances', 'By default, display empty slot', "By default, fill items on slot's counter axis", 'Preferred instances']) {
    assert.match(dialog, new RegExp(label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
  assert.match(dialog, /data-design-convert-slot-step="1"/);
  assert.match(dialog, /data-design-convert-slot-format/);
  assert.match(dialog, /role="dialog" aria-label="Select instances"/);
  assert.match(dialog, /data-design-slot-preferred-search/);
  assert.match(dialog, /role="combobox" aria-label="Swap instance"/);
  assert.match(dialog, /data-design-action="create-slot-property"/);
  assert.match(flyoutHandlers, /historyLabel: 'create slot property'/);
  assert.match(flyoutHandlers, /preserveCurrentCanvasOnPendingRaster: true/);
  assert.match(flyoutHandlers, /designConvertSlotPreferredOpen = false/);
  assert.match(viewerCss, /\.design-convert-slot-dialog\s*\{[^}]*grid-template-rows:\s*40px 528px;[^}]*border-radius:\s*13px;/s);
  assert.match(viewerCss, /\.design-convert-slot-form\s*\{[^}]*height:\s*570px;[^}]*grid-template-rows:\s*48px 8px 179px 8px 229px 12px 40px 46px;/s);
  assert.match(viewerCss, /\.design-slot-preferred-dialog\s*\{[^}]*border-radius:\s*13px;/s);
});

test('shared sections can place summary actions inside one semantic toggle owner', () => {
  const section = functionSource('designSectionMarkup');

  assert.match(section, /headerActionsInsideToggle/);
  assert.match(section, /semanticHeading/);
  assert.match(section, /headingTag/);
  assert.match(section, /options\.fixedOpen === true/);
  assert.doesNotMatch(section, /design-section-caret-button/);
});

test('shared select menus expose checked state for radio and checkbox menu items', () => {
  const option = functionSource('designSelectMenuOptionMarkup');

  assert.match(option, /optionRole === 'menuitemradio'/);
  assert.match(option, /optionRole === 'menuitemcheckbox'/);
  assert.match(option, /aria-checked/);
});

test('Export settings persist through the captured document-node mutation owner', () => {
  const h=createInspectorExportNativeTestHarness();assert.equal(h.store.getState().command(h.token,{kind:'field',index:0,field:'suffix',value:'-saved'}),true);
  assert.equal(h.env.nodeById.get('rect').exportSettings[0].suffix,'-saved');assert.equal(h.env.localHistory.undo.length,1);assert.equal(h.events.filter(event=>event[0]==='persist').length,1);
  assert.ok(h.events.filter(event=>event[0]==='nodes').every(event=>event[3]===true));assert.equal(h.env.documentContentRevision,0);assert.deepEqual(h.errors,[]);
});

test('Advanced Export uses Figma Basic resampling and an explicit close owner', () => {
  const h=createInspectorExportNativeTestHarness();assert.equal(h.store.getState().command(h.token,{kind:'resampling',index:0,value:'Basic'}),true);
  const markup=renderInspectorExportMenus(h.store,{kind:'advanced',index:0});assert.match(markup,/data-design-export-advanced-close/);assert.match(markup,/role="combobox"[^>]*aria-label="Image resampling"/);assert.match(markup,/>Basic</);
  assert.equal(h.env.nodeById.get('rect').exportSettings[0].imageResampling,'Basic');assert.equal(h.store.getState().togglePreview(h.token),true);assert.ok(h.store.getState().snapshot.preview.width<=210);assert.ok(h.store.getState().snapshot.preview.height<=210);
  assert.match(viewerSource,/String\(setting\?\.imageResampling \|\| ''\) === 'Fast' \? 'Basic'/);assert.doesNotMatch(viewerSource,/exportAdvancedClose|createExportSectionRenderer/);
});


function componentCreateHarness(selection = ['a', 'b']) {
  const original = [
    { id: 'a', name: 'Rectangle 1', type: 'RECTANGLE', parentId: 'page', pageId: 'page', x: -369, y: -216, width: 300, height: 220, fills: [{ type: 'SOLID', opacity: 0.4, color: '#123456' }], rotation: 0 },
    { id: 'b', name: 'Rectangle 2', type: 'RECTANGLE', parentId: 'page', pageId: 'page', x: -225, y: -355, width: 300, height: 52, fills: [], strokes: [{ type: 'SOLID', color: '#abcdef' }], rotation: 0 },
    { id: 'other', name: 'Other', type: 'RECTANGLE', parentId: 'page', pageId: 'page', x: 20, y: 30, width: 40, height: 50, fills: [] },
  ];
  const records = new Map(original.map(node => [node.id, structuredClone(node)]));
  const children = new Map([['page', ['a', 'b', 'other']]]);
  const histories = [];
  const batches = [];
  const allNodes = [...records.values()];
  const expanded = new Set(['component-1']);
  const disclosureCalls = [];
  let selected = [...selection];
  let serial = 0;
  const dependencies = {
    nodeById: records,
    nodes: allNodes,
    childrenById: children,
    pageById: new Map([['page', { id: 'page' }]]),
    state: { pageId: 'page' },
    layersUi: { changeLayerDisclosure(change) { assert.equal(change.pageId, 'page'); disclosureCalls.push(structuredClone(change)); for(const id of change.add || []) expanded.add(id); for(const id of change.remove || []) expanded.delete(id); } },
    currentPage: () => ({ id: 'page' }),
    cloneNodeRecord: structuredClone,
    createLocalNodeId: () => `component-${++serial}`,
    defaultPaintForType: type => ({ type, color: 'rgba(255,255,255,1)', opacity: 1, visible: true, blendMode: 'NORMAL' }),
    selectedDocumentCommandIds: () => [...selected],
    setDocumentCommandSelection: ids => { selected = [...ids]; },
    documentNodeCommandEligible: node => !!node && node.id !== 'page',
    isComponentMasterNode: node => node?.type === 'SYMBOL',
    isComponentInstanceNode: node => node?.type === 'INSTANCE',
    isComponentSetNode: node => node?.kind === 'COMPONENT_SET',
    isVariantNode: node => node?.kind === 'VARIANT',
    documentSelectionCanWrapInSection: () => true,
    pushLocalHistorySnapshot: (label, options) => histories.push({ label, options, nodes: structuredClone([...records.values()]), selected: [...selected] }),
    withLocalHistorySuppressed: fn => fn(),
    withRealtimeNodeMirrorSuppressed: fn => fn(),
    syncNodeRecord: (id, node) => records.set(id, structuredClone(node)),
    addNodeToPageIndex: node => allNodes.push(node),
    normalizeSiblingOrder: () => {},
    resizeNodeToFitChildren: node => {
      const members = (children.get(node.id) || []).map(id => records.get(id));
      const x = Math.min(...members.map(n => n.x)), y = Math.min(...members.map(n => n.y));
      return { ...node, x, y, width: Math.max(...members.map(n => n.x + n.width)) - x, height: Math.max(...members.map(n => n.y + n.height)) - y };
    },
    mirrorNodeMutationBatchToRealtime: (entries, previous) => batches.push({ entries: structuredClone(entries), previous: structuredClone(previous) }),
    documentRecordsEquivalent: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    autoLayoutInfo: () => null,
    syncSceneMetadata: () => {},
    clearDerivedNodeCaches: () => {},
    buildComponentBrowserEntries: () => {},
    persistLocalScene: () => {},
    structuralMutationFinalize: id => { selected = [id]; },
    flashToolHint: () => {},
    planDocumentGroupSelection,
    groupSelectionWrapperMemberIds,
    roundMetric: value => value,
  };
  const contextStart = viewerSource.indexOf("} else if (contextAction === 'create-component') {");
  const contextEnd = viewerSource.indexOf("} else if (contextAction === 'create-component-instance')", contextStart);
  assert.ok(contextStart >= 0 && contextEnd > contextStart);
  const contextBody = viewerSource.slice(contextStart, contextEnd).split("'create-component') {")[1];
  const ownerSource = ['nextDocumentNodeName', 'documentCommandRootIdsForSelection', 'canCreateComponentFromNode', 'wrapNodeSelection', 'componentNodeSelection', 'wrapMultipleNodeSelection', 'createComponentSelectionCommand'].map(functionSource).join('\n');
  const api = new Function(...Object.keys(dependencies), `let sceneGraphView = null;\n${ownerSource}\nreturn { create: createComponentSelectionCommand, context: function(id) { ${contextBody} } };`)(...Object.values(dependencies));
  return { ...api, original, records, children, histories, batches, expanded, disclosureCalls, selection: () => selected };
}

test('Create component from a selected context target wraps every selected peer once', () => {
  const h = componentCreateHarness();
  h.context('b');
  const component = [...h.records.values()].find(node => node.type === 'SYMBOL');
  assert.equal(h.records.size, 4);
  assert.equal(component.name, 'Component 1');
  assert.deepEqual({ x: component.x, y: component.y, width: component.width, height: component.height }, { x: -369, y: -355, width: 444, height: 359 });
  assert.deepEqual(new Set(h.children.get(component.id)), new Set(['a', 'b']));
  for (const id of ['a', 'b']) {
    assert.deepEqual(h.records.get(id), { ...h.original.find(n => n.id === id), parentId: component.id });
  }
  assert.deepEqual(h.records.get('other'), h.original[2]);
  assert.equal(h.histories.length, 1);
  assert.equal(h.histories[0].options.historyDomain, 'layers-structure');
  assert.equal(h.batches.length, 1);
  assert.deepEqual(new Set(h.batches[0].entries.map(entry => entry.nodeId)), new Set(['a', 'b', component.id]));
  assert.equal(h.batches[0].previous.get(component.id), null);
  assert.deepEqual(h.selection(), [component.id]);
  assert.equal(h.expanded.has(component.id), false);
  assert.ok(h.disclosureCalls.some(change => change.pageId === 'page' && change.remove?.includes(component.id)), 'new component collapses through the separate UI owner');
});

test('Create component targets an unselected context row without capturing the old selection', () => {
  const h = componentCreateHarness();
  h.context('other');
  const component = [...h.records.values()].find(node => node.type === 'SYMBOL');
  assert.equal(component.name, 'Other');
  assert.deepEqual(h.children.get(component.id), ['other']);
  assert.deepEqual(h.records.get('a'), h.original[0]);
  assert.deepEqual(h.records.get('b'), h.original[1]);
  assert.deepEqual(h.histories[0].selected, ['other']);
  assert.equal(h.histories.length, 1);
});

test('single and multiple component creation preserve transparent content with an editable hidden white fill', () => {
  for (const selected of [['a'], ['a', 'b']]) {
    const h = componentCreateHarness(selected);
    assert.equal(h.create(), true);
    const component = [...h.records.values()].find(node => node.type === 'SYMBOL');
    assert.deepEqual(component.fills, [{ type: 'SOLID', color: 'rgba(255,255,255,1)', opacity: 1, visible: false, blendMode: 'NORMAL' }]);
    assert.equal(component.clipsContent, false);
    assert.deepEqual(component.strokes, []);
    assert.deepEqual(component.effects, []);
    for (const id of selected) assert.deepEqual(h.records.get(id).fills, h.original.find(n => n.id === id).fills);
  }
});
