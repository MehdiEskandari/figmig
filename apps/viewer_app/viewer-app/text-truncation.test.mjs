import assert from 'node:assert/strict';
import test from 'node:test';

import {
  nodeWithTextTruncationChoice,
  textTruncationEnabled,
  truncateTextLineToWidth,
  visibleTruncatedDecodedLineEntries,
  visibleTruncatedTextLines,
} from './text-truncation.js';

const measure = (text) => Array.from(String(text || '')).reduce((width, character) => (
  width + (character === '…' ? 1 : 1)
), 0);

test('iOS ending truncation uses one canonical Inspector and canvas state', () => {
  const node = {
    id: '1310:26380',
    name: '✏️ Preview',
    width: 362,
    height: 40,
    localWidth: 362,
    localHeight: 40,
    textTruncation: 'ENDING',
    textTruncationStartIndex: 102,
    textTruncatedHeight: 40,
  };

  assert.equal(textTruncationEnabled(node), true);

  const disabled = nodeWithTextTruncationChoice(node, 'NONE');
  assert.equal(disabled.textTruncation, 'NONE');
  assert.equal(disabled.textTruncateEnabled, false);
  assert.equal(textTruncationEnabled(disabled), false);
  assert.deepEqual(
    [disabled.width, disabled.height, disabled.localWidth, disabled.localHeight],
    [362, 40, 362, 40],
  );

  const enabled = nodeWithTextTruncationChoice(disabled, 'TRUNCATE');
  assert.equal(enabled.textTruncation, 'ENDING');
  assert.equal(enabled.textTruncateEnabled, true);
  assert.equal(textTruncationEnabled(enabled), true);
  assert.deepEqual(
    [enabled.width, enabled.height, enabled.localWidth, enabled.localHeight],
    [362, 40, 362, 40],
  );
});

test('ending truncation keeps only visible lines and fits an ellipsis', () => {
  assert.equal(textTruncationEnabled({ textTruncation: 'ENDING' }), true);
  assert.equal(textTruncationEnabled({ textTruncateEnabled: true }), true);
  assert.equal(textTruncationEnabled({ textTruncation: 'NONE' }), false);

  assert.equal(truncateTextLineToWidth('Peter Herbert', 11, measure), 'Peter Herb…');
  assert.deepEqual(
    visibleTruncatedTextLines(
      { textTruncation: 'ENDING', height: 16 },
      ['Peter Herbert', 'Barnaba'],
      { lineHeight: 16, maxWidth: 12, measureText: measure },
    ),
    ['Peter Herbe…'],
  );
  assert.deepEqual(
    visibleTruncatedTextLines(
      { textTruncation: 'NONE', height: 16 },
      ['Peter Herbert', 'Barnaba'],
      { lineHeight: 16, maxWidth: 12, measureText: measure },
    ),
    ['Peter Herbert', 'Barnaba'],
  );
  assert.deepEqual(
    visibleTruncatedTextLines(
      {
        textTruncation: 'ENDING',
        height: 51,
        textTruncatedHeight: 34,
      },
      ['Men SHOE WAVE NEO', 'ULTRA Running Shoes', 'For Men (White)'],
      { lineHeight: 17, maxWidth: 18, measureText: measure },
    ),
    ['Men SHOE WAVE NEO', 'ULTRA Running Sho…'],
  );
});

test('decoded ending truncation preserves visible baselines and retires omitted lines', () => {
  const decodedLines = [
    {
      startCharacter: 0,
      endCharacter: 15,
      text: 'Cloudboom Echo ',
      rawText: 'Cloudboom Echo ',
      baselineX: 0,
      baselineY: 13.59,
      lineWidth: 116.95,
      lineHeight: 17,
    },
    {
      startCharacter: 15,
      endCharacter: 35,
      text: 'Running Shoes For Men',
      rawText: 'Running Shoes For Men',
      baselineX: 0,
      baselineY: 30.59,
      lineWidth: 148.16,
      lineHeight: 17,
    },
    {
      startCharacter: 35,
      endCharacter: 45,
      text: '  (White)',
      rawText: '  (White)',
      baselineX: 0,
      baselineY: 47.59,
      lineWidth: 64.24,
      lineHeight: 17,
    },
  ];
  const result = visibleTruncatedDecodedLineEntries(
    {
      textTruncation: 'ENDING',
      height: 34,
    },
    decodedLines,
    {
      lineHeight: 17,
      maxWidth: 156,
      measureText: (text) => Array.from(String(text || '')).length * 8,
    },
  );

  assert.equal(result.adjusted, true);
  assert.equal(result.lines.length, 2);
  assert.equal(result.lines[0], decodedLines[0]);
  assert.equal(result.lines[1].baselineY, 30.59);
  assert.equal(result.lines[1].text.endsWith('…'), true);
  assert.equal(result.lines[1].rawText, result.lines[1].text);
  assert.equal(result.lines[1].lineWidth, result.lines[1].text.length * 8);
  assert.equal(result.lines.some((line) => line.baselineY === 47.59), false);
});
