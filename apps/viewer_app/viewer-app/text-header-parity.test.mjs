import { renderRouteHeader } from './react-chrome-test-support.mjs';
import { renderContextMenuRoot, shouldRestoreContextActionFocus, handleEditorContextMenuKeydown, contextMenuRovingKey } from './context-menu-test-support.mjs';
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

test('ordinary and variant Text keep content editing on canvas while bound variables retain their field', () => {
  assert.match(functionSource('designTextSectionMarkup'), /selectionHeaderSlotMarkup\(node\)/);
  for (const variant of [false, true]) {
    const markup = renderRouteHeader('text', { variantOwned: () => variant });
    assert.doesNotMatch(markup, /data-design-input="text-content"|design-text-content-row|Apply variable\/property/);
    const bound = renderRouteHeader('text', { variantOwned: () => variant, textVariable: () => ({ name: 'Label <1>' }) });
    assert.match(bound, /class="design-component-prop-row design-text-content-row"/);
    assert.match(bound, /class="design-label design-text-content-label">Content<\/span>/);
    assert.match(bound, /class="design-text-bound-variable"[^>]+data-design-menu-trigger="text-variable"/);
    assert.match(bound, /class="design-text-bound-variable-icon"[^>]*><svg/);
    assert.match(bound, /class="design-text-bound-variable-label"[^>]*>Label &lt;1&gt;<\/span>/);
    assert.match(bound, /title="Detach variable"[^>]*data-design-action="detach-text-variable"><svg/);
    assert.doesNotMatch(bound, /title="Apply variable"|data-design-input="text-content"/);
    assert.ok(bound.indexOf('More actions') < bound.indexOf('class="design-text-bound-variable"'));
  }
});

test('Text header exposes the right controls for ordinary, variant and multi-edit selections', () => {
  const ordinary = renderRouteHeader('text');
  assert.match(ordinary, /<h1 class="design-section-heading">/);
  assert.match(ordinary, /Select matching layers[\s\S]*Create link[\s\S]*title="Apply variable"[\s\S]*More actions/);
  assert.doesNotMatch(ordinary, /toggle-component-variant-multi-edit/);
  const variant = renderRouteHeader('text', { variantOwned: () => true, textLink: () => true });
  assert.match(variant, /title="Multi-edit variants"[^>]*role="checkbox" aria-checked="false"[^>]*data-design-action="toggle-component-variant-multi-edit"/);
  assert.match(variant, /Select matching layers[\s\S]*title="Create link"[^>]*role="checkbox" aria-checked="true"/);
  assert.doesNotMatch(variant, /title="Apply variable"/);
  const active = renderRouteHeader('text', { variantOwned: () => true, multiEdit: () => true });
  assert.match(active, /title="Stop multi-editing"[^>]*aria-checked="true"/);
  assert.doesNotMatch(active, /Select matching layers/);
  assert.match(viewerCss, /design-text-header-section \.design-section-heading\s*\{[^}]*width:\s*108px;[^}]*font-size:\s*13px;[^}]*line-height:\s*22px;/s);
  assert.match(viewerCss, /design-text-header-section \.design-text-header-actions > button\s*\{[^}]*border-radius:\s*5px;[^}]*color:\s*var\(--ui-text, #ffffff\);/s);
  assert.match(viewerCss, /design-text-header-section \.design-text-header-actions > button svg\s*\{[^}]*width:\s*24px;[^}]*height:\s*24px;/s);
  assert.match(viewerCss, /\.design-text-header-section,[\s\S]*?\.design-vector-header-section\s*\{[^}]*margin-top:\s*0;/s);
  assert.match(viewerCss, /design-text-header-section \.design-text-content-row\s*\{[^}]*height:\s*62px;[^}]*grid-template-rows:\s*16px 24px;[^}]*row-gap:\s*2px;/s);
  assert.match(viewerCss, /design-text-header-section \.design-text-content-label\s*\{[^}]*grid-column:\s*1 \/ -1;[^}]*height:\s*16px;[^}]*font:\s*400 11px\/16px Inter/si);
  assert.match(viewerCss, /\.design-text-bound-variable\s*\{[^}]*width:\s*184px;[^}]*height:\s*24px;[^}]*border:\s*1px solid var\(--ui-border, #444444\);[^}]*background:\s*var\(--ui-surface, #2c2c2c\);/s);
  assert.match(viewerCss, /\.design-text-bound-variable-icon svg\s*\{[^}]*width:\s*24px;[^}]*height:\s*24px;/s);
  assert.match(viewerCss, /\.design-text-bound-variable-label-frame\s*\{[^}]*min-width:\s*0;[^}]*overflow:\s*hidden;/s);
  assert.match(viewerCss, /\.design-text-bound-variable-label\s*\{[^}]*width:\s*max-content;[^}]*text-overflow:\s*ellipsis;/s);
});

test('Text More actions mirrors the live eight-command menu, roving focus, and edit owner', () => {
  const items = functionSource('inspectorSelectionActionMenuItems');
  const open = functionSource('openInspectorSelectionActionsMenu');
  const click = functionSource('executeRootContextMenuCommand');
  const renderItem = renderContextMenuRoot([
    { action: 'edit-inspector-object', label: 'Edit object', ariaKeyshortcuts: 'Enter' },
  ], { surfaceClass: 'context-menu--inspector-text-actions' });

  const labels = [
    'Create component',
    'Use as mask',
    'Union',
    'Subtract',
    'Intersect',
    'Exclude',
    'Flatten',
    'Edit object',
  ];
  let previousIndex = -1;
  labels.forEach((label) => {
    const nextIndex = items.indexOf(`label: '${label}'`, previousIndex + 1);
    assert.ok(nextIndex > previousIndex, `${label} must preserve the live order`);
    previousIndex = nextIndex;
  });
  assert.equal((items.match(/\{ type: 'divider' \}/g) || []).length, 3);
  assert.match(items, /ariaKeyshortcuts: 'Option\+Command\+K'/);
  assert.match(items, /ariaKeyshortcuts: 'Control\+Command\+M'/);
  assert.match(items, /ariaKeyshortcuts: 'Option\+Shift\+U'/);
  assert.match(items, /icon: 'booleanSubtract'/);
  assert.match(items, /icon: 'booleanIntersect'/);
  assert.match(items, /icon: 'booleanExclude'/);
  assert.match(renderItem, /aria-keyshortcuts/);

  assert.match(open, /const textInspectorSpecific = inspectorSpecific && isTextDesignSelection\(selected\)/);
  assert.match(open, /textInspectorSpecific \? 203\.84375 : 141\.984375/);
  assert.match(open, /triggerRect\.bottom \+ 4/);
  assert.match(open, /returnFocusTarget: inspectorSpecific \? 'canvas-application' : ''/);
  const rows = labels.map((key, index) => ({ type: 'action', key, disabled: index === 1 }));
  let current = 'Create component';
  const actions = {
    move: key => { current = contextMenuRovingKey(rows, current, key); },
    close: restore => { assert.equal(restore, true); current = ''; },
  };
  for (const [key, expected] of [['ArrowDown', 'Union'], ['End', 'Edit object'], ['Home', 'Create component'], ['ArrowUp', 'Edit object'], ['Escape', '']]) {
    const event = { key, preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; } };
    assert.equal(handleEditorContextMenuKeydown(event, 0, false, actions), true);
    assert.equal(event.prevented && event.stopped, true);
    assert.equal(current, expected);
  }
  assert.match(click, /contextAction === 'edit-inspector-object'/);
  assert.match(click, /openDocumentTextEditor\(id, \{ selectAllOnOpen: true, flash: false \}\)/);
  assert.equal(shouldRestoreContextActionFocus('edit-inspector-object', 0, 'canvas-application'), false);
  assert.equal(shouldRestoreContextActionFocus('flatten-selection', 0, ''), true);
  assert.equal(shouldRestoreContextActionFocus('create-component', 0, 'canvas-application'), true);

  assert.match(viewerCss, /\.context-menu\.context-menu--inspector-text-actions\s*\{[^}]*width:\s*203\.84375px;[^}]*padding:\s*8px 0;/s);
  assert.match(viewerCss, /context-menu--inspector-text-actions \.context-menu-divider\s*\{[^}]*margin:\s*7px 0;/s);
  assert.match(viewerCss, /context-menu--inspector-text-actions button\s*\{[^}]*padding:\s*0 8px;[^}]*font-size:\s*11px;[^}]*font-weight:\s*450;[^}]*line-height:\s*16px;/s);
});

test('text variable picker keeps the inspector mounted and restores its trigger focus', () => {
  const menuOwner = functionSource('setActiveDesignMenu');
  const popoverOwner = functionSource('designMenuPopoverMarkup');
  const closeOwner = functionSource('closeActiveTextVariableMenuAndRestoreFocus');
  const setMenuFocusOwner = functionSource('focusTextVariableSetMenuOption');

  assert.match(menuOwner, /previousMenuId === 'text-variable'/);
  assert.match(menuOwner, /closeActiveTextVariableMenuAndRestoreFocus\(\)/);
  assert.match(menuOwner, /stableInspectorFlyoutMenu = typographyMenu[\s\S]*menuId === 'text-variable'/);
  assert.match(menuOwner, /data-design-variable-search="\$\{componentVariableTarget \|\| 'text-content'\}"/);
  assert.match(menuOwner, /focus\?\.\(\{ preventScroll: true \}\)/);
  assert.match(menuOwner, /data-design-menu-popover="\$\{menuId\}"/);
  assert.match(menuOwner, /design-text-variable-row\.is-active/);
  assert.match(menuOwner, /selectedContentTop - \(\(list\.clientHeight - selectedRect\.height\) \/ 2\)/);

  assert.match(popoverOwner, /openedFromBoundTextField = !!textVariableBindingId\(node\)/);
  assert.match(popoverOwner, /left: window\.innerWidth - 216/);
  assert.match(popoverOwner, /top: anchorRect\.bottom \+ 4/);
  assert.match(popoverOwner, /edgeInset: 0/);
  assert.match(popoverOwner, /: \{ edgeInset: 8 \}/);

  assert.match(closeOwner, /data-design-menu-trigger="\$\{triggerMenuId\}"/);
  assert.match(closeOwner, /state\.designTextVariableSetMenuOpen = false/);
  assert.match(closeOwner, /renderDesignFlyouts\(\)/);
  assert.match(closeOwner, /trigger\?\.focus\?\.\(\{ preventScroll: true \}\)/);
  assert.doesNotMatch(closeOwner, /focusCanvasApplicationTarget\(\)/);
  assert.doesNotMatch(closeOwner, /renderInspector\(\)/);

  assert.match(setMenuFocusOwner, /design-text-variable-set-menu/);
  assert.match(setMenuFocusOwner, /aria-selected/);
  assert.match(setMenuFocusOwner, /option\.tabIndex = optionIndex === index \? 0 : -1/);
  assert.match(setMenuFocusOwner, /focus\(\{ preventScroll: true \}\)/);

  const setMenuKeydownStart = viewerSource.indexOf("const textVariableSetMenu = event.target.closest('.design-text-variable-set-menu')");
  const setMenuKeydownEnd = viewerSource.indexOf("const componentConfiguration = event.target.closest", setMenuKeydownStart);
  assert.notEqual(setMenuKeydownStart, -1);
  assert.notEqual(setMenuKeydownEnd, -1);
  const setMenuKeydown = viewerSource.slice(setMenuKeydownStart, setMenuKeydownEnd);
  assert.match(setMenuKeydown, /ArrowDown/);
  assert.match(setMenuKeydown, /ArrowUp/);
  assert.match(setMenuKeydown, /Home/);
  assert.match(setMenuKeydown, /End/);
  assert.match(setMenuKeydown, /event\.key === 'Escape'/);
  assert.match(setMenuKeydown, /state\.designTextVariableSetMenuOpen = false/);
  assert.match(setMenuKeydown, /data-design-text-variable-set-toggle/);

  assert.match(viewerCss, /\.design-text-variable-set-menu\s*\{[^}]*inset 0 0\.5px 0 rgba\(var\(--ui-neutral-channel, 255, 255, 255\), 0\.08\)/s);
  assert.match(viewerCss, /\.design-text-variable-set-menu button\s*\{[^}]*grid-template-columns:\s*16px minmax\(0, 1fr\)/s);
  assert.match(viewerCss, /\.design-text-variable-set-check\s*\{[^}]*grid-column:\s*1/s);
  assert.match(viewerCss, /\.design-text-variable-set-menu button > span:last-child\s*\{[^}]*grid-column:\s*2/s);
});

test('text variable binding and detach share one no-blink completion path', () => {
  const targetOwner = functionSource('textVariableBindingTargetNode');
  const valueOwner = functionSource('resolvedTextVariableValue');
  const removalOwner = functionSource('nodeWithoutTextVariableBinding');
  const detachOwner = functionSource('detachSelectedTextVariableBinding');
  const applyOwner = functionSource('applyTextContentVariable');
  const completionOwner = functionSource('completeTextVariableBindingAction');
  const variableRowStart = viewerSource.indexOf("const textVariableRow = event.target.closest('[data-design-text-variable-id]')");
  const variableRowEnd = viewerSource.indexOf("const componentConfigurationClose = event.target.closest", variableRowStart);
  const variableRow = viewerSource.slice(variableRowStart, variableRowEnd);
  const interactiveOwner = functionSource('updateSelectedNodeInteractive');

  assert.match(targetOwner, /selectedLocalInspectorTarget\(\)\?\.node \|\| selectedNode\(\)/);
  assert.match(valueOwner, /resolvedVariableBindingScalar/);
  assert.match(valueOwner, /activeVariableModesForNode\(node\)/);
  assert.match(valueOwner, /textVariableBindingFallbackValue\(variable, textContentForNode\(node\)\)/);
  assert.match(removalOwner, /delete nextNode\.textVariableId/);
  assert.match(removalOwner, /delete nextNode\.stringVariableId/);
  assert.match(removalOwner, /delete nextNode\.boundTextVariableId/);
  assert.match(removalOwner, /nextNode\.text = nextText/);
  assert.match(removalOwner, /nextNode\.characters = nextText/);
  assert.doesNotMatch(removalOwner, /textStyleRef|textStyleName|FONT_STYLE/);
  assert.match(detachOwner, /const variableId = textVariableBindingId\(targetNode\)/);
  assert.match(detachOwner, /resolvedTextVariableValue\(variableById\.get\(variableId\), targetNode\)/);
  assert.match(detachOwner, /nodeWithoutTextVariableBinding\(node, resolvedValue\)/);
  assert.match(detachOwner, /historyLabel: 'detach text variable'/);
  assert.match(detachOwner, /allowNoneditable: true/);
  assert.match(detachOwner, /previewRealtime: false/);
  assert.match(detachOwner, /preserveCurrentCanvasOnPendingRaster: true/);
  assert.match(detachOwner, /skipInspector: true/);
  assert.doesNotMatch(detachOwner, /initialNodeById/);

  assert.match(completionOwner, /state\.activeDesignMenu = null/);
  assert.match(completionOwner, /renderInspectorForDiscreteLiveMutation\(\)/);
  assert.match(completionOwner, /renderDesignFlyouts\(\)/);
  assert.match(completionOwner, /focusCanvasApplicationTarget\(\)/);

  assert.match(variableRow, /applyTextContentVariable\(variable\)/);
  assert.match(applyOwner, /const activeVariableId = textVariableBindingId\(selectedTextNode\)/);
  assert.match(applyOwner, /const resolvedValue = resolvedTextVariableValue\(variable, selectedTextNode\)/);
  assert.match(applyOwner, /String\(activeVariableId\) === String\(variable\.id\)[\s\S]*completeTextVariableBindingAction\(\)/);
  assert.match(applyOwner, /historyLabel: 'apply text variable'/);
  assert.match(applyOwner, /skipInspector: true/);
  assert.match(applyOwner, /completeTextVariableBindingAction\(\{ renderInspector: !!nextNode \}\)/);
  assert.doesNotMatch(applyOwner, /removingBinding/);
  assert.doesNotMatch(applyOwner, /initialTextNode/);
  assert.match(interactiveOwner, /skipInspector: options\.skipInspector === true/);

  assert.match(viewerSource, /data-design-action="detach-text-variable"/);
  assert.match(viewerSource, /detachSelectedTextVariableBinding\(\)/);
});

test('canvas text editing owns content and same-frame auto-naming', () => {
  const inputOwner = functionSource('syncDocumentTextEditorInput');

  assert.match(inputOwner, /const text = String\(textarea\.value \|\| ''\)\.replace/);
  assert.match(inputOwner, /const shouldSyncName = editor\.syncNameToText \|\| String\(node\.name \|\| ''\) === textContentForNode\(node\)/);
  assert.match(inputOwner, /const nextName = shouldSyncName \? \(text \|\| 'Text'\) : node\.name/);
  assert.match(inputOwner, /const nextNode = textNodeWithEditorMetricCalibration\(\{[\s\S]*name: nextName,[\s\S]*text,/);
  assert.match(inputOwner, /syncNodeBranchRecordsFast\(\[\{[\s\S]*nodeId: node\.id,[\s\S]*node: nextNode/);
  assert.match(inputOwner, /source: 'canvas-text-editor'/);
  assert.match(inputOwner, /kind: 'text'/);
  assert.match(inputOwner, /if \(!didSync\) \{[\s\S]*state\.localTextEditor = editor/);
});

test('flow Text Position reads the imported local transform before render reflow geometry', () => {
  const start = viewerSource.indexOf('function designInspectorPositionValues');
  const end = viewerSource.indexOf('\n    function designTextSectionMarkup', start);
  const source = viewerSource.slice(start, end);

  assert.match(source, /nodeById\.get\(node\.id\) \|\| node/);
  assert.match(source, /resolveAutoLayoutChildContext\(sourceNode, sourceParent\)/);
  assert.match(source, /const localTransform = sourceNode\?\.localTransform/);
  assert.match(source, /childContext\?\.isAutoLayoutChild === true/);
  assert.match(source, /childContext\.isAbsolute !== true/);
  assert.match(source, /x: roundMetric\(Number\(localTransform\.m02\)\)/);
  assert.match(source, /y: roundMetric\(Number\(localTransform\.m12\)\)/);
});
