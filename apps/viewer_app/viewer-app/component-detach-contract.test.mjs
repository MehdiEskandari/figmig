import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');

function functionSource(name) {
  const start = viewerSource.indexOf(`function ${name}`);
  const end = viewerSource.indexOf('\n    function ', start + 24);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${name} boundary must exist`);
  return viewerSource.slice(start, end);
}

test('Detach instance materializes the component subtree before severing linkage', () => {
  const materialize = functionSource('materializedDetachedInstanceRecords');

  assert.match(materialize, /materializeSymbolTree\(/);
  assert.match(materialize, /CONST\.INSTANCE_EXPANSION_DEPTH_LIMIT/);
  assert.match(materialize, /ignoreOriginInstanceVisibility: true/);
  assert.match(materialize, /preserveHiddenNodes: true/);
  assert.match(materialize, /preserveNestedInstances: true/);
  assert.match(materialize, /detachedRecordsFromMaterializedInstance\(\{/);
  assert.match(materialize, /createNodeId: createLocalNodeId/);
  assert.match(materialize, /masterName: nodeById\.get\(instance\.symbolId\)\?\.name/);
});

test('Detach-only materialization preserves boolean-hidden nodes and linked nested instances', () => {
  const applyEntries = functionSource('applyInstanceEntries');
  const materialize = functionSource('materializeSymbolTree');

  assert.match(
    applyEntries,
    /const effectiveVisible = materializedInstanceEntryVisibility\([\s\S]*if \(!effectiveVisible && !preserveHiddenNodes\)[\s\S]*if \(preserveHiddenNodes && !effectiveVisible\)[\s\S]*clone\.visible = false/,
  );
  assert.match(
    materialize,
    /materializationOptions\?\.preserveHiddenNodes === true/,
  );
  assert.match(
    materialize,
    /const effectivelyVisible = \([\s\S]*materializationOptions\?\.ignoreOriginInstanceVisibility === true[\s\S]*\|\| nodeEffectivelyVisible\(clone\)[\s\S]*if \(!effectivelyVisible\)/,
  );
  assert.match(
    materialize,
    /materializationOptions\?\.preserveNestedInstances === true[\s\S]*detachedNestedInstanceWithResolvedData\(/,
  );
  assert.ok(
    materialize.indexOf('materializationOptions?.preserveNestedInstances === true')
      < materialize.indexOf('depth < CONST.INSTANCE_EXPANSION_DEPTH_LIMIT'),
  );
});

test('Detach resolves variant, text, boolean, variable, and nested property values before severing linkage', () => {
  const materialize = functionSource('materializeSymbolTree');

  assert.match(
    materialize,
    /const initialComponentProps = componentPropStateForInstanceNode\(targetNode, inheritedComponentProps, symbolId\)/,
  );
  assert.match(
    materialize,
    /const effectiveSymbolId = resolveVariantSymbolId\(symbolId, initialComponentProps\)/,
  );
  assert.ok(
    materialize.indexOf('applyComponentPropRefs(')
      < materialize.indexOf('applyInstanceEntries('),
  );
  assert.ok(
    materialize.indexOf('applyInstanceEntries(')
      < materialize.indexOf('clone = resolveNodeVariablePaints(clone)'),
  );
  assert.ok(
    materialize.indexOf('clone = resolveNodeVariablePaints(clone)')
      < materialize.indexOf('detachedNestedInstanceWithResolvedData('),
  );
});

test('Detach instance commits one structural history entry and one realtime batch', () => {
  const detach = functionSource('detachInstanceSelectionCommand');
  const commit = functionSource('commitMaterializedDetachedInstanceRecords');

  assert.match(detach, /pushLocalHistorySnapshot\('detach instance'/);
  assert.match(detach, /commitMaterializedDetachedInstanceRecords\(\[node\]\)/);
  assert.match(detach, /structuralMutationFinalize\(id, \{ expandId: id \}\)/);
  assert.doesNotMatch(detach, /updateNodeById/);
  assert.match(commit, /materializedDetachedInstanceRecords\(instance\)/);
  assert.match(commit, /withRealtimeNodeMirrorSuppressed/);
  assert.match(commit, /withLocalHistorySuppressed/);
  assert.match(commit, /mirrorNodeMutationBatchToRealtime\(entries, previousNodesById\)/);
  assert.match(commit, /rebuildNodeCollections\(\)/);
});

test('Rebuilds sever the outer master index after detach while retaining linked nested instances', () => {
  const rebuild = functionSource('rebuildNodeCollections');
  const sync = functionSource('syncNodeRecord');

  assert.match(
    rebuild,
    /if \(node\.type === 'INSTANCE' && typeof node\.symbolId === 'string' && node\.symbolId\)/,
  );
  assert.match(
    sync,
    /if \(previousNode\?\.type === 'INSTANCE' && typeof previousNode\.symbolId === 'string' && previousNode\.symbolId\)[\s\S]*previousList\.filter\(\(id\) => id !== nodeId\)/,
  );
  assert.match(
    sync,
    /if \(nextNode\.type === 'INSTANCE' && typeof nextNode\.symbolId === 'string' && nextNode\.symbolId\)/,
  );
});

test('Deleting a component materializes every dependent instance before deleting the master', () => {
  const remove = functionSource('deleteNodeBranch');

  assert.match(remove, /function deleteNodeBranch\(nodeId, options = \{\}\)/);
  assert.match(remove, /if \(!options\.preserveComponentInstances && isComponentMasterNode\(node\)\)/);
  assert.match(remove, /instancesByMasterId\.get\(node\.id\)/);
  assert.match(remove, /commitMaterializedDetachedInstanceRecords\(instances\)/);
  assert.ok(
    remove.indexOf('commitMaterializedDetachedInstanceRecords(instances)')
      < remove.indexOf('const childIds = childrenById.get(nodeId)'),
  );
});

test('Cut can preserve component instances through recursive master deletion without changing generic delete', () => {
  const remove = functionSource('deleteNodeBranch');

  assert.match(
    remove,
    /if \(!options\.preserveComponentInstances && isComponentMasterNode\(node\)\)[\s\S]*commitMaterializedDetachedInstanceRecords\(instances\)/,
  );
  assert.match(
    remove,
    /const childIds = childrenById\.get\(nodeId\) \|\| \[\];[\s\S]*childIds\.forEach\(\(childId\) => deleteNodeBranch\(childId, options\)\)/,
  );
  assert.doesNotMatch(remove, /options\.preserveComponentInstances\s*=/);
});
