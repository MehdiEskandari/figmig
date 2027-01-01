import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';

import { documentRecordsEquivalent } from '../core/document-records.js';
import {
  documentStyleNodeWithDescription,
} from './document-style-metadata.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const viewerCss = readFileSync(new URL('../viewer.css', import.meta.url), 'utf8');

function functionSource(name, nextName) {
  const start = viewerSource.indexOf(`    function ${name}(`);
  const end = viewerSource.indexOf(`    function ${nextName}(`, start + 1);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${nextName} must follow ${name}`);
  return viewerSource.slice(start, end);
}

const iosPrimaryBackgroundStyle = {
  id: '5:3624',
  name: 'System Background/Light/Primary',
  styleType: 'FILL',
  version: '1149:1',
  styleDescription: 'white',
  fills: [{
    type: 'SOLID',
    opacity: 1,
    color: 'rgba(255, 255, 255, 1)',
    blendMode: 'NORMAL',
  }],
};

test('Color picker list and grid rows expose canonical descriptions only when populated', () => {
  const pickerSource = functionSource('designFillColorPickerMarkup', 'designEffectColorPickerMarkup');

  assert.match(
    pickerSource,
    /description:\s*documentStyleDescription\(style\)\.trim\(\)/,
  );
  assert.match(
    pickerSource,
    /const descriptionAttributes = description[\s\S]*data-color-style-description-row="true" aria-describedby=/,
  );
  assert.match(
    pickerSource,
    /design-color-picker-library-grid-item[\s\S]*aria-label="\$\{escapeHtml\(entry\.leaf\)\}"\$\{descriptionAttributes\}/,
  );
  assert.match(
    pickerSource,
    /design-color-picker-library-style-row"\$\{entry\.description \? ' data-color-style-description-row="true"' : ''\}/,
  );
  assert.match(
    pickerSource,
    /role="tooltip" data-color-style-description-tooltip="true"/,
  );
  assert.match(
    pickerSource,
    /const descriptionAttributes = description[\s\S]*:[\s\S]*title=/,
  );
  assert.match(
    pickerSource,
    /const describedBy = entry\.description \? ` aria-describedby=[\s\S]*: ''/,
  );
  assert.match(
    viewerCss,
    /\.design-color-style-description-tooltip\s*\{[\s\S]*clip-path:\s*inset\(50%\)/,
  );
  assert.match(
    viewerCss,
    /\.design-color-style-description-tooltip\.is-visible\s*\{[\s\S]*position:\s*fixed;[\s\S]*pointer-events:\s*none;/,
  );
});

test('Color style descriptions follow pointer and keyboard focus in both picker views', () => {
  assert.match(
    viewerSource,
    /addEventListener\('pointerover',[\s\S]*colorStyleDescriptionRow[\s\S]*showColorStyleDescriptionTooltip\(colorStyleDescriptionRow\)/,
  );
  assert.match(
    viewerSource,
    /addEventListener\('pointerout',[\s\S]*colorStyleDescriptionRow[\s\S]*hideColorStyleDescriptionTooltips\(\)/,
  );
  assert.match(
    viewerSource,
    /addEventListener\('focusin',[\s\S]*colorStyleDescriptionRow[\s\S]*showColorStyleDescriptionTooltip\(colorStyleDescriptionRow\)/,
  );
  assert.match(
    viewerSource,
    /addEventListener\('focusout',[\s\S]*colorStyleDescriptionRow[\s\S]*hideColorStyleDescriptionTooltips\(\)/,
  );
});

test('Color picker Close and Escape share clean canvas-focus restoration', () => {
  const closeBranchStart = viewerSource.indexOf(
    "const closeButton = event.target.closest('[data-design-color-picker-close]');",
  );
  const closeBranchEnd = viewerSource.indexOf(
    "const variablePickerClose = event.target.closest('[data-design-variable-picker-close]');",
    closeBranchStart,
  );
  const closeBranch = viewerSource.slice(closeBranchStart, closeBranchEnd);
  assert.match(closeBranch, /const closingPaintStylePicker = \/\^paint-apply-styles-/);
  assert.match(closeBranch, /hideColorStyleDescriptionTooltips\(\)/);
  assert.match(closeBranch, /state\.activeDesignMenu = null/);
  assert.match(closeBranch, /renderDesignFlyouts\(\)/);
  assert.match(
    closeBranch,
    /if \(closingPaintStylePicker\) \{\s*window\.requestAnimationFrame\(\(\) => focusCanvasApplicationTarget\(\)\)/,
  );

  const escapeStart = viewerSource.indexOf(
    "if (/^paint-apply-styles-(fills|strokes)$/.test(activeMenuId)) {",
  );
  const escapeEnd = viewerSource.indexOf(
    'const effectSettingsEscape = effectSettingsEscapeTransition(activeMenuId);',
    escapeStart,
  );
  const escapeBranch = viewerSource.slice(escapeStart, escapeEnd);
  assert.match(escapeBranch, /hideColorStyleDescriptionTooltips\(\)/);
  assert.match(escapeBranch, /state\.colorPickerLibrarySearch = ''/);
  assert.match(escapeBranch, /state\.providerFillStyleViewerId = ''/);
  assert.match(escapeBranch, /requestAnimationFrame\(\(\) => focusCanvasApplicationTarget\(\)\)/);
});

test('description-only edit preserves every iOS fill and stroke consumer record', () => {
  const commitSource = viewerFunctionSource(viewerSource, 'commitColorStyleEditorStyleNode');
  const fillConsumers = Array.from({ length: 279 }, (_, index) => ({
    id: `fill-${index}`,
    fillStyleRef: { nodeId: '5:3624' },
    fillStyleName: null,
    fills: structuredClone(iosPrimaryBackgroundStyle.fills),
  }));
  const strokeConsumers = Array.from({ length: 16 }, (_, index) => ({
    id: `stroke-${index}`,
    strokeStyleRef: { nodeId: '5:3624' },
    strokeStyleName: null,
    strokes: structuredClone(iosPrimaryBackgroundStyle.fills),
  }));
  const consumers = [...fillConsumers, ...strokeConsumers];
  const originalConsumers = structuredClone(consumers);
  const events = [];
  let propagationCalls = 0;
  let syncedStyle = null;
  const buildCommit = new Function(
    'activeColorStyleEditorNode',
    'documentRecordsEquivalent',
    'documentStyleNodeWithDescription',
    'nativeColorStyleEditor',
    'renderDesignFlyouts',
    'pushLocalHistorySnapshot',
    'withLocalHistorySuppressed',
    'syncStyleNodeRecord',
    'updateLinkedNodesForStyle',
    'refreshAfterNodeMutation',
    'persistLocalScene',
    'renderInspector',
    'flashToolHint',
    `${commitSource}; return commitColorStyleEditorStyleNode;`,
  );
  const commit = buildCommit(
    () => iosPrimaryBackgroundStyle,
    documentRecordsEquivalent,
    documentStyleNodeWithDescription,
    { reconcile: () => events.push(['reconcile']) },
    () => events.push(['flyout']),
    (label) => events.push(['history', label]),
    (callback) => callback(),
    (style) => {
      syncedStyle = structuredClone(style);
      events.push(['style', style.id]);
    },
    () => {
      propagationCalls += 1;
      consumers.forEach((consumer) => {
        if (consumer.fillStyleRef) {
          consumer.fillStyleRef = { nodeId: '5:3624', assetId: '5:3624' };
          consumer.fillStyleName = iosPrimaryBackgroundStyle.name;
        }
        if (consumer.strokeStyleRef) {
          consumer.strokeStyleRef = { nodeId: '5:3624', assetId: '5:3624' };
          consumer.strokeStyleName = iosPrimaryBackgroundStyle.name;
        }
      });
      return consumers.length;
    },
    (options) => events.push(['refresh', options.rebuildComponents]),
    () => events.push(['persist']),
    () => events.push(['inspector']),
    (message) => events.push(['hint', message]),
  );
  const metadataEdit = documentStyleNodeWithDescription(
    iosPrimaryBackgroundStyle,
    'Use for primary light surfaces.',
  );

  assert.equal(commit(metadataEdit, 'edit color style description'), true);
  assert.equal(propagationCalls, 0);
  assert.equal(events.filter(([type]) => type === 'reconcile').length, 1);
  assert.deepEqual(consumers, originalConsumers);
  assert.equal(syncedStyle.description, 'Use for primary light surfaces.');
  assert.equal(syncedStyle.styleDescription, 'Use for primary light surfaces.');
  assert.deepEqual(syncedStyle.fills, iosPrimaryBackgroundStyle.fills);
  assert.deepEqual(
    events.filter(([type]) => ['history', 'persist', 'inspector'].includes(type)),
    [
      ['history', 'edit color style description'],
      ['persist'],
      ['inspector'],
    ],
  );
});

test('Color metadata survives undo, redo, reload, and realtime collection rebuilds', () => {
  const restoreSource = functionSource('restoreLocalHistorySnapshot', 'undoLocalHistory');
  const undoSource = functionSource('undoLocalHistory', 'redoLocalHistory');
  const redoSource = functionSource('redoLocalHistory', 'restoreDocumentVectorEditContextBeforeUndo');
  const persistenceSource = functionSource('applyPersistedDocumentState', 'applyPersistedPageState');
  const realtimeSource = functionSource(
    'realtimeNodeCollectionsNeedRebuild',
    'rebuildRealtimeNodeCollections',
  );

  assert.match(restoreSource, /nodes\.splice\(0, nodes\.length, \.\.\.cloneHistoryValue\(snapshot\.nodes \|\| \[\]\)\)/);
  assert.match(restoreSource, /rebuildNodeCollections\(\)/);
  assert.match(restoreSource, /persistLocalScene\(\)/);
  assert.match(undoSource, /return restoreLocalHistorySnapshot\(previous\)/);
  assert.match(redoSource, /return restoreLocalHistorySnapshot\(next\)/);
  assert.match(
    persistenceSource,
    /nodes\.splice\(0, nodes\.length, \.\.\.nextNodes\);\s*rebuildNodeCollections\(\)/,
  );
  assert.match(
    realtimeSource,
    /if \(previousNode\.styleType \|\| nextNode\.styleType\) \{\s*return true;/,
  );
});
