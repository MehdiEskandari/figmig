import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  assetComponentInsertSourceId,
  assetComponentSearchResults,
} from './assets-component-search.js';

import { createAssetsContractHarness } from './assets-react-test-utils.mjs';

const viewerSource = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

const IOS_MESSAGE_COMPONENTS = [
  {
    id: '1136:10931',
    kind: 'set',
    nodeId: '1136:10931',
    name: 'MessageThread',
    pageName: 'iOS 16 UI Kit for Figma (Community)',
    variantIds: ['1136:10747', '1136:11373', '1136:11772', '1136:11801'],
    propNames: ['Dark Mode', 'Message'],
    searchText: 'messagethread dark mode message',
  },
  {
    id: '1132:7846',
    kind: 'set',
    nodeId: '1132:7846',
    name: '_Messages-threadRow',
    pageName: 'iOS 16 UI Kit for Figma (Community)',
    variantIds: ['1132:7830', '1132:7834', '1132:7838', '1132:7842'],
    propNames: [],
    searchText: '_messages-threadrow',
  },
  {
    id: '1133:9803',
    kind: 'set',
    nodeId: '1133:9803',
    name: '_Messages-threadName',
    pageName: 'iOS 16 UI Kit for Figma (Community)',
    variantIds: ['1133:9787', '1133:9791', '1133:9795', '1133:9799'],
    propNames: [],
    searchText: '_messages-threadname',
  },
  {
    id: '6:803',
    kind: 'set',
    nodeId: '6:803',
    name: '_SegmentedPicker-option',
    pageName: 'iOS 16 UI Kit for Figma (Community)',
    variantIds: ['6:804', '6:808'],
    propNames: [],
    searchText: '_segmentedpicker-option',
  },
];

test('iOS MessageThread search finds the same three component families in stable relevance order', () => {
  const results = assetComponentSearchResults(IOS_MESSAGE_COMPONENTS, 'MessageThread');

  assert.deepEqual(
    results.map(({ name }) => name),
    ['MessageThread', '_Messages-threadRow', '_Messages-threadName'],
  );
  assert.deepEqual(results.map(({ variantCount }) => variantCount), [4, 4, 4]);
});

test('component-set results insert a decoded SYMBOL variant while standalone results keep their own source', () => {
  assert.equal(
    assetComponentInsertSourceId(IOS_MESSAGE_COMPONENTS[0]),
    '1136:10747',
  );
  assert.equal(
    assetComponentInsertSourceId({
      kind: 'standalone',
      nodeId: 'standalone:1',
      variantIds: [],
    }),
    'standalone:1',
  );
  assert.equal(assetComponentInsertSourceId({ kind: 'set', nodeId: 'empty', variantIds: [] }), '');
});

test('blank searches do not replace the normal library browser with component results', () => {
  assert.deepEqual(assetComponentSearchResults(IOS_MESSAGE_COMPONENTS, '   '), []);
});

test('Assets search insertion stays wired to the existing selection, history, and persistence finalizer', () => {
  const insertStart = viewerSource.indexOf('function insertComponentInstanceFromBrowser(');
  const insertEnd = viewerSource.indexOf('\n    function displayLayerOrder(', insertStart);
  const insertSource = viewerSource.slice(insertStart, insertEnd);
  const finalizeStart = viewerSource.indexOf('function structuralMutationFinalize(');
  const finalizeEnd = viewerSource.indexOf('\n    function ', finalizeStart + 1);
  const finalizeSource = viewerSource.slice(finalizeStart, finalizeEnd);

  const h=createAssetsContractHarness({entries:IOS_MESSAGE_COMPONENTS});h.state().setQuery('MessageThread');
  assert.deepEqual(h.state().projection.results.map(item=>item.name),['MessageThread','_Messages-threadRow','_Messages-threadName']);
  const result=h.state().projection.results[0];assert.equal(result.sourceId,'1136:10747');assert.equal(result.canInsert,true);
  assert.equal(h.state().insert(result.sourceId,result.sourceVersion),true);assert.equal(h.calls.length,1);assert.equal(h.calls[0].command.sourceId,'1136:10747');
  assert.match(viewerSource, /insert: insertComponentInstanceFromBrowser/);
  assert.match(insertSource, /pushLocalHistorySnapshot\('create component instance', \{ historyDomain: 'layers-structure' \}\)/);
  assert.match(insertSource, /structuralMutationFinalize\(nextId,/);
  assert.match(finalizeSource, /focusDocumentSelection\(selectedId,/);
  assert.match(finalizeSource, /persistLocalScene\(\)/);
});
