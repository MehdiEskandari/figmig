import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const effectsSource = readFileSync(new URL('../inspector/effects-section.js', import.meta.url), 'utf8');
const stateSource = readFileSync(new URL('../state/create-state.js', import.meta.url), 'utf8');
const viewerCss = readFileSync(new URL('../viewer.css', import.meta.url), 'utf8');

function functionSource(name, nextName) {
  const start = viewerSource.indexOf(`    function ${name}(`);
  const end = viewerSource.indexOf(`    function ${nextName}(`, start + 1);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${nextName} must follow ${name}`);
  return viewerSource.slice(start, end);
}

test('Effect picker Edit style opens a real dialog instead of placeholder feedback', () => {
  assert.match(effectsSource, /data-design-style-picker-action="edit-effect-style"[^>]*data-design-style-id=/);
  assert.match(effectsSource, /aria-haspopup="dialog"/);
  assert.match(
    viewerSource,
    /action === 'edit-effect-style'[\s\S]*openEffectStyleEditor\(styleNode, stylePickerAction\)/,
  );
  assert.doesNotMatch(
    viewerSource,
    /action === 'edit-effect-style'[\s\S]{0,300}selected for editing/,
  );
  assert.match(stateSource, /effectStyleEditorDraft:\s*null/);
});

test('Effect style editor exposes name, description, full stack controls, and keyboard lifecycle', () => {
  const markupSource = functionSource('effectStyleEditorMarkup', 'activeTextStyleEditorNode');
  assert.match(markupSource, /role="dialog" aria-label="Edit effect style"/);
  assert.match(markupSource, /data-effect-style-editor-field="name"/);
  assert.match(markupSource, /data-effect-style-editor-field="description"/);
  assert.match(markupSource, /data-effect-style-editor-action="add"/);
  assert.match(markupSource, /data-effect-style-editor-action="toggle"/);
  assert.match(markupSource, /data-effect-style-editor-action="remove"/);
  assert.match(markupSource, /data-effect-style-editor-action="delete"/);
  assert.match(markupSource, /data-effect-style-editor-action="close"/);
  assert.match(viewerSource, /event\.key === 'Escape' && event\.target\.closest\?\.\('\[data-design-effect-style-editor\]'\)/);
  assert.match(viewerSource, /const effectStyleEditorField = event\.target\.closest\('\[data-effect-style-editor-field\]'\)[\s\S]*commitEffectStyleEditorField/);
  assert.match(viewerCss, /\.design-effect-style-editor\s*\{[\s\S]*grid-template-rows:/);
  assert.match(viewerCss, /\.design-effect-style-editor-row\s*\{[\s\S]*grid-template-columns:/);
});

test('Effect editor reads decoded styleDescription and writes both metadata aliases', () => {
  const draftSource = functionSource(
    'refreshEffectStyleEditorDraft',
    'commitEffectStyleEditorStyleNode',
  );
  const fieldSource = functionSource(
    'commitEffectStyleEditorField',
    'commitEffectStyleEditorEffects',
  );
  assert.match(draftSource, /description:\s*documentStyleDescription\(styleNode\)/);
  assert.match(
    fieldSource,
    /field === 'description'[\s\S]*documentStyleNodeWithDescription\(styleNode, value\)/,
  );
});

test('Effect style commit owns history, persistence, and linked propagation', () => {
  const source = functionSource('commitEffectStyleEditorStyleNode', 'commitEffectStyleEditorField');
  const currentStyle = {
    id: 'effect-style',
    name: 'Card/Shadow',
    styleType: 'EFFECT',
    effects: [{ type: 'DROP_SHADOW', visible: true, radius: 8 }],
  };
  const nextStyle = {
    ...currentStyle,
    name: 'Card/Shadow Strong',
    description: 'Raised card surface',
    effects: [{ type: 'DROP_SHADOW', visible: true, radius: 16 }],
  };
  const events = [];
  const styleRecords = new Map([[currentStyle.id, currentStyle]]);
  const buildCommit = new Function(
    'activeEffectStyleEditorNode',
    'documentRecordsEquivalent',
    'refreshEffectStyleEditorDraft',
    'renderDesignFlyouts',
    'pushLocalHistorySnapshot',
    'withLocalHistorySuppressed',
    'syncStyleNodeRecord',
    'updateLinkedNodesForStyle',
    'refreshAfterNodeMutation',
    'persistLocalScene',
    'renderInspector',
    'flashToolHint',
    'nodeById',
    'viewerSessionAllowsMutation',
    `${source}; return commitEffectStyleEditorStyleNode;`,
  );
  const commit = buildCommit(
    () => currentStyle,
    (left, right) => JSON.stringify(left) === JSON.stringify(right),
    (style) => events.push(['draft', style.name]),
    () => events.push(['flyout']),
    (label) => events.push(['history', label]),
    (callback) => callback(),
    (style) => { styleRecords.set(style.id, style);events.push(['style', style.name]); },
    () => {
      events.push(['propagate']);
      return 2;
    },
    (options) => events.push(['refresh', options.rebuildComponents]),
    () => events.push(['persist']),
    () => events.push(['inspector']),
    (message) => events.push(['hint', message]),
    styleRecords,
    () => true,
  );

  assert.equal(commit(nextStyle, 'edit effect style radius'), true);
  assert.deepEqual(events.slice(0, 3), [
    ['history', 'edit effect style radius'],
    ['style', 'Card/Shadow Strong'],
    ['propagate'],
  ]);
  assert.ok(events.some(([type, name]) => type === 'draft' && name === nextStyle.name));
  assert.equal(events.some(([type]) => type === 'persist'), true);
  assert.equal(events.some(([type]) => type === 'inspector'), true);
  assert.match(events.find(([type]) => type === 'hint')[1], /updated on 2 linked layers/);
});

test('Effect stack add, toggle, and remove normalize every committed record', () => {
  const source = functionSource('commitEffectStyleEditorEffects', 'defaultEffectStyleEditorRecord');
  const style = {
    id: 'effect-style',
    styleType: 'EFFECT',
    effects: [
      { type: 'DROP_SHADOW', visible: true },
      { type: 'INNER_SHADOW', visible: true },
    ],
  };
  let committed = null;
  const buildCommitEffects = new Function(
    'activeEffectStyleEditorNode',
    'cloneEffectList',
    'commitEffectStyleEditorStyleNode',
    'normalizeEffectRecord',
    `${source}; return commitEffectStyleEditorEffects;`,
  );
  const commitEffects = buildCommitEffects(
    () => style,
    (effects) => effects.map((effect) => ({ ...effect })),
    (nextStyle, label) => {
      committed = { nextStyle, label };
      return true;
    },
    (effect) => ({ ...effect, normalized: true }),
  );

  assert.equal(commitEffects(
    (effects) => effects
      .map((effect, index) => index === 0 ? { ...effect, visible: false } : effect)
      .filter((_effect, index) => index !== 1)
      .concat({ type: 'LAYER_BLUR', visible: true }),
    'edit effect stack',
  ), true);
  assert.deepEqual(committed.nextStyle.effects, [
    { type: 'DROP_SHADOW', visible: false, normalized: true },
    { type: 'LAYER_BLUR', visible: true, normalized: true },
  ]);
  assert.equal(committed.label, 'edit effect stack');
  assert.match(
    viewerSource,
    /if \(action === 'toggle'\) \{\s*return;\s*\}\s*event\.preventDefault\(\)/,
    'checkbox clicks must retain their native checked-state change before the change handler commits',
  );
  assert.match(
    viewerSource,
    /data-effect-style-editor-action="toggle"[\s\S]*commitEffectStyleEditorEffects[\s\S]*effectStyleEditorVisibility\.checked === true/,
  );
});

test('consumer detach keeps current effects while removing only style identity', () => {
  const source = functionSource('detachSelectedEffectStyle', 'removeSelectedEffectStyle');
  assert.match(source, /effectStyleRef:\s*null/);
  assert.match(source, /effectStyleName:\s*''/);
  assert.doesNotMatch(source, /effects:\s*\[\]/);
  assert.match(source, /commitSelectedNodeMutation/);
});
