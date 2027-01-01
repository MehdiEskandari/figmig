'use strict';

// The realtime runtime is intentionally shipped as browser-first UMD `.js`
// files. The viewer package is ESM, though, so Node otherwise classifies both
// those UMD files and their legacy CommonJS tests as ES modules before their
// `module.exports` / `require()` branches can run.
//
// Keep that production packaging intact and compile only this explicit test
// surface as CommonJS. This entry point is invoked once per suite by
// `npm run test:realtime`.

const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');

const repositoryRoot = path.resolve(__dirname, '..');
const viewerRoot = path.join(repositoryRoot, 'apps', 'viewer_app');
const runtimeFiles = [
  'realtime-client.js',
  'realtime-codec.js',
  'realtime-sync.js',
  'offline-document-cache.js',
  'realtime-outbox.js',
  'spotlight-controller.js',
  'cursor-chat-controller.js',
  'remote-selection-overlay.js',
  'cursor-limit-controller.js',
  'presence-roster.js',
  'realtime-event-dedupe.js',
  'yjs-adapter.js',
];
const testFiles = [
  'realtime-client.test.js',
  'realtime-codec.test.js',
  'realtime-sync.test.js',
  'offline-document-cache.test.js',
  'realtime-outbox.test.js',
  'spotlight-controller.test.js',
  'cursor-chat-controller.test.js',
  'remote-selection-overlay.test.js',
  'cursor-limit-controller.test.js',
  'presence-roster.test.js',
  'realtime-event-dedupe.test.js',
  'realtime-event-dedupe-contract.test.js',
  'comment-rich-text.test.js',
  'viewer-comments-contract.test.js',
  'yjs-adapter.test.js',
  'multi-client-smoke.test.js',
  'awareness-smoke.test.js',
];

const commonJsFiles = new Set(
  [...runtimeFiles, ...testFiles].map((file) => path.join(viewerRoot, file)),
);
const requestedTest = path.resolve(repositoryRoot, process.env.REALTIME_TEST_FILE || '');

if (!testFiles.map((file) => path.join(viewerRoot, file)).includes(requestedTest)) {
  throw new Error(
    `REALTIME_TEST_FILE must name one of the supported realtime suites; received ${
      process.env.REALTIME_TEST_FILE || '<empty>'
    }`,
  );
}

const defaultJavaScriptLoader = Module._extensions['.js'];
Module._extensions['.js'] = function loadRealtimeCommonJs(module, filename) {
  const absoluteFilename = path.resolve(filename);
  if (!commonJsFiles.has(absoluteFilename)) {
    return defaultJavaScriptLoader(module, filename);
  }
  module._compile(fs.readFileSync(absoluteFilename, 'utf8'), absoluteFilename);
};

require(requestedTest);

// Node 22 exposes --test-force-exit, while the supported local Node 20 runtime
// does not. Keep the wrapper cross-version and release any suite-owned handles
// after the registered tests have had ample time to settle and report status.
const forceExitTimer = setTimeout(() => {
  process.exit(process.exitCode || 0);
}, 2000);
forceExitTimer.unref();
