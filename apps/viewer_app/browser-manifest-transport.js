(function (root, factory) {
  const exported = factory();
  root.FigmaBrowserManifestTransport = exported;
  if (typeof module === 'object' && module.exports) {
    module.exports = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const TRANSPORT_VERSION = 'figmig-browser-manifest-v1';
  const INDEX_NAME = 'manifest.browser.json';

  function indexUrlFor(manifestUrl) {
    return new URL(INDEX_NAME, manifestUrl).toString();
  }

  async function load(fetchImpl, manifestUrl, options = {}) {
    if (typeof fetchImpl !== 'function') {
      throw new TypeError('fetch implementation is required');
    }
    const indexUrl = indexUrlFor(manifestUrl);
    const indexResponse = await fetchImpl(indexUrl);
    if (indexResponse.status === 404) return null;
    if (!indexResponse.ok) {
      throw new Error(`browser manifest index ${indexResponse.status}`);
    }
    const index = await indexResponse.json();
    if (
      !index
      || index.transport !== TRANSPORT_VERSION
      || !index.manifest
      || typeof index.manifest !== 'object'
      || !Array.isArray(index.nodeShards)
    ) {
      throw new Error('invalid browser manifest index');
    }

    const nodes = [];
    const shardCount = index.nodeShards.length;
    for (let shardIndex = 0; shardIndex < shardCount; shardIndex += 1) {
      const shardUrl = new URL(index.nodeShards[shardIndex], indexUrl).toString();
      const response = await fetchImpl(shardUrl);
      if (!response.ok) {
        throw new Error(`browser manifest shard ${shardIndex + 1}/${shardCount} → ${response.status}`);
      }
      const shard = await response.json();
      if (!Array.isArray(shard)) {
        throw new Error(`browser manifest shard ${shardIndex + 1}/${shardCount} is not an array`);
      }
      for (const node of shard) nodes.push(node);
      options.onProgress?.(shardIndex + 1, shardCount);
    }
    if (Number.isFinite(Number(index.nodeCount)) && nodes.length !== Number(index.nodeCount)) {
      throw new Error(
        `browser manifest node count mismatch (${nodes.length} loaded, ${index.nodeCount} expected)`,
      );
    }
    return {
      payload: { ...index.manifest, nodes },
      indexUrl,
      shardCount,
    };
  }

  return {
    INDEX_NAME,
    TRANSPORT_VERSION,
    indexUrlFor,
    load,
  };
});
