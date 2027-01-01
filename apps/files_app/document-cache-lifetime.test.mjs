import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

test('a retired collection cannot write its cache after IndexedDB finishes opening', async () => {
  const source = await readFile(new URL('./modules/infra/api.js', import.meta.url), 'utf8');
  const start = source.indexOf('async function idbSet('), end = source.indexOf('\nasync function idbDeleteByPrefix', start);
  let openDatabase, current = true, transactions = 0;
  const opened = new Promise(resolve => { openDatabase = resolve; });
  const context = vm.createContext({ idbOpen: () => opened });
  vm.runInContext(source.slice(start, end), context);
  const retired = context.idbSet('documents', 'old-account-list', ['private-row'], () => current);
  current = false;
  openDatabase({ transaction() { transactions++; throw Error('A retired read must not start a transaction'); } });
  await retired;
  assert.equal(transactions, 0);

  const writes = [];
  context.idbOpen = async () => ({ transaction() {
    transactions++;
    const transaction = { objectStore: () => ({ put(value) { writes.push(value); queueMicrotask(() => transaction.oncomplete()); } }) };
    return transaction;
  } });
  await context.idbSet('documents', 'current-account-list', ['confirmed-row'], () => true);
  assert.equal(transactions, 1);
  assert.equal(writes[0].key, 'current-account-list');
  assert.deepEqual(writes[0].data, ['confirmed-row']);
});

test('project cache separates accounts and ignores old workspace-only rows', async () => {
  const source = await readFile(new URL('./modules/infra/api.js', import.meta.url), 'utf8');
  const start = source.indexOf('async function getCachedProjects('), end = source.indexOf('\nasync function invalidateProjectsCache', start);
  const cache = new Map([['workspace|live', { data: ['unscoped private row'] }]]);
  const context = vm.createContext({ idbGet: async (_, key) => cache.get(key), idbSet: async (_, key, data, current) => { if (current()) cache.set(key, { data }); } });
  vm.runInContext(source.slice(start, end), context);
  assert.equal(await context.getCachedProjects('workspace', 'first', false), null);
  await context.putCachedProjects('workspace', 'first', false, ['first private row'], () => true);
  assert.equal(await context.getCachedProjects('workspace', 'second', false), null);
  await context.putCachedProjects('workspace', 'second', false, ['second private row'], () => true);
  assert.deepEqual(await context.getCachedProjects('workspace', 'first', false), ['first private row']);
  assert.deepEqual(await context.getCachedProjects('workspace', 'second', false), ['second private row']);
  assert.equal(await context.getCachedProjects('workspace', '', false), null);
});
