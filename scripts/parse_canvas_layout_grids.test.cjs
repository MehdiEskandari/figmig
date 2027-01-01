const assert = require('node:assert/strict');
const test = require('node:test');

const {
  summarizeLayoutGrid,
  summarizeLayoutGrids,
} = require('../parse_canvas.cjs');

test('stretch stripe grid decodes into canonical columns', () => {
  assert.deepEqual(summarizeLayoutGrid({
    type: 'STRETCH',
    axis: 'X',
    visible: true,
    numSections: 5,
    offset: 0,
    sectionSize: 10,
    gutterSize: 1,
    color: { r: 1, g: 0, b: 0, a: 0.10000000149011612 },
    pattern: 'STRIPES',
  }), {
    pattern: 'COLUMNS',
    type: 'COLUMNS',
    alignment: 'STRETCH',
    visible: true,
    count: 5,
    sectionCount: 5,
    sectionSize: 10,
    gutterSize: 1,
    margin: 0,
    offset: 0,
    color: 'rgba(255, 0, 0, 0.1)',
  });
});

test('stripe axis and raw type stay distinct for rows and fixed alignment', () => {
  assert.deepEqual(summarizeLayoutGrid({
    pattern: 'STRIPES',
    axis: 'Y',
    type: 'MAX',
    visible: true,
    numSections: 2,
    offset: 12,
    sectionSize: 24,
    gutterSize: 8,
    color: { r: 0, g: 0.5, b: 1, a: 0.25 },
  }), {
    pattern: 'ROWS',
    type: 'ROWS',
    alignment: 'MAX',
    visible: true,
    count: 2,
    sectionCount: 2,
    sectionSize: 24,
    gutterSize: 8,
    margin: 12,
    offset: 12,
    color: 'rgba(0, 128, 255, 0.25)',
  });
});

test('uniform grids preserve size, color, and hidden state', () => {
  assert.deepEqual(summarizeLayoutGrids([{
    pattern: 'GRID',
    axis: 'X',
    type: 'STRETCH',
    visible: false,
    numSections: 5,
    offset: 0,
    sectionSize: 8,
    gutterSize: 20,
    color: { r: 1, g: 0, b: 0, a: 0.1 },
  }]), [{
    pattern: 'GRID',
    type: 'GRID',
    alignment: 'STRETCH',
    visible: false,
    count: 5,
    sectionCount: 5,
    sectionSize: 8,
    gutterSize: 20,
    margin: 0,
    offset: 0,
    color: 'rgba(255, 0, 0, 0.1)',
  }]);
});

test('missing and malformed grid lists fail closed', () => {
  assert.equal(summarizeLayoutGrid(null), null);
  assert.equal(summarizeLayoutGrid([]), null);
  assert.equal(summarizeLayoutGrids(null), null);
  assert.deepEqual(summarizeLayoutGrids([null, [], {}]), []);
});
