import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.resolve(here, '..', 'viewer-app.js'), 'utf8');

function functionSource(name) {
  const start = viewerSource.indexOf(`function ${name}`);
  const end = viewerSource.indexOf('\n    function ', start + 24);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${name} boundary must exist`);
  return viewerSource.slice(start, end);
}

test('nested instances resolve variants from their own referenced component-property scope', () => {
  const state = functionSource('componentPropStateForInstanceNode');
  const layers = functionSource('buildLayerDisplayNode');
  const materialize = functionSource('materializeSymbolTree');

  assert.match(state, /inheritedComponentPropStateForNode\(node, inheritedState\)/);
  assert.match(
    layers,
    /displayNode\.type === 'INSTANCE'\s*\?\s*componentPropStateForInstanceNode\(sourceNode, componentProps, displayNode\.symbolId\)\s*:\s*componentProps/,
  );
  assert.match(materialize, /const appliedClone = applyInstanceEntries\(/);
  assert.match(
    materialize,
    /appliedClone\?\.type === 'INSTANCE'\s*\?\s*componentPropStateForInstanceNode\(appliedClone, componentProps, appliedClone\.symbolId\)\s*:\s*componentProps/,
  );
  assert.doesNotMatch(
    materialize,
    /resolveInstanceVariant\(applyInstanceEntries\([\s\S]+?\), componentProps\)/,
  );
});

test('nested instance override assignments enter component-property resolution before recursion', () => {
  const applyEntries = functionSource('applyInstanceEntries');
  const materialize = functionSource('materializeSymbolTree');

  assert.match(
    applyEntries,
    /chooseEntryValue\(\s*overrideEntry,\s*derivedEntry,\s*'componentPropAssignments'/,
  );
  assert.match(
    applyEntries,
    /clone\.componentPropAssignments = componentPropAssignments\.map/,
  );
  assert.match(
    materialize,
    /componentPropStateForInstanceNode\(appliedClone, componentProps, appliedClone\.symbolId\)/,
  );
});

test('materialized instance text prefers its exact derived glyph outlines', () => {
  const applyEntries = functionSource('applyInstanceEntries');
  const decodedGlyphEntries = functionSource('sceneTextDecodedGlyphEntries');

  assert.match(
    applyEntries,
    /Array\.isArray\(derivedEntry\?\.textGlyphs\) && derivedEntry\.textGlyphs\.length/,
  );
  assert.match(
    applyEntries,
    /clone\.textGlyphs = derivedEntry\.textGlyphs\.map\(\(glyph\) => \(\{ \.\.\.glyph \}\)\)/,
  );
  assert.match(
    applyEntries,
    /clone\.instanceDerivedTextGlyphLayoutSnapshot = textDerivedLineLayoutSnapshot/,
  );
  assert.match(
    decodedGlyphEntries,
    /initialNode: instanceDerivedGlyphsAreCurrent\s*\? instanceDerivedGlyphSnapshot\s*: initialNode/,
  );
});

test('materialized instance text keeps its decoded final box in the parent coordinate space', () => {
  const applyEntries = functionSource('applyInstanceEntries');

  assert.match(
    applyEntries,
    /const derivedTextOwnsLocalBox = !!\([\s\S]*source\?\.type === 'TEXT'[\s\S]*!placementTransform[\s\S]*derivedEntry\?\.textLayoutWidth[\s\S]*derivedTextLineMetricFields\.every/,
  );
  assert.match(
    applyEntries,
    /inheritedLocalScaleX[\s\S]*\(preservesAutoLayoutChildMetrics \|\| derivedTextOwnsLocalBox\)[\s\S]*\? 1/,
  );
  assert.match(
    applyEntries,
    /inheritedLocalScaleY[\s\S]*\(preservesAutoLayoutChildMetrics \|\| derivedTextOwnsLocalBox\)[\s\S]*\? 1/,
  );
});

test('materialized hidden master children can be revived by explicit instance visibility', () => {
  const applyEntries = functionSource('applyInstanceEntries');

  assert.match(
    applyEntries,
    /const materializedSourceVisible = \([\s\S]*clone\.virtualSymbolRoot[\s\S]*targetNode\?\.type === 'INSTANCE'[\s\S]*\? targetNode\.visible[\s\S]*: clone\.visible;/,
  );
  assert.match(
    applyEntries,
    /materializedInstanceEntryVisibility\(\s*materializedSourceVisible,\s*overrideEntry,\s*derivedEntry,/,
  );
  assert.match(applyEntries, /clone\.visible = true;/);
  assert.doesNotMatch(
    applyEntries,
    /clone\.visible === false \|\| overrideEntry\?\.visible === false/,
  );
});

test('materialized Auto Layout children keep their own scale when the parent reflows', () => {
  const applyEntries = functionSource('applyInstanceEntries');

  assert.match(
    applyEntries,
    /const parentUsesAutoLayout = \['HORIZONTAL', 'VERTICAL', 'GRID'\]\.includes/,
  );
  assert.match(
    applyEntries,
    /const preservesAutoLayoutChildMetrics = parentUsesAutoLayout && \(\s*ownsDecodedLocalGeometry \|\| preserveLocalMetrics\s*\);/,
  );
  assert.match(
    applyEntries,
    /\(preservesAutoLayoutChildMetrics \|\| derivedTextOwnsLocalBox\)\s*\?\s*1\s*:\s*Math\.max\(\(Number\(parentClone\.height\)/,
  );
  assert.match(applyEntries, /composeInstanceLocalLayoutAffine\(/);
  assert.match(applyEntries, /if \(ownsDecodedLocalGeometry \|\| preserveLocalMetrics\) \{/);
  assert.match(
    applyEntries,
    /if \(!derivedVectorViewSize\) \{\s*clone\.localWidth = clone\.width;\s*clone\.localHeight = clone\.height;/,
  );
  assert.match(applyEntries, /contentScaleX: 1,\s*contentScaleY: 1,/);
  assert.match(
    applyEntries,
    /useLocalLayout\s*&& !playbackSwappedVariantRoot\s*&& typeof source\?\.width === 'number'/,
  );
  assert.match(
    applyEntries,
    /useLocalLayout\s*&& !playbackSwappedVariantRoot\s*&& typeof source\?\.height === 'number'/,
  );
  assert.match(
    applyEntries,
    /localLayoutWorldSnapshot = composeInstanceLocalLayoutAffine\(/,
  );
  assert.match(
    applyEntries,
    /if \(!materializedPlacementMatrix && localLayoutWorldSnapshot\) \{[\s\S]+?clone\.absoluteTransform = (?:Object\.fromEntries|roundedInstanceAffineMatrix)[\s\S]+?clone\.instanceDerivedWorldTransform = clone\.absoluteTransform;/,
  );

  const materialize = functionSource('materializeSymbolTree');
  assert.match(
    materialize,
    /const sourceOwnsAutoLayoutReflow = sourceNeedsLocalLayout && \['HORIZONTAL', 'VERTICAL', 'GRID'\]\.includes/,
  );
  assert.match(
    materialize,
    /const nextAutoLayoutReflowActive = autoLayoutReflowActive \|\| sourceOwnsAutoLayoutReflow;/,
  );
  assert.match(
    materialize,
    /cloneNodeForInstance\([^;]+preserveLocalMetrics,\s*(?:auditTimings,\s*)?\)/s,
  );
});
