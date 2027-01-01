import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { decodedGlyphLineMetrics } from './text-editor-metric-continuity.js';
import { nativeTextCalibratedAutoWidth, nativeTextMetricMutationPlan } from './native-text-tool-utils.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const start = source.indexOf('function sceneTextDecodedGlyphLineMetrics(node)');
const end = source.indexOf('function sceneTextDecodedGlyphEntriesWithAudit(', start);
const initial = { type: 'TEXT', text: 'AB', width: 18, fontSize: 14, fontFamily: 'SF Mono', fontWeight: 400, textGlyphs: [
  { firstCharacter: 0, x: 0, y: 17, advance: 0.618164, fontSize: 14 },
  { firstCharacter: 1, x: 9, y: 17, advance: 0.618164, fontSize: 14 },
] };
const context = {
  isTextOnPathNode: () => false,
  sceneTextInitialNode: () => initial,
  textContentForNode: (n) => n.text,
  renderedTextContent: (n) => n.text,
  sceneDocumentNodeLocalWidth: (n) => n.width,
  textFontWeight: (n) => n.fontWeight,
  textFontStyle: (s) => s || 'normal',
  sceneFontFamilyCssValue: (s) => s,
  letterSpacingCss: (n) => n.letterSpacing || 0,
  textHorizontalAlign: (n) => n.textAlignHorizontal || 'LEFT',
  normalizeTextAutoResizeMode: (s) => s || 'WIDTH_AND_HEIGHT',
  decodedGlyphLineMetrics,
};
vm.createContext(context);
vm.runInContext(source.slice(start, end), context);

test('unchanged decoded glyphs remain usable for editor line metrics', () => {
  assert.equal(context.sceneTextDecodedGlyphLineMetrics({ ...initial }).length, 1);
});
test('a retained glyph array does not validate itself after a text edit', () => {
  assert.equal(context.sceneTextDecodedGlyphLineMetrics({ ...initial, text: 'AB ' }).length, 0);
});
test('a retained glyph array does not validate itself after an auto-width change', () => {
  assert.equal(context.sceneTextDecodedGlyphLineMetrics({ ...initial, width: 12 }).length, 0);
});

function editorBaseline(node, decodedNode, measuredWidth) {
  const from = source.indexOf('function documentTextEditorMetricBaseline(node)');
  const to = source.indexOf('function documentTextEditorDomLineWidth(', from);
  assert.ok(from >= 0 && to > from);
  const scope = {
    textContentForNode: (entry) => entry.text,
    sceneTextInitialNode: () => decodedNode,
    nativeTextMetricMutationPlan,
    nativeDocumentTextAutoSize: () => ({ width: measuredWidth }),
  };
  vm.createContext(scope);
  vm.runInContext(source.slice(from, to), scope);
  return scope.documentTextEditorMetricBaseline(node);
}

const decodedLabel = {
  text: 'Light / Tinted', width: 127, textLineWidth: 126.1,
  fontFamily: 'SF Mono', fontSize: 14, fontWeight: 400,
  textAutoResize: 'WIDTH_AND_HEIGHT',
};

test('an unchanged imported label keeps its decoded advance', () => {
  assert.equal(editorBaseline({ ...decodedLabel }, decodedLabel, 125).sourceLineWidth, 126.1);
});

test('reopening edited text measures its current advance instead of shrinking on the next key', () => {
  const edited = { ...decodedLabel, text: 'Light / Tinted ', width: 137 };
  const baseline = editorBaseline(edited, decodedLabel, 135.13444);
  assert.equal(baseline.sourceLineWidth, 135.13444);
  const nextWidth = nativeTextCalibratedAutoWidth({
    ...baseline,
    text: `${edited.text}x`,
    measuredWidth: 144.168,
    sourceMeasuredWidth: 135.13444,
  });
  assert.equal(nextWidth, 146);
  assert.ok(nextWidth > baseline.sourceWidth);
});

test('a changed font or width cannot revive the old decoded advance', () => {
  for (const patch of [{ fontSize: 18 }, { fontFamily: 'Menlo' }, { width: 140 }]) {
    assert.equal(editorBaseline({ ...decodedLabel, ...patch }, decodedLabel, 155).sourceLineWidth, 155);
  }
});
