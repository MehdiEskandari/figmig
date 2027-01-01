import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const loaderSource = readFileSync(new URL('../viewer-loader.js', import.meta.url), 'utf8');

function functionSource(name) {
  const marker = `function ${name}(`;
  const functionStart = loaderSource.indexOf(marker);
  assert.notEqual(functionStart, -1, `missing ${name}`);
  const start = loaderSource.slice(Math.max(0, functionStart - 6), functionStart) === 'async '
    ? functionStart - 6
    : functionStart;
  const signatureEnd = loaderSource.indexOf(') {', start);
  const bodyStart = loaderSource.indexOf('{', signatureEnd);
  let depth = 0;
  for (let index = bodyStart; index < loaderSource.length; index += 1) {
    if (loaderSource[index] === '{') depth += 1;
    if (loaderSource[index] === '}') depth -= 1;
    if (depth === 0) return loaderSource.slice(start, index + 1);
  }
  throw new Error(`unterminated ${name}`);
}

function readinessFunctions() {
  const source = [
    functionSource('currentViewerBootstrap'),
    functionSource('waitForViewerBootstrap'),
    'return { currentViewerBootstrap, waitForViewerBootstrap };',
  ].join('\n');
  return Function(source)();
}

test('direct-entry route starts before DOMContentLoaded so manifest hydration overlaps module evaluation', () => {
  const dispatch = functionSource('startViewerRouteLoad');
  assert.match(dispatch, /if \(docParam\)[\s\S]*loadDocMode\(\)/);
  assert.match(dispatch, /else if \(manifestParam\)[\s\S]*loadManifest\(\)/);
  assert.doesNotMatch(loaderSource, /addEventListener\('DOMContentLoaded',[\s\S]*loadDocMode\(\)/);
  assert.match(loaderSource, /\n  startViewerRouteLoad\(\);\n\}\)\(\);\s*$/);
});

test('bootstrap readiness resolves immediately or after a bounded delayed module attach', async () => {
  const { waitForViewerBootstrap } = readinessFunctions();
  const immediate = { bootstrapViewer() {} };
  assert.equal(
    await waitForViewerBootstrap({
      windowLike: { FigmaViewerApp: immediate },
      timeoutMs: 100,
    }),
    immediate,
  );

  let now = 0;
  const delayedWindow = {};
  const delayed = { bootstrapViewer() {} };
  const result = await waitForViewerBootstrap({
    windowLike: delayedWindow,
    timeoutMs: 100,
    pollMs: 10,
    now: () => now,
    wait: async (ms) => {
      now += ms;
      if (now === 20) delayedWindow.FigmaViewerApp = delayed;
    },
  });
  assert.equal(result, delayed);
});

test('bootstrap readiness fails closed after its bounded timeout', async () => {
  const { waitForViewerBootstrap } = readinessFunctions();
  let now = 0;
  await assert.rejects(
    waitForViewerBootstrap({
      windowLike: {},
      timeoutMs: 25,
      pollMs: 10,
      now: () => now,
      wait: async (ms) => { now += ms; },
    }),
    /Viewer bootstrap failed to initialize/,
  );
});

test('every manifest and document bootstrap awaits the same readiness owner', () => {
  const loadManifest = functionSource('loadManifest');
  const loadDocMode = functionSource('loadDocMode');
  assert.equal(
    (loadManifest.match(/await waitForViewerBootstrap\(\)/g) || []).length,
    1,
  );
  assert.equal(
    (loadDocMode.match(/waitForViewerBootstrap\(\)/g) || []).length,
    2,
  );
  assert.equal(
    (loadManifest.match(/await viewerApp\.bootstrapViewer\(/g) || []).length,
    1,
  );
  assert.equal(
    (loadDocMode.match(/await viewerApp\.bootstrapViewer\(/g) || []).length,
    2,
  );
  assert.doesNotMatch(loadManifest, /Viewer bootstrap is not ready yet/);
  assert.doesNotMatch(loadDocMode, /Viewer bootstrap is not ready yet/);
});
