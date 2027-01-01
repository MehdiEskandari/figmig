import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

test('character selections retain Typography and nested popover ownership', () => {
  assert.match(viewerSource, /function activeDocumentTextStyleRange\(/);
  assert.match(viewerSource, /function commitActiveTextStyleRangePatch\(/);
  assert.match(viewerSource, /\[data-design-section="typography"\]/);
  assert.match(viewerSource, /\[data-design-menu-popover\^="typography-"\]/);
  assert.match(viewerSource, /textStylePatchFromNodeDiff\(selected, directDraft\)/);
});

test('styled text replacement updates the model and visible preview atomically', () => {
  assert.match(viewerSource, /const nextTextStyleRuns = remapTextStyleRuns\(/);
  assert.match(viewerSource, /textStyleRuns: nextTextStyleRuns,/);
  assert.match(viewerSource, /let richPreview = shell\?\.querySelector\('\[data-local-text-editor-rich-preview="true"\]'\)/);
  assert.match(viewerSource, /richPreview\.innerHTML = sceneTextRichMarkup\(liveNode, text\)/);
  assert.match(viewerSource, /richPreview\.style\.textIndent = textarea\.style\.textIndent/);
  assert.match(viewerSource, /richPreview\.style\.textAlign = textarea\.style\.textAlign/);
});

test('authored text runs keep their spans in both scene and overlay markup', () => {
  assert.match(viewerSource, /function sceneTextHasAuthoredStyleRuns\(/);
  assert.match(viewerSource, /const decodedGlyphs = hasAuthoredStyleRuns \|\| decodedTruncationAdjusted\s*\? \[\]\s*: sceneTextDecodedGlyphEntries\(node\)/);
  assert.match(viewerSource, /const decodedDecorationRects = hasAuthoredStyleRuns \|\| decodedTruncationAdjusted\s*\? \[\]\s*: sceneTextDecodedDecorationEntries\(node\)/);
  assert.match(viewerSource, /const useForeignObjectText = \(\s*hasAuthoredStyleRuns \|\|/);
  assert.match(viewerFunctionSource(viewerSource, 'renderTextOverlayNode'), /sceneTextRichMarkup\(node, paintedRenderedText\)/);
});

function textScene() {
  const never = () => false;
  const env = {
    window: {}, SCENE_DOCUMENT_USE_DOM_TEXT_OVERLAY: true, SCENE_DOCUMENT_DOM_TEXT_OVERLAY_MIN_FONT_SIZE: 10,
    isTextOnPathNode: never, nodeEffectivelyVisible: () => true, nodeBelongsToRenderMaskSource: never,
    activeMaskNode: never, hasBooleanOperationAncestor: never, sceneDocumentNodeHasRotatedAncestor: never,
    sceneDocumentNodeHasFlippedAncestor: never, sceneDocumentNodeHasFlip: never,
    renderedTextContent: n => n.text, sceneTextHasAuthoredStyleRuns: n => !!n.textStyleRuns?.length,
    textTruncationEnabled: n => n.truncate, nodeHasVisibleStroke: n => !!n.stroke,
    sceneTextDecodedLineEntries: n => n.decoded || [], sceneTextDecodedGlyphEntries: n => n.glyphs || [],
    visibleRenderablePaints: fills => fills, visibleSolidPaint: fills => fills.find(f => f.type === 'SOLID'),
    sceneDocumentWrappedTextLines: n => n.text.split('\n'), documentDomTextOverlayUsesHostSfProText: never,
    sceneFontFamilyCssValue: () => 'Inter', sceneTextFontFamilyReady: () => true,
    documentSceneNodeWorldRect: n => n.worldBounds, documentTextOverlayInkWorldRect: n => n.worldBounds,
    sceneNodeSortOrder: (_, i) => i, documentRenderClass: n => n.type === 'TEXT' ? 'text' : 'paintedBox',
    queryRectsIntersect: (a, b) => a.x < b.x + b.width && b.x < a.x + a.width,
    documentDomTextOverlayOcclusionInSameCommandBranch: never,
  };
  const names = ['documentTextSupportsInlinePaint', 'documentDomTextOverlayEligible',
    'documentDomTextOverlayOcclusionRect', 'collectDocumentDomTextOverlaySceneNodes'];
  return Function(...Object.keys(env), names.map(n => viewerFunctionSource(viewerSource, n)).join('\n')
    + '\nreturn collectDocumentDomTextOverlaySceneNodes;')(...Object.values(env));
}

const label = {
  id: 'title', type: 'TEXT', fontSize: 70, text: 'Choose your finish.', textAutoResize: 'NONE',
  fills: [{type: 'SOLID'}], textStyleRuns: [{ start: 7, end: 11, fontStyle: 'Italic' }],
  worldBounds: {x: 0, width: 100},
};

test('fixed single-line labels share browser metrics but the live editor and composited text stay exclusive', () => {
  const collect = textScene();
  assert.deepEqual(collect([label]), [label]);
  assert.equal(collect([{...label, textStyleRuns: []}]).length, 1);
  assert.deepEqual(collect([label], null, label.id), []);
  for (const change of [{rotation: 90}, {stroke: true}, {effects: [{type: 'DROP_SHADOW'}]},
    {text: 'One\nTwo'}, {glyphs: [{}]}, {decoded: [{}]}, {truncate: true}, {fills: [{type: 'IMAGE'}]}]) {
    assert.deepEqual(collect([{...label, ...change}]), [], JSON.stringify(change));
  }
});

test('overlapping labels preserve original paint order, including transitive raster occlusion and the DOM limit', () => {
  const collect = textScene();
  const higher = {...label, id: 'higher', worldBounds: {x: 90, width: 100}};
  const top = {id: 'rectangle', type: 'RECTANGLE', worldBounds: {x: 175, width: 20}};
  assert.deepEqual(collect([label, higher]), [label, higher]);
  assert.deepEqual(collect([label, higher, top]), []);
  assert.deepEqual(collect([label, top]), [label]);
  const labels = Array.from({length: 260}, (_, i) => ({...label, id: String(i)}));
  assert.deepEqual(collect(labels), labels.slice(-256));
});
