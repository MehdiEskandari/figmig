const assert = require('node:assert/strict');
const test = require('node:test');

const { collectEmbeddedImageBlobRefs } = require('../parse_canvas.cjs');

test('collects embedded image paints from nodes and nested override data', () => {
  const nodes = [
    {
      fillPaints: [
        { type: 'IMAGE', image: { hash: Buffer.from('01', 'hex'), dataBlob: 0 } },
      ],
      symbolData: {
        symbolOverrides: [
          {
            strokePaints: [
              { type: 'IMAGE', image: { hash: Buffer.from('02', 'hex'), dataBlob: 1 } },
            ],
          },
        ],
      },
      derivedSymbolData: [
        {
          fillPaints: [
            { type: 'IMAGE', image: { dataBlob: 2 } },
          ],
        },
      ],
      overrideStash: {
        overrides: [
          {
            backgroundPaints: [
              { type: 'IMAGE', image: { hash: Buffer.from('03', 'hex'), dataBlob: 3 } },
            ],
          },
        ],
      },
      textDecorationFillPaints: [
        { type: 'IMAGE', image: { hash: Buffer.from('ff', 'hex'), dataBlob: 99 } },
      ],
    },
  ];
  const blobs = [{}, {}, {}, {}];
  const refs = Array.from(collectEmbeddedImageBlobRefs(nodes, blobs).entries())
    .sort(([left], [right]) => left.localeCompare(right));

  assert.deepEqual(
    refs,
    [
      ['01', 0],
      ['02', 1],
      ['03', 3],
      ['blob-2', 2],
    ],
  );
});
