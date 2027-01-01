import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.join(here, '..', 'viewer-app.js'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(
  path.join(
    here,
    '..',
    '..',
    'converter_app',
    'jobs',
    'c31caf952c934ce0b30ef79a06014d9e',
    'manifest.json',
  ),
  'utf8',
));
const nodeById = new Map(manifest.nodes.map((node) => [String(node.id), node]));

function visibleFlowChildren(node) {
  return manifest.nodes.filter((candidate) => (
    candidate.parentId === node.id
    && candidate.visible !== false
    && String(candidate.layoutPositioning || candidate.positioning || '').toUpperCase() !== 'ABSOLUTE'
  ));
}

function axisMatchesContentBounds(node, axis) {
  const children = visibleFlowChildren(node);
  const start = axis === 'height' ? 'y' : 'x';
  const size = axis === 'height' ? 'height' : 'width';
  const starts = children.map((child) => Number(child[start]));
  const ends = children.map((child) => Number(child[start]) + Number(child[size]));
  const leading = axis === 'height' ? Number(node.paddingTop) || 0 : Number(node.paddingLeft) || 0;
  const trailing = axis === 'height' ? Number(node.paddingBottom) || 0 : Number(node.paddingRight) || 0;
  const expected = Math.max(...ends) - Math.min(...starts) + leading + trailing;
  return Math.abs(Number(node[size]) - expected) <= 0.001;
}

function missingTokenCanInferHug(node, axis) {
  const layoutMode = String(node.layoutMode || '').toUpperCase();
  const primaryAxis = layoutMode === 'VERTICAL'
    ? 'height'
    : layoutMode === 'HORIZONTAL'
      ? 'width'
      : '';
  return axis === primaryAxis && axisMatchesContentBounds(node, axis);
}

test('TableView variants do not infer counter-axis Hug from equal child bounds', () => {
  for (const id of ['151:5289', '1147:11728', '1033:8170', '1169:10223', '1033:8805', '1169:10381']) {
    const variant = nodeById.get(id);
    assert.ok(variant, `missing exact Table Views variant ${id}`);
    assert.equal(variant.layoutMode, 'VERTICAL');
    assert.equal(variant.layoutSizingHorizontal, undefined);
    assert.equal(variant.layoutSizingVertical, undefined);
    assert.equal(axisMatchesContentBounds(variant, 'width'), true);
    assert.equal(axisMatchesContentBounds(variant, 'height'), true);
    assert.equal(missingTokenCanInferHug(variant, 'width'), false);
    assert.equal(missingTokenCanInferHug(variant, 'height'), true);
  }
});

test('missing imported Hug inference is gated to the Auto Layout primary axis', () => {
  const inference = viewerSource.match(
    /function importedAutoLayoutAxisMatchesHugSize\(node, axis, layout\) \{[\s\S]*?\n    \}/,
  )?.[0] || '';

  assert.match(inference, /const primaryAxis = layoutMode === 'VERTICAL'[\s\S]*?\? 'height'[\s\S]*?: 'width'/);
  assert.match(inference, /if \(!primaryAxis \|\| normalizedAxis !== primaryAxis\) \{\s*return false;/);
  assert.match(inference, /importedInstancePrimaryAxisMatchesHugSize/);
});
