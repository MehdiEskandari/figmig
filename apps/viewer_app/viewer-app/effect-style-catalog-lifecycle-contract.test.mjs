import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createEffectsSectionRenderer } from '../inspector/effects-section.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const parserSource = readFileSync(new URL('../../../parse_canvas.cjs', import.meta.url), 'utf8');

function functionSource(name, nextName) {
  const start = viewerSource.indexOf(`    function ${name}(`);
  const end = viewerSource.indexOf(`    function ${nextName}(`, start + 1);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${nextName} must follow ${name}`);
  return viewerSource.slice(start, end);
}

const digitalHealthEffectStyle = {
  id: '1:120',
  name: 'Shadows/shadow-xs',
  type: 'ROUNDED_RECTANGLE',
  styleType: 'EFFECT',
  key: '2958836e364503fb3ac26eb882df71ca01d76e9b',
  version: '8790:936',
  isPublishable: false,
  sourceLibraryKey: null,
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

const digitalHealthEffectConsumer = {
  id: '1:954',
  name: 'Size=md, Hierarchy=Primary, State=Disabled, Icon only=False',
  type: 'SYMBOL',
  effectStyleRef: {
    assetId: `${digitalHealthEffectStyle.key}@${digitalHealthEffectStyle.version}`,
    key: digitalHealthEffectStyle.key,
    version: digitalHealthEffectStyle.version,
  },
  effects: digitalHealthEffectStyle.effects,
};

test('parser contract preserves Effect style definitions and linked consumer identity', () => {
  assert.match(
    parserSource,
    /effectStyleRef:\s*summarizeStyleRef\(entry\?\.styleIdForEffect\)/,
  );
  assert.match(parserSource, /styleType:\s*node\.styleType \|\| null/);
  assert.match(parserSource, /effects,\s*[\s\S]*styleType:/);
  assert.match(parserSource, /isPublishable:\s*typeof node\.isPublishable === 'boolean'/);
  assert.match(parserSource, /sourceLibraryKey:\s*node\.sourceLibraryKey \|\| null/);
});

test('Digital Health local unpublished Effect style is catalog-visible while negative records stay hidden', () => {
  const source = functionSource('localStyleNodes', 'styleRefForNode');
  const localStyleNodes = new Function('nodes', `${source}; return localStyleNodes;`)([
    digitalHealthEffectStyle,
    {
      ...digitalHealthEffectStyle,
      id: 'remote-unpublished',
      name: 'Remote unpublished',
      sourceLibraryKey: 'remote-library',
      remote: true,
    },
    {
      ...digitalHealthEffectStyle,
      id: 'soft-deleted',
      name: 'Soft deleted',
      isSoftDeleted: true,
    },
    {
      id: 'private-color',
      name: 'Private color',
      styleType: 'FILL',
      isPublishable: false,
      sourceLibraryKey: 'remote-library',
      remote: true,
    },
  ]);

  assert.deepEqual(localStyleNodes('EFFECT').map((style) => style.id), ['1:120']);
  assert.deepEqual(localStyleNodes('FILL'), []);
});

test('existing Effect catalog marks the Digital Health consumer active and routes Apply styles by identity', () => {
  const source = functionSource('localStyleNodes', 'styleRefForNode');
  const localStyleNodes = new Function('nodes', `${source}; return localStyleNodes;`)([
    digitalHealthEffectStyle,
  ]);
  const renderer = createEffectsSectionRenderer({
    state: {},
    utils: {},
    escapeHtml: (value) => String(value),
    figmaIconMarkup: (name) => `<i data-icon="${name}"></i>`,
    designSectionMarkup: (_id, _title, _description, body) => body,
    designFlyoutPosition: () => ({ left: 20, top: 30 }),
    designInspectorSidePopoverPosition: () => ({ left: 20, top: 30 }),
    designMenuIsOpen: () => false,
    localStyleNodes,
    styleRefMatchesNode: (ref, style) => (
      ref?.assetId === `${style.key}@${style.version}`
    ),
  });

  const markup = renderer.designEffectStylePickerPopoverMarkup(
    digitalHealthEffectConsumer,
    { left: 240, top: 80 },
  );
  assert.match(markup, /data-design-effect-style-id="1:120"/);
  assert.match(markup, /class="design-effect-style-row is-active"/);
  assert.match(markup, /aria-selected="true"/);
  assert.match(markup, /data-design-action="apply-document-style"/);
  assert.match(markup, /data-design-value="1:120"/);
  assert.match(markup, /class="design-effect-style-folder"[^>]*>Shadows<\/div>/);
  assert.match(markup, /class="design-style-picker-name">shadow-xs<\/span>/);
});

test('Effect application retains effect-only mutation, history, persistence, and hydration owners', () => {
  const patchSource = functionSource('effectStylePatch', 'layoutGridStylePatch');
  const applySource = functionSource('applyDocumentStyleToSelection', 'updateLinkedNodesForStyle');
  const hydrateSource = functionSource('applyNodeStyleRefs', 'rgbaParts');

  assert.match(patchSource, /effects:\s*cloneEffectList\(styleNode\?\.effects \|\| \[\]\)/);
  assert.match(patchSource, /effectStyleRef:\s*styleRefForNode\(styleNode\)/);
  assert.match(patchSource, /effectStyleName:\s*styleNode\?\.name \|\| ''/);
  assert.doesNotMatch(patchSource, /fills:|strokes:/);
  assert.match(applySource, /styleKind === 'EFFECT'[\s\S]*effectStylePatch\(styleNode\)/);
  assert.match(applySource, /historyLabel:\s*'apply style'/);
  assert.match(applySource, /pushLocalHistorySnapshot\('apply style'\)/);
  assert.match(applySource, /persistLocalScene\(\)/);
  assert.match(hydrateSource, /resolveEffectStyleRef\(node\.effectStyleRef\)/);
  assert.match(hydrateSource, /node\.effects = effectStyle/);
  assert.match(hydrateSource, /node\.effectStyleName = effectStyleNode\.name/);
});

test('Effect creation remains in the EFFECT family and preserves the selected stack', () => {
  const createSource = functionSource('createLocalStyleNode', 'syncStyleNodeRecord');
  const createLocalStyleNode = new Function(
    'nextDocumentStyleName',
    'textStyleVariableBindings',
    'cloneStylePaintsForNode',
    'textFontWeight',
    'cloneEffectList',
    'normalizeLayoutGuide',
    `${createSource}; return createLocalStyleNode;`,
  )(
    () => 'Effect style',
    () => [],
    () => [],
    () => 400,
    (effects) => effects.map((effect) => ({ ...effect, offset: { ...effect.offset } })),
    (guide) => guide,
  );

  const created = createLocalStyleNode('EFFECT', 'Shadows/local-shadow', digitalHealthEffectConsumer, 'effects');
  assert.equal(created.styleType, 'EFFECT');
  assert.deepEqual(created.fills, []);
  assert.deepEqual(created.effects, digitalHealthEffectStyle.effects);
  assert.notEqual(created.effects, digitalHealthEffectConsumer.effects);
  assert.notEqual(created.effects[0], digitalHealthEffectConsumer.effects[0]);

  // Page's event delegate was retired by its React migration. Inspect the
  // loaded captured command owner, retaining the EFFECT-family requirement.
  const pageCreateSource = functionSource('createNativeInspectorPage', 'renderDesignPagePanel');
  assert.match(pageCreateSource, /effect:\s*'EFFECT'/);
  assert.match(pageCreateSource, /command\.kind === 'style-create'[\s\S]*createDocumentStyleFromSelection\(kind,/);
  assert.match(
    viewerSource,
    /action === 'create-effect-style'[\s\S]*openEffectStyleCreateDialog\(stylePickerAction\)/,
  );
  const documentCreateSource = functionSource('createDocumentStyleFromSelection', 'textStylePatch');
  assert.match(documentCreateSource, /styleKind === 'EFFECT'[\s\S]*cloneEffectList\(source\.effects \|\| \[\]\)/);
  assert.match(documentCreateSource, /applyDocumentStyleToSelection\(nextStyle\.id\)/);
  assert.match(functionSource('effectStylePatch', 'layoutGridStylePatch'), /effectStyleName:\s*styleNode\?\.name/);
  assert.match(documentCreateSource, /pushLocalHistorySnapshot\('create style'\)/);
  assert.match(documentCreateSource, /persistLocalScene\(\)/);
});
