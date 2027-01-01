const test = require('node:test');
const assert = require('node:assert/strict');

const transportPromise = import('./browser-manifest-transport.js').then(
  () => globalThis.FigmaBrowserManifestTransport,
);

function response(status, payload) {
  return {
    status,
    ok: status >= 200 && status < 300,
    async json() {
      return payload;
    },
  };
}

test('loads and joins browser manifest node shards in order', async () => {
  const transport = await transportPromise;
  const manifestUrl = 'http://127.0.0.1:8123/jobs/job-1/manifest.json';
  const requests = [];
  const progress = [];
  const payloads = new Map([
    [
      transport.indexUrlFor(manifestUrl),
      response(200, {
        transport: transport.TRANSPORT_VERSION,
        nodeCount: 3,
        nodeShards: ['manifest-nodes/00000.json', 'manifest-nodes/00001.json'],
        manifest: { schemaVersion: 1, pages: [], imageMap: {} },
      }),
    ],
    [
      'http://127.0.0.1:8123/jobs/job-1/manifest-nodes/00000.json',
      response(200, [{ id: 'one' }, { id: 'two' }]),
    ],
    [
      'http://127.0.0.1:8123/jobs/job-1/manifest-nodes/00001.json',
      response(200, [{ id: 'three' }]),
    ],
  ]);

  const result = await transport.load(async (url) => {
    requests.push(url);
    return payloads.get(url);
  }, manifestUrl, {
    onProgress(current, total) {
      progress.push([current, total]);
    },
  });

  assert.deepEqual(result.payload.nodes.map((node) => node.id), ['one', 'two', 'three']);
  assert.equal(result.shardCount, 2);
  assert.deepEqual(progress, [[1, 2], [2, 2]]);
  assert.deepEqual(requests, Array.from(payloads.keys()));
});

test('returns null when a legacy job has no browser manifest index', async () => {
  const transport = await transportPromise;
  const result = await transport.load(
    async () => response(404, { error: 'not found' }),
    'http://127.0.0.1:8123/jobs/legacy/manifest.json',
  );
  assert.equal(result, null);
});
