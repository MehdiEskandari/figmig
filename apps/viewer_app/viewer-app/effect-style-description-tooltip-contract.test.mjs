import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { documentRecordsEquivalent } from '../core/document-records.js';
import { documentStyleNodeWithDescription } from './document-style-metadata.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const effectsSource = readFileSync(
  new URL('../inspector/effects-section.js', import.meta.url),
  'utf8',
);
const viewerCss = readFileSync(new URL('../viewer.css', import.meta.url), 'utf8');

function functionSource(name, nextName) {
  const start = viewerSource.indexOf(`    function ${name}(`);
  const end = viewerSource.indexOf(`    function ${nextName}(`, start + 1);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${nextName} must follow ${name}`);
  return viewerSource.slice(start, end);
}

test('Effect picker descriptions use canonical metadata and remain absent for empty values', () => {
  assert.match(
    effectsSource,
    /import \{ documentStyleDescription \} from '\.\.\/viewer-app\/document-style-metadata\.js'/,
  );
  assert.match(effectsSource, /const description = documentStyleDescription\(style\)\.trim\(\)/);
  assert.match(effectsSource, /description \? ' data-effect-style-description-row="true"' : ''/);
  assert.match(effectsSource, /role="tooltip" data-effect-style-description-tooltip="true"/);
  assert.match(effectsSource, /const describedBy = description \? ` aria-describedby=/);
  assert.match(
    viewerCss,
    /\.design-effect-style-description-tooltip\s*\{[\s\S]*clip-path:\s*inset\(50%\)/,
  );
  assert.match(
    viewerCss,
    /\.design-effect-style-description-tooltip\.is-visible\s*\{[\s\S]*position:\s*fixed;[\s\S]*pointer-events:\s*none;/,
  );
});

test('Effect picker description presentation follows pointer and keyboard focus', () => {
  assert.match(
    viewerSource,
    /addEventListener\('pointerover',[\s\S]*effectStyleDescriptionRow[\s\S]*showEffectStyleDescriptionTooltip\(effectStyleDescriptionRow\)/,
  );
  assert.match(
    viewerSource,
    /addEventListener\('pointerout',[\s\S]*effectStyleDescriptionRow[\s\S]*hideEffectStyleDescriptionTooltips\(\)/,
  );
  assert.match(
    viewerSource,
    /addEventListener\('focusin',[\s\S]*effectStyleDescriptionRow[\s\S]*showEffectStyleDescriptionTooltip\(effectStyleDescriptionRow\)/,
  );
  assert.match(
    viewerSource,
    /addEventListener\('focusout',[\s\S]*effectStyleDescriptionRow[\s\S]*hideEffectStyleDescriptionTooltips\(\)/,
  );
});

test('Effect picker Close and Escape clear transient UI and restore the Effect trigger', () => {
  const closeSource = functionSource(
    'closeActiveEffectStyleMenuAndRestoreFocus',
    'hideEffectStyleDescriptionTooltips',
  );
  assert.match(closeSource, /hideEffectStyleDescriptionTooltips\(\)/);
  assert.match(closeSource, /state\.activeDesignMenu = null/);
  assert.match(closeSource, /state\.effectStyleEditorDraft = null/);
  assert.match(closeSource, /renderDesignFlyouts\(\)/);
  assert.match(closeSource, /trigger\?\.focus\?\.\(\{ preventScroll: true \}\)/);
  assert.match(
    viewerSource,
    /stylePickerAction\.closest\('\.design-effect-styles-popover'\)[\s\S]*closeActiveEffectStyleMenuAndRestoreFocus\(\)/,
  );
  assert.match(
    viewerSource,
    /activeMenuId === 'effects-apply-styles'[\s\S]*closeActiveEffectStyleMenuAndRestoreFocus\(\)/,
  );
  assert.match(
    viewerSource,
    /data-design-effect-style-search[\s\S]*String\(effectStyleSearchInput\.value \|\| ''\)[\s\S]*state\.designEffectStyleSearch = ''[\s\S]*closeActiveEffectStyleMenuAndRestoreFocus\(\)/,
  );
});

test('description-only Effect metadata edit leaves all 628-style consumer payload fields unchanged', () => {
  const style = {
    id: '1:120',
    name: 'Shadows/shadow-xs',
    styleType: 'EFFECT',
    key: '2958836e364503fb3ac26eb882df71ca01d76e9b',
    version: '8790:936',
    styleDescription: 'Shadows allow you to add depth and realism to designs by positioning elements on a z-axis.',
    effects: [{
      type: 'DROP_SHADOW',
      color: 'rgba(10, 13, 18, 0.05)',
      offset: { x: 0, y: 1 },
      radius: 2,
      spread: 0,
      showShadowBehindNode: true,
      blendMode: 'NORMAL',
    }],
  };
  const consumers = Array.from({ length: 628 }, (_, index) => ({
    id: `layer:${index}`,
    effectStyleRef: index % 2
      ? { assetId: `${style.key}@${style.version}`, key: style.key, version: style.version }
      : { nodeId: style.id },
    effectStyleName: index % 2 ? style.name : null,
    effects: structuredClone(style.effects),
  }));
  const nodes = [style, ...consumers.slice(0, -2)];
  const state = { localObjects: consumers.slice(-2), effectStyleEditorDraft: {} };
  const events = [];
  const nodeById = new Map(nodes.map(node => [node.id, node]));
  const ports = {
    nodes, state, nodeById, documentRecordsEquivalent, documentStyleNodeWithDescription,
    activeEffectStyleEditorNode: () => nodeById.get(style.id),
    viewerSessionAllowsMutation: () => true,
    cloneEffectList: structuredClone,
    pushLocalHistorySnapshot: label => events.push(['history', label]),
    withLocalHistorySuppressed: apply => apply(),
    syncStyleNodeRecord(next) {
      nodeById.set(next.id, next);
      nodes[0] = next;
      events.push(['style', next.id]);
    },
    syncNodeRecord: (id, record) => nodeById.set(id, record),
    replaceLocalObjectsState: records => { state.localObjects = records; },
    refreshAfterNodeMutation: () => events.push(['refresh']),
    persistLocalScene: () => events.push(['persist']),
    renderInspector: () => events.push(['inspector']),
    refreshEffectStyleEditorDraft: next => events.push(['draft', next.id]),
    renderDesignFlyouts() {}, flashToolHint() {},
  };
  const declarations = ['styleRefLookupKey', 'styleRefMatchesNode', 'styleRefForNode', 'effectStylePatch',
    'updateLinkedNodesForStyle', 'commitEffectStyleDefinition', 'commitEffectStyleEditorStyleNode',
    'commitEffectStyleEditorField'].map(name => viewerFunctionSource(viewerSource, name));
  const commitField = new Function(...Object.keys(ports),
    `${declarations.join('\n')}; return commitEffectStyleEditorField;`)(...Object.values(ports));
  const before = structuredClone(consumers);
  const field = { dataset: { effectStyleEditorField: 'description' }, value: '  Updated description  ' };
  assert.equal(commitField(field), true);
  assert.deepEqual(nodeById.get(style.id), documentStyleNodeWithDescription(style, 'Updated description'));
  assert.deepEqual([...nodes.slice(1).map(node => nodeById.get(node.id)), ...state.localObjects], before);
  assert.deepEqual(events, [
    ['history', 'edit effect style description'], ['style', style.id], ['refresh'],
    ['persist'], ['inspector'], ['draft', style.id],
  ]);
  assert.equal(commitField(field), false);
  assert.equal(events.filter(([name]) => name === 'history').length, 1);

  // The same harness must observe real writes when a display field changes.
  assert.equal(commitField({ dataset: { effectStyleEditorField: 'name' }, value: 'New shadow' }), true);
  for (const consumer of [...nodes.slice(1).map(node => nodeById.get(node.id)), ...state.localObjects]) {
    assert.equal(consumer.effectStyleName, 'New shadow');
    assert.deepEqual(consumer.effects, style.effects);
    assert.equal(Object.hasOwn(consumer, 'description'), false);
    assert.equal(Object.hasOwn(consumer, 'styleDescription'), false);
  }
});

test('Effect metadata survives whole-record history, persistence and realtime restore', () => {
  const restoreSource = functionSource('restoreLocalHistorySnapshot', 'undoLocalHistory');
  const undoSource = functionSource('undoLocalHistory', 'redoLocalHistory');
  const redoSource = functionSource('redoLocalHistory', 'restoreDocumentVectorEditContextBeforeUndo');
  const persistenceSource = functionSource('applyPersistedDocumentState', 'applyPersistedPageState');
  const realtimeSource = functionSource(
    'realtimeNodeCollectionsNeedRebuild',
    'rebuildRealtimeNodeCollections',
  );

  assert.match(restoreSource, /rebuildNodeCollections\(\)/);
  assert.match(restoreSource, /persistLocalScene\(\)/);
  assert.match(undoSource, /return restoreLocalHistorySnapshot\(previous\)/);
  assert.match(redoSource, /return restoreLocalHistorySnapshot\(next\)/);
  assert.match(persistenceSource, /nodes\.splice\(0, nodes\.length, \.\.\.nextNodes\);\s*rebuildNodeCollections\(\)/);
  assert.match(
    realtimeSource,
    /if \(previousNode\.styleType \|\| nextNode\.styleType\) \{\s*return true;/,
  );
});
