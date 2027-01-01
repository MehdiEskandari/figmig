import assert from 'node:assert/strict';
import test from 'node:test';
import { createCapturedExportOperation, exportOperationIsCurrent, waitForExportTurn } from './export-operation.js';

test('observed scope replacement permanently retires an export, including an ABA return', () => {
  let context = { available: true, actor: 'a', page: 'p', revision: 1 };
  const operation = createCapturedExportOperation(() => context);
  assert.equal(exportOperationIsCurrent(operation), true);
  context = { ...context, actor: 'b' };
  assert.equal(operation.isCurrent(), false);assert.equal(operation.signal.aborted, true);
  context.actor = 'a';assert.equal(operation.isCurrent(), false);
});

test('parent abort, unavailable capture and exceptional context reads fail closed', () => {
  const parent = new AbortController(), operation = createCapturedExportOperation(() => ({ available: true }), { signal: parent.signal });
  parent.abort();assert.equal(operation.signal.aborted, true);assert.equal(operation.isCurrent(), false);
  assert.equal(createCapturedExportOperation(() => ({ available: false })).isCurrent(), false);
  assert.equal(createCapturedExportOperation(() => ({ available: true }), { signal: parent.signal }).isCurrent(), false);
  let throws = false;
  const failing = createCapturedExportOperation(() => { if (throws) throw new Error('scope unavailable');return { key: 'a' }; });
  throws = true;assert.equal(failing.isCurrent(), false);throws = false;assert.equal(failing.isCurrent(), false);
  assert.equal(exportOperationIsCurrent({}), false);assert.equal(exportOperationIsCurrent(), true);
});

test('retiring a timed export wait cancels its timer immediately', async () => {
  const operation = createCapturedExportOperation(() => ({ key: 'a' }));
  const wait = waitForExportTurn(30000, operation);
  operation.cancel();
  await assert.rejects(wait, { name: 'AbortError' });
  await assert.rejects(async () => waitForExportTurn(0, operation), { name: 'AbortError' });
});
