const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const source = fs.readFileSync(path.resolve(__dirname, '..', 'parse_canvas.cjs'), 'utf8');

test('decoder preserves canonical Grid parent positioning and child placement fields', () => {
  const start = source.indexOf('function summarizeLayoutFields(entry)');
  const end = source.indexOf('function summarizeConstraintFields(entry)', start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const helper = source.slice(start, end);

  assert.match(helper, /gridItemsPositioning: entry\.gridItemsPositioning/);
  assert.match(helper, /gridColumnSpan: round\(entry\.gridColumnSpan/);
  assert.match(helper, /gridRowSpan: round\(entry\.gridRowSpan/);
  assert.match(helper, /gridColumnAnchorIndex: round\(entry\.gridColumnAnchorIndex/);
  assert.match(helper, /gridRowAnchorIndex: round\(entry\.gridRowAnchorIndex/);
  assert.match(helper, /gridChildHorizontalAlign: entry\.gridChildHorizontalAlign/);
  assert.match(helper, /gridChildVerticalAlign: entry\.gridChildVerticalAlign/);
});
