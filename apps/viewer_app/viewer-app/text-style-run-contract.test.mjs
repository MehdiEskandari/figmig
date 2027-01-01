import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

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

test('authored text runs exclude competing decoded and DOM paint owners', () => {
  assert.match(viewerSource, /function sceneTextHasAuthoredStyleRuns\(/);
  assert.match(viewerSource, /const decodedGlyphs = hasAuthoredStyleRuns \|\| decodedTruncationAdjusted\s*\? \[\]\s*: sceneTextDecodedGlyphEntries\(node\)/);
  assert.match(viewerSource, /const decodedDecorationRects = hasAuthoredStyleRuns \|\| decodedTruncationAdjusted\s*\? \[\]\s*: sceneTextDecodedDecorationEntries\(node\)/);
  assert.match(viewerSource, /const useForeignObjectText = \(\s*hasAuthoredStyleRuns \|\|/);
  assert.match(viewerSource, /node\.id === editingDocumentTextNodeId \|\|\s*sceneTextHasAuthoredStyleRuns\(node\) \|\|/);
});
