import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  decodedTextLineSegments,
  decodedTextStyledLineSegments,
} from './decoded-text-line-utils.js';
import {
  nodeWithParagraphSpacing,
  textDerivedLineLayoutSnapshotMatches,
} from './text-paragraph-spacing-utils.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.join(currentDir, '..', 'viewer-app.js'), 'utf8');
const typographySectionSource = fs.readFileSync(
  path.join(currentDir, '..', 'inspector', 'typography-section.js'),
  'utf8',
);
const fixtureManifest = JSON.parse(fs.readFileSync(
  path.join(
    currentDir,
    '..',
    '..',
    'converter_app',
    'jobs',
    '0a7d67ecef3f434ca5aa52f5534e88c8',
    'manifest.json',
  ),
  'utf8',
));

function fixtureNode(id) {
  const node = fixtureManifest.nodes.find((entry) => entry.id === id);
  assert.ok(node, `missing Videos fixture node ${id}`);
  return node;
}

function sourceBetween(startToken, endToken) {
  const start = viewerSource.indexOf(startToken);
  const end = viewerSource.indexOf(endToken, start + startToken.length);
  assert.ok(start >= 0, `missing source token ${startToken}`);
  assert.ok(end > start, `missing source token ${endToken}`);
  return viewerSource.slice(start, end);
}

test('Videos paragraph fixture locks the decoded Inspector and canvas evidence', () => {
  const node = fixtureNode('1307:2258');
  const parent = fixtureNode('1307:2257');

  assert.equal(node.pageId, '1307:1976');
  assert.equal(node.parentId, parent.id);
  assert.equal(parent.layoutMode, 'VERTICAL');
  assert.equal(node.type, 'TEXT');
  assert.equal(node.textAutoResize, 'HEIGHT');
  assert.equal(node.paragraphSpacing, 12);
  assert.equal(node.lineHeight, 24);
  assert.equal(node.height, 180);
  assert.deepEqual(
    node.textLineSegments.map((line) => line.baselineY),
    [17.37, 41.37, 65.37, 89.37, 125.37, 149.37, 173.37],
  );
  assert.equal(node.text[115], '\n');
  assert.equal(node.textLineSegments[4].startCharacter, 116);
});

test('paragraph spacing mutation synchronizes decoded lines, glyphs, and auto-height', () => {
  const source = fixtureNode('1307:2258');
  const sourceSnapshot = structuredClone(source);
  const next = nodeWithParagraphSpacing(source, 20);

  assert.equal(next.paragraphSpacing, 20);
  assert.equal(next.id, source.id);
  assert.equal(next.parentId, source.parentId);
  assert.equal(next.pageId, source.pageId);
  assert.equal(next.width, 263);
  assert.equal(next.height, 188);
  assert.equal(next.localHeight, 188);
  assert.deepEqual(
    next.textLineSegments.map((line) => line.baselineY),
    [17.37, 41.37, 65.37, 89.37, 133.37, 157.37, 181.37],
  );
  assert.deepEqual(
    next.textLineSegments.map((line) => line.lineY),
    [0, 24, 48, 72, 116, 140, 164],
  );
  const beforeBreakGlyph = next.textGlyphs.find((glyph) => glyph.firstCharacter === 114);
  const afterBreakGlyph = next.textGlyphs.find((glyph) => glyph.firstCharacter === 116);
  const sourceBeforeBreakGlyph = source.textGlyphs.find((glyph) => glyph.firstCharacter === 114);
  const sourceAfterBreakGlyph = source.textGlyphs.find((glyph) => glyph.firstCharacter === 116);
  assert.equal(beforeBreakGlyph.y, sourceBeforeBreakGlyph.y);
  assert.equal(afterBreakGlyph.y, sourceAfterBreakGlyph.y + 8);
  assert.deepEqual(source, sourceSnapshot);
  assert.equal(textDerivedLineLayoutSnapshotMatches(next, next.text), true);

  const decodedLines = decodedTextLineSegments(next, {
    sourceText: next.text,
    renderedText: next.text,
    initialNode: source,
    initialText: source.text,
  });
  assert.equal(decodedLines.length, 7);
  assert.equal(decodedLines[4].baselineY, 133.37);

  const restoredRecord = JSON.parse(JSON.stringify(next));
  const restoredLines = decodedTextLineSegments(restoredRecord, {
    sourceText: restoredRecord.text,
    renderedText: restoredRecord.text,
    initialNode: source,
    initialText: source.text,
  });
  assert.equal(restoredLines.length, 7);
  assert.equal(restoredLines[4].baselineY, 133.37);
});

test('mixed-style paragraph spacing keeps styled segments aligned with decoded lines', () => {
  const source = fixtureNode('1307:2285');
  const next = nodeWithParagraphSpacing(source, 16);
  const lines = decodedTextLineSegments(next, {
    sourceText: next.text,
    renderedText: next.text,
    initialNode: source,
    initialText: source.text,
  });
  const styled = decodedTextStyledLineSegments(next, lines, {
    sourceText: next.text,
    renderedText: next.text,
    initialNode: source,
    initialText: source.text,
  });

  assert.equal(next.height, 115);
  assert.deepEqual(
    lines.map((line) => line.baselineY),
    [20.05, 60.05, 84.05, 108.05],
  );
  assert.deepEqual(
    styled.map((segment) => segment.baselineY),
    [20.05, 60.05, 84.05, 108.05],
  );
});

test('paragraph spacing counts paragraph breaks but not U+2028 soft line separators', () => {
  const source = fixtureNode('1307:2347');
  const next = nodeWithParagraphSpacing(source, 32);

  assert.equal(source.text[25], '\u2028');
  assert.equal(source.text[72], '\n');
  assert.equal(next.height, 192);
  assert.deepEqual(
    next.textLineSegments.map((line) => line.baselineY),
    [24.05, 56.05, 88.05, 152.05, 184.05],
  );
});

test('paragraph spacing round-trips and preserves fixed geometry or single-paragraph geometry', () => {
  const source = fixtureNode('1307:2258');
  const increased = nodeWithParagraphSpacing(source, 20);
  const restored = nodeWithParagraphSpacing(increased, 12);
  assert.equal(restored.height, source.height);
  assert.equal(restored.localHeight, source.localHeight);
  assert.deepEqual(restored.textLineSegments, source.textLineSegments);
  assert.deepEqual(restored.textGlyphs, source.textGlyphs);

  const fixed = nodeWithParagraphSpacing({ ...source, textAutoResize: 'NONE' }, 20);
  assert.equal(fixed.height, source.height);
  assert.equal(fixed.localHeight, source.localHeight);
  assert.equal(fixed.textLineSegments[4].baselineY, 133.37);

  const singleParagraph = fixtureNode('707:2242');
  const singleParagraphNext = nodeWithParagraphSpacing(singleParagraph, 20);
  assert.equal(singleParagraphNext.height, singleParagraph.height);
  assert.deepEqual(singleParagraphNext.textLineSegments, singleParagraph.textLineSegments);

  const clamped = nodeWithParagraphSpacing(source, -4);
  assert.equal(clamped.paragraphSpacing, 0);
  assert.equal(clamped.height, 168);
});

test('Inspector paragraph-spacing branch owns history, geometry, reflow, persistence, and refresh', () => {
  assert.match(
    typographySectionSource,
    /data-design-typography-field="paragraphSpacing" aria-label="Paragraph spacing"/,
  );
  const commitOwner = viewerFunctionSource(viewerSource, 'commitTypographyPopoverField');
  assert.match(commitOwner, /if \(property === 'paragraphSpacing'\)/);
  assert.match(commitOwner, /nodeWithParagraphSpacing\(/);
  assert.match(commitOwner, /nodeWithoutTypographyVariableBindings\(node, property\)/);
  assert.match(commitOwner, /historyLabel: 'paragraph spacing'/);
  assert.match(commitOwner, /preserveTextGeometry: true/);
  assert.match(commitOwner, /reflowAutoLayout: true/);
  assert.match(commitOwner, /reflowAutoLayoutAncestors: true/);

  const dispatcher = sourceBetween(
    'function commitSelectedNodeMutation',
    '\n    function layoutGuideEntriesForNodeWithWorldRect',
  );
  assert.match(dispatcher, /updateSelectedNodeInteractive/);
  assert.match(dispatcher, /persistLocalScene\(\)/);

  const interactiveOwner = viewerFunctionSource(viewerSource, 'updateSelectedNodeInteractive');
  assert.match(interactiveOwner, /pushLocalHistorySnapshot/);
  assert.match(interactiveOwner, /syncSelectedNodeFast/);
  assert.match(interactiveOwner, /scheduleInspectorMutationRefresh/);

  assert.match(
    viewerSource,
    /const typographyField = event\.target\.closest\('\[data-design-typography-field\]'\);[\s\S]*event\.key === 'Enter'[\s\S]*commitTypographyPopoverField\(typographyField\);[\s\S]*typographyField\.blur\(\);[\s\S]*event\.key === 'Escape'[\s\S]*renderDesignFlyouts\(\);[\s\S]*typographyField\.blur\(\);/,
  );
});
