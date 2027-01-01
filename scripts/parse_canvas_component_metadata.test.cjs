const assert = require('node:assert/strict');
const test = require('node:test');

const {
  summarizeComponentMetadata,
  vectorPathPaintOverrides,
} = require('../parse_canvas.cjs');

test('decoded component symbols preserve their authored description', () => {
  assert.deepEqual(
    summarizeComponentMetadata({ symbolDescription: 'Struct Picker' }),
    { componentDescription: 'Struct Picker' },
  );
  assert.deepEqual(summarizeComponentMetadata({ symbolDescription: '' }), {});
  assert.deepEqual(summarizeComponentMetadata(null), {});
});

test('decoded component symbols preserve ordered documentation links and the primary preview link', () => {
  assert.deepEqual(summarizeComponentMetadata({
    symbolLinks: [
      { uri: 'https://developer.apple.com/design/' },
      { uri: ' https://example.com/reference ' },
      { uri: '' },
      null,
    ],
  }), {
    componentDocumentationLink: 'https://developer.apple.com/design/',
    componentDocumentationLinks: [
      'https://developer.apple.com/design/',
      'https://example.com/reference',
    ],
  });
  assert.deepEqual(summarizeComponentMetadata({ symbolLinks: [] }), {});
});

test('decoded nested instances preserve explicit property exposure state', () => {
  assert.deepEqual(
    summarizeComponentMetadata({ propsAreBubbled: true }),
    { propsAreBubbled: true },
  );
  assert.deepEqual(
    summarizeComponentMetadata({ propsAreBubbled: false }),
    { propsAreBubbled: false },
  );
  assert.deepEqual(summarizeComponentMetadata({}), {});
});

test('decoded vector-network regions preserve their path-level fill style overrides', () => {
  const overrides = vectorPathPaintOverrides({
    styleOverrideTable: [
      {
        styleID: 1,
        styleIdForFill: { guid: { sessionID: 5, localID: 1842 } },
      },
      {
        styleID: 2,
        styleIdForFill: { guid: { sessionID: 0xffffffff, localID: 0xffffffff } },
        fillPaints: [{
          type: 'SOLID',
          color: { r: 0, g: 0.5, b: 1, a: 1 },
          opacity: 1,
          visible: true,
          blendMode: 'NORMAL',
        }],
      },
    ],
  });

  assert.deepEqual(overrides.get(1), {
    fillStyleRef: { nodeId: '5:1842' },
  });
  assert.deepEqual(overrides.get(2), {
    paints: [{
      type: 'SOLID',
      opacity: 1,
      color: 'rgba(0, 128, 255, 1)',
      blendMode: 'NORMAL',
    }],
  });
});
