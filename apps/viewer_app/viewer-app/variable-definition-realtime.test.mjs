import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import * as Y from 'yjs';

import {
  sharedRecordToPlain,
  writeSharedRecord,
} from './realtime-record-map.js';

const loaderSource = await readFile(new URL('../viewer-loader.js', import.meta.url), 'utf8');
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');

function connectDocs(left, right) {
  const leftState = Y.encodeStateAsUpdateV2(left);
  const rightState = Y.encodeStateAsUpdateV2(right);
  Y.applyUpdateV2(left, rightState, 'remote');
  Y.applyUpdateV2(right, leftState, 'remote');
}

function exchangeIncremental(left, right, leftVector, rightVector) {
  const leftUpdate = Y.encodeStateAsUpdateV2(left, rightVector);
  const rightUpdate = Y.encodeStateAsUpdateV2(right, leftVector);
  Y.applyUpdateV2(left, rightUpdate, 'remote');
  Y.applyUpdateV2(right, leftUpdate, 'remote');
}

function writeDefinition(map, id, record) {
  return writeSharedRecord(map, id, record, {
    createMap: () => new Y.Map(),
  });
}

test('variable definitions converge across peers at record-field granularity', () => {
  const left = new Y.Doc();
  const right = new Y.Doc();
  const leftCollections = left.getMap('variable-collections');
  const rightCollections = right.getMap('variable-collections');
  const leftVariables = left.getMap('variables');
  const rightVariables = right.getMap('variables');

  left.transact(() => {
    writeDefinition(leftCollections, 'collection:theme', {
      id: 'collection:theme',
      name: 'Theme',
      modes: [{ id: 'mode:light', name: 'Light' }],
    });
    writeDefinition(leftVariables, 'variable:surface', {
      id: 'variable:surface',
      variableCollectionId: 'collection:theme',
      name: 'Surface',
      description: '',
      resolvedType: 'COLOR',
      valuesByMode: {
        'mode:light': { r: 1, g: 1, b: 1, a: 1 },
      },
      codeSyntax: {},
    });
  }, 'baseline');
  connectDocs(left, right);

  const leftVector = Y.encodeStateVector(left);
  const rightVector = Y.encodeStateVector(right);
  left.transact(() => {
    writeDefinition(leftCollections, 'collection:theme', {
      ...sharedRecordToPlain(leftCollections.get('collection:theme')),
      name: 'Product theme',
    });
    writeDefinition(leftVariables, 'variable:surface', {
      ...sharedRecordToPlain(leftVariables.get('variable:surface')),
      description: 'Primary canvas background',
    });
  }, 'viewer-variables');
  right.transact(() => {
    writeDefinition(rightVariables, 'variable:surface', {
      ...sharedRecordToPlain(rightVariables.get('variable:surface')),
      codeSyntax: { WEB: '--surface' },
    });
    writeDefinition(rightVariables, 'variable:spacing', {
      id: 'variable:spacing',
      variableCollectionId: 'collection:theme',
      name: 'Spacing',
      resolvedType: 'FLOAT',
      valuesByMode: { 'mode:light': 8 },
    });
  }, 'viewer-variables');
  exchangeIncremental(left, right, leftVector, rightVector);

  assert.deepEqual(
    sharedRecordToPlain(leftCollections.get('collection:theme')),
    sharedRecordToPlain(rightCollections.get('collection:theme')),
  );
  assert.equal(sharedRecordToPlain(leftCollections.get('collection:theme')).name, 'Product theme');

  const leftSurface = sharedRecordToPlain(leftVariables.get('variable:surface'));
  const rightSurface = sharedRecordToPlain(rightVariables.get('variable:surface'));
  assert.deepEqual(leftSurface, rightSurface);
  assert.equal(leftSurface.description, 'Primary canvas background');
  assert.deepEqual(leftSurface.codeSyntax, { WEB: '--surface' });
  assert.deepEqual(
    sharedRecordToPlain(leftVariables.get('variable:spacing')),
    sharedRecordToPlain(rightVariables.get('variable:spacing')),
  );
});

test('variable deletion is a durable tombstone and local undo spans both definition maps', () => {
  const doc = new Y.Doc();
  const collections = doc.getMap('variable-collections');
  const variables = doc.getMap('variables');
  doc.transact(() => {
    writeDefinition(collections, 'collection:theme', {
      id: 'collection:theme',
      name: 'Theme',
    });
    writeDefinition(variables, 'variable:surface', {
      id: 'variable:surface',
      name: 'Surface',
    });
  }, 'viewer-variables-baseline');

  const undoManager = new Y.UndoManager([collections, variables], {
    trackedOrigins: new Set(['viewer-variables']),
    captureTimeout: 0,
  });
  doc.transact(() => {
    writeDefinition(collections, 'collection:theme', {
      ...sharedRecordToPlain(collections.get('collection:theme')),
      name: 'Product theme',
    });
    variables.set('variable:surface', null);
  }, 'viewer-variables');

  assert.equal(sharedRecordToPlain(collections.get('collection:theme')).name, 'Product theme');
  assert.equal(variables.get('variable:surface'), null);
  assert.ok(undoManager.undo());
  assert.equal(sharedRecordToPlain(collections.get('collection:theme')).name, 'Theme');
  assert.equal(sharedRecordToPlain(variables.get('variable:surface')).name, 'Surface');
  assert.ok(undoManager.redo());
  assert.equal(sharedRecordToPlain(collections.get('collection:theme')).name, 'Product theme');
  assert.equal(variables.get('variable:surface'), null);
});

test('viewer runtime wires variable maps through hydration, observation, and successful undo results', () => {
  assert.match(loaderSource, /ydoc\.getMap\('variable-collections'\)/);
  assert.match(loaderSource, /ydoc\.getMap\('variables'\)/);
  assert.match(
    loaderSource,
    /new Y\.UndoManager\(\s*\[ynodes, ymeta, ypages, yvariableCollections, yvariables\]/,
  );
  assert.match(loaderSource, /trackedOrigins: new Set\(\[[\s\S]*'viewer-variables'/);
  assert.match(loaderSource, /variableCollections: yvariableCollections/);
  assert.match(loaderSource, /variables: yvariables/);
  assert.match(loaderSource, /undo: \(\) => \{[\s\S]*return !!undoManager\.undo\(\)/);
  assert.match(loaderSource, /redo: \(\) => \{[\s\S]*return !!undoManager\.redo\(\)/);

  assert.match(viewerSource, /function mirrorVariableDefinitionStateToRealtime\(/);
  assert.match(viewerSource, /'viewer-variables-baseline'/);
  assert.match(viewerSource, /'viewer-variables'/);
  assert.match(viewerSource, /map\.set\(id, null\)/);
  assert.match(viewerSource, /mirrorRealtime: false/);
  assert.match(viewerSource, /applyRealtimeVariableDefinitionSnapshot\([\s\S]*refresh: false/);
  assert.match(viewerSource, /rt\.variableCollections\?\.observeDeep\?\.\(observeVariableDefinitions\)/);
  assert.match(viewerSource, /rt\.variables\?\.observeDeep\?\.\(observeVariableDefinitions\)/);
});
