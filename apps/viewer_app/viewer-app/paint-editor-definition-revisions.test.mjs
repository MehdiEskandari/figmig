import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { createVariableIdentityMap, createVariableCollectionIdentityMap, createVariableResolver } from '../data/variable-resolver.js';
import { normalizeVariableDefinitionState } from '../data/variable-lifecycle.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
function harness() {
  const values = { collections: [{ id: 'theme', name: 'Theme', defaultModeId: 'light', modes: [{ id: 'light', name: 'Light' }] }],
    variables: [{ id: 'color', identityAliases: ['alias'], name: 'Color', collectionId: 'theme', resolvedType: 'COLOR', valuesByMode: { light: '#112233' } }] };
  const calls = [], identities = new WeakMap();let sequence = 0;
  const env = { variableDefinitionRevision: 0, variableCollections: [], variables: [],
    variableCatalogCollections: [], variableCatalogVariables: [], data: {}, state: {},
    variableById: new Map(), variableCollectionById: new Map(), variableModeMapCache: new Map(),
    variableResolver: null, variablePaintResolutionCacheRevision: -1, sceneGraphView: null,
    normalizeVariableDefinitionState, createVariableIdentityMap, createVariableCollectionIdentityMap, createVariableResolver,
    variableDefinitionStateForStorage: () => ({ collections: env.variableCollections, variables: env.variables }),
    contextMenuIdentity(record) { if (!identities.has(record)) identities.set(record, ++sequence);return identities.get(record); },
    paintAuxiliaryRecordVersions: new WeakMap(), inspectorPositionRecordVersions: new Map(),
    scheduleAssetsPublication() {}, clearDerivedNodeCaches() {}, initializeInspectorModules: () => null,
    mirrorVariableDefinitionStateToRealtime() { calls.push({ epoch: env.variableDefinitionRevision,
      variable: env.readPaintAuxiliaryVersion('variable', 'color', env.variableById.get('color')),
      collection: env.readPaintVariableCollection('theme') }); },
    agentsPresentationReady: false,
  };
  env.nativeVariablesManager = null;
  for (const name of ['paintAuxiliaryRecordVersion', 'readPaintAuxiliaryVersion', 'readPaintVariableCollection', 'installVariableDefinitionState', 'publishVariableDefinitionState', 'replaceVariableDefinitionState']) {
    env[name] = Function('env', `with(env){return (${viewerFunctionSource(source, name)});}`)(env);
  }
  return { env, calls, values, replace: value => env.replaceVariableDefinitionState(value, { invalidate: false }) };
}

test('actual variable replacement advances its catalog epoch before realtime publication and rebuilds canonical readers', () => {
  const h = harness();h.replace(h.values);
  assert.equal(h.env.variableDefinitionRevision, 1);assert.equal(h.calls[0].epoch, 1);
  assert.match(h.calls[0].variable, /^1:/);assert.match(h.calls[0].collection.version, /^1:/);
  assert.equal(h.calls[0].collection.record, h.env.variableCollectionById.get('theme'));
  const record = h.env.variableById.get('color');
  assert.equal(h.env.readPaintAuxiliaryVersion('variable', 'alias', record), h.env.readPaintAuxiliaryVersion('variable', 'color', record));
  assert.equal(h.env.readPaintAuxiliaryVersion('variable', 'color', structuredClone(record)), null);
});

test('same-value whole-definition restore invalidates old versions while unrelated node revisions do not', () => {
  const h = harness();h.replace(h.values);
  const priorVariable = h.calls[0].variable, priorCollection = h.calls[0].collection;
  h.env.inspectorPositionRecordVersions.set('document:shape', 8);
  assert.equal(h.env.readPaintAuxiliaryVersion('variable', 'color', h.env.variableById.get('color')), priorVariable);
  assert.deepEqual(h.env.readPaintVariableCollection('theme'), priorCollection);
  h.replace(structuredClone(h.values));assert.equal(h.env.variableDefinitionRevision, 2);
  assert.notEqual(h.calls[1].variable, priorVariable);assert.notEqual(h.calls[1].collection.version, priorCollection.version);
  assert.notEqual(h.calls[1].collection.record, priorCollection.record);
});

test('prepared definition install stays silent until the complete consumer batch is acknowledged', () => {
  const h = harness(), events = [], normalized = normalizeVariableDefinitionState(h.values);
  let acknowledged = false;
  h.env.variableModeMapCache.set('old', true);
  h.env.sceneGraphView = { retained: true };
  h.env.agentsPresentationReady = true;
  const observe = name => () => {
    assert.equal(acknowledged, true, `${name} cannot observe a partial definition/consumer install`);
    assert.equal(h.env.variableById.get('color'), normalized.variables[0]);
    events.push(name);
  };
  h.env.nativeVariablesManager = {reconcile: observe('manager')};
  h.env.scheduleAssetsPublication = observe('assets');
  h.env.clearDerivedNodeCaches = observe('caches');
  h.env.initializeInspectorModules = () => ({ core: { invalidateInspector: observe('inspector') } });
  h.env.mirrorVariableDefinitionStateToRealtime = observe('realtime');
  h.env.makeSourceTracker = { invalidate: observe('make-source') };
  h.env.agentsUi = { publish: observe('agents') };
  const previous = h.env.variableDefinitionStateForStorage();
  assert.equal(h.env.installVariableDefinitionState(normalized), normalized);
  assert.equal(h.env.variableDefinitionRevision, 1);
  assert.equal(h.env.variableById.get('alias'), normalized.variables[0]);
  assert.equal(h.env.variableCollectionById.get('theme'), normalized.collections[0]);
  assert.equal(h.env.variableModeMapCache.size, 0);
  assert.deepEqual(h.env.sceneGraphView, { retained: true });
  assert.deepEqual(events, []);
  acknowledged = true;
  h.env.publishVariableDefinitionState(previous, normalized);
  assert.deepEqual(events, ['assets', 'caches', 'inspector', 'manager', 'realtime', 'make-source', 'agents']);
  assert.equal(h.env.sceneGraphView, null);
});

test('style dependency versions use the canonical resolver identity and actual document write counter', () => {
  const h = harness(), style = { id: 'style', styleType: 'FILL' };
  h.env.styleNodeByRef = new Map([['style', style], ['style-key@1', style]]);
  for (const name of ['styleRefLookupKey', 'resolveStyleNode']) {
    h.env[name] = Function('env', `with(env){return (${viewerFunctionSource(source, name)});}`)(h.env);
  }
  const before = h.env.readPaintAuxiliaryVersion('style', 'style-key@1', style);
  assert.equal(before, h.env.readPaintAuxiliaryVersion('style', 'style', style));
  h.env.inspectorPositionRecordVersions.set('document:style', 1);
  assert.notEqual(h.env.readPaintAuxiliaryVersion('style', 'style', style), before);
  assert.equal(h.env.readPaintAuxiliaryVersion('style', 'style', { ...style }), null);
  assert.equal(h.env.readPaintVariableCollection('missing'), null);
});
