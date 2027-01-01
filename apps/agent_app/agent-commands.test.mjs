import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { duplexPair } from 'node:stream';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createFigmigMcpServer } from './mcp-server.mjs';
import { createFigmigCodexBridge } from '../viewer_app/figmig-codex-bridge.js';
import { readAgentDesign } from '../viewer_app/viewer-app/agent-design-reader.js';
import { prepareAgentsOperations } from '../viewer_app/viewer-app/agents-operation-plan.js';
import { AgentContextStore } from './context-store.mjs';
import { createAgentHttpServer } from './server.mjs';

const context = {
  file: 'Design.fig', fileId: 'file-1', revision: 'r1',
  page: { id: 'page-1', name: 'Home', type: 'PAGE' },
  selection: { id: 'card', name: 'Card', type: 'FRAME', text: 'Confidential', width: 40 },
};
const expectedContext = {
  file: context.file, fileId: context.fileId, revision: context.revision,
  pageId: context.page.id, selectionId: context.selection.id,
};
const payload = { actions: [{ type: 'set_opacity', targetId: 'card', value: '0.91' }] };
const write = { clientId: 'a', type: 'apply_operations', payload, expectedContext };
const read = { clientId: 'a', type: 'read_design', expectedContext };
const next = '/commands/next?clientId=a';

async function temporaryStore(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'figmig-agent-commands-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return new AgentContextStore(path.join(dir, 'state.json'));
}

// Use Node's HTTP parser and real request/response streams without binding a port.
function duplexFetch(store) {
  const server = createAgentHttpServer({ store });
  return async (url, { method = 'GET', body = '' } = {}) => {
    const { pathname, search } = new URL(url);
    const [client, socket] = duplexPair();
    server.emit('connection', socket);
    const request = [
      `${method} ${pathname}${search} HTTP/1.1`,
      'Host: localhost', 'Connection: close', 'Content-Type: application/json',
      `Content-Length: ${Buffer.byteLength(body)}`, '', body,
    ].join('\r\n');
    client.write(request);
    const chunks = [];
    for await (const chunk of client) chunks.push(chunk);
    const [headers, text] = Buffer.concat(chunks).toString('utf8').split('\r\n\r\n');
    return new Response(text, { status: Number(headers.split(' ')[1]) });
  };
}

function transport(store) {
  const request = duplexFetch(store);
  return async (route, body, status = 200) => {
    const response = await request('http://localhost/api/agents' + route, body === undefined
      ? {} : { method: 'POST', body: JSON.stringify(body) });
    const data = await response.json();
    assert.equal(response.status, status, `${route} ${data.error || ''}`);
    return data;
  };
}

test('discovery lists only live viewers, keeps focus order and omits design contents', async t => {
  const store = await temporaryStore(t);
  const api = transport(store);
  const required = await api(next);
  assert.equal(required.contextRequired, true);
  await api('/context', { clientId: 'a', context: {
    ...context, scene: Array.from({ length: 181 }, (_, n) => ({ id: 'id-' + n, text: '字'.repeat(2000) })),
  } });
  const a = await api('/context/latest?clientId=a');
  assert.equal(a.context.scene.length, 180);
  assert.equal(a.context.sceneTruncated, true);
  assert.equal(a.context.fileId, 'file-1');
  assert.equal(a.context.revision, 'r1');
  await api('/context', { clientId: 'b', context });
  await api(next);
  const list = (await api('/contexts')).contexts;
  assert.deepEqual(list.map(r => r.clientId), ['b', 'a']);
  assert.deepEqual(list[1].selection, { id: 'card', name: 'Card', type: 'FRAME' });
  assert.equal(list[1].updatedAt, a.updatedAt);
  assert.ok(list[1].lastSeenAt);
  assert.equal(JSON.stringify(list).includes('Confidential'), false);
  assert.equal('scene' in list[1], false);
  store.lastSeen.set('b', Date.now() - 90_001);
  assert.equal((await api('/context/latest')).clientId, 'a');
  assert.equal((await api('/commands/next?clientId=b')).contextRequired, true);
  await api('/context', { clientId: 'a', context: { file: 'x'.repeat(2 * 1024 * 1024) } }, 413);
});

test('read_design is pinned to one viewer and guards the file, page, selection and revision', async t => {
  const store = await temporaryStore(t);
  const api = transport(store);
  await store.setContext('a', context);
  await store.setContext('b', context);
  await api('/commands/next', undefined, 400);
  await api('/commands', { ...read, clientId: '' }, 400);
  for (const key of Object.keys(expectedContext)) {
    await api('/commands', { ...read, expectedContext: { ...expectedContext, [key]: 'other' } }, 409);
  }
  const { command } = await api('/commands', { ...read, timeoutMs: 999_999 }, 202);
  assert.equal(command.expiresAt - command.createdAt, 120_000);
  assert.equal((await api('/commands/next?clientId=b')).command, null);
  const resultPath = '/commands/' + command.id + '/result';
  await api(resultPath, { clientId: 'a', result: {} }, 409);
  assert.equal((await api(next)).command.id, command.id);
  await api(resultPath, { clientId: 'b', result: {} }, 409);
  await api(resultPath, { result: {} }, 400);
  const completion = { clientId: 'a', result: { nodes: [{ id: 'card' }] } };
  await api(resultPath, completion);
  await api(resultPath, completion);
  await api(resultPath, { clientId: 'a', result: { nodes: [] } }, 409);
  assert.deepEqual((await api('/commands/' + command.id)).command.result, completion.result);
  const stale = await store.enqueueCommand(read);
  await store.setContext('a', { ...context, fileId: 'same-name-new-file' });
  await store.setContext('a', context);
  assert.equal(await store.takeNextCommand('a'), null);
  assert.match((await store.getCommand(stale.id)).error, /fileId/);
});

test('a write is never leased twice and retries across a changed revision retain one result', async t => {
  const store = await temporaryStore(t);
  const api = transport(store);
  await store.setContext('a', context);
  const input = { ...write, requestId: 'request-1', timeoutMs: 50_000 };
  const [a, b] = await Promise.all([api('/commands', input, 202), api('/commands', input, 202)]);
  assert.equal(a.command.id, b.command.id);
  const command = (await api(next)).command;
  assert.equal(command.id, a.command.id);
  const second = await store.enqueueCommand(read);
  store.commands.get(command.id).leaseAt -= 16_000;
  assert.equal((await api(next)).command, null);
  await api('/commands/' + command.id + '/result', { clientId: 'a', result: { applied: 1 } });
  const latest = { ...context, revision: 'r2' };
  await store.setContext('a', latest);
  assert.equal((await store.getCommand(second.id)).status, 'failed');
  const retry = await api('/commands', { ...input, expectedContext: { ...expectedContext, revision: 'r2' } }, 202);
  assert.equal(retry.command.id, command.id);
  assert.equal(retry.command.result.applied, 1);
  const byRequest = await api('/commands/by-request?clientId=a&requestId=request-1');
  assert.deepEqual(byRequest, await api('/commands/' + command.id));
  await api('/commands/by-request?clientId=b&requestId=request-1', undefined, 404);
  await api('/commands', { ...input, payload: { actions: [{ type: 'another_action' }] } }, 409);
  assert.equal((await api(next)).command, null);
  const restarted = transport(new AgentContextStore(store.filePath));
  assert.deepEqual((await restarted('/contexts')).contexts, []);
  assert.equal((await restarted(next)).contextRequired, true);
  await restarted('/context', { clientId: 'a', context: latest });
  const prior = (await restarted('/commands', input, 202)).command;
  assert.equal(prior.id, command.id);
  assert.equal(prior.outcomeUnknown, true);
  assert.match(prior.error, /unknown/);
  assert.equal((await restarted(next)).command, null);
  assert.doesNotMatch(await readFile(store.filePath, 'utf8'), /set_opacity/);
});

test('expired or cancelled commands cannot dispatch or overwrite a terminal status', async t => {
  const store = await temporaryStore(t);
  const api = transport(store);
  await store.setContext('a', context);
  for (const claimed of [false, true]) {
    for (const expired of [false, true]) {
      const queued = await store.enqueueCommand(write);
      assert.equal(queued.expiresAt - queued.createdAt, 15_000);
      if (claimed) assert.equal((await api(next)).command.id, queued.id);
      if (expired) store.commands.get(queued.id).expiresAt = Date.now() - 1;
      else {
        const route = '/commands/' + queued.id + '/cancel';
        await api(route, { clientId: 'b' }, 409);
        await api(route, { clientId: 'a' });
      }
      assert.equal((await api(next)).command, null);
      const status = (await api('/commands/' + queued.id)).command;
      assert.equal(status.status, 'failed');
      assert.equal(status.outcomeUnknown, claimed);
      assert.match(status.error, claimed ? /unknown/ : /before dispatch/);
      await api('/commands/' + queued.id + '/result', { clientId: 'a', result: { applied: 1 } }, 409);
    }
  }
});

test('empty-page creation requires all published guards and explicit consent', async t => {
  const store = await temporaryStore(t);
  await store.setContext('a', { ...context, selection: null });
  const empty = { ...write, expectedContext: { ...expectedContext, selectionId: '' } };
  await assert.rejects(store.enqueueCommand(empty), { statusCode: 409 });
  const create = { ...empty, payload: { createOnEmptyPage: true, actions: [{ type: 'create_node', parentId: context.page.id }] } };
  for (const key of Object.keys(expectedContext)) {
    const guard = { ...create.expectedContext };
    delete guard[key];
    await assert.rejects(store.enqueueCommand({ ...create, expectedContext: guard }), { statusCode: 409 });
  }
  await store.setContext('a', { ...context, selection: null, scene: [context.selection] });
  await assert.rejects(store.enqueueCommand(create), { statusCode: 409 });
  await store.setContext('a', { ...context, selection: null });
  const command = await store.enqueueCommand(create);
  assert.equal((await store.takeNextCommand('a')).id, command.id);
  await store.setContext('a', context);
  await assert.rejects(store.enqueueCommand({ ...create, expectedContext }), { statusCode: 409 });
});

test('oversize results do not publish partial successes and queue pressure cannot evict live work', async t => {
  const store = await temporaryStore(t);
  await store.setContext('a', context);
  const queued = await store.enqueueCommand(write);
  await store.takeNextCommand('a');
  await assert.rejects(store.completeCommand(queued.id, {
    clientId: 'a', result: { image: 'a'.repeat(7 * 1024 * 1024) },
  }), { statusCode: 413 });
  assert.equal((await store.getCommand(queued.id)).outcomeUnknown, true);
  const queue = await Promise.all(Array.from({ length: 100 }, () => store.enqueueCommand(read)));
  await assert.rejects(store.enqueueCommand(read), { statusCode: 429 });
  assert.equal((await store.takeNextCommand('a')).id, queue[0].id);
});

test('one initial load, atomic saves and write recovery preserve earlier contexts and threads', async t => {
  const store = await temporaryStore(t);
  await store.setThread('thread', 'persisted');
  const nextStore = new AgentContextStore(store.filePath);
  await Promise.all([nextStore.getThread('thread'), nextStore.setContext('a', context), nextStore.setContext('b', context)]);
  const restored = new AgentContextStore(store.filePath);
  assert.equal((await restored.getThread('thread')).codexThreadId, 'persisted');
  assert.equal((await restored.getContext('a')).active, false);
  assert.equal((await restored.getContext('b')).context.file, context.file);
  const realPath = restored.filePath;
  restored.filePath = path.join(realPath, 'bad-parent.json');
  await assert.rejects(restored.setContext('broken', context));
  restored.filePath = realPath;
  assert.equal(await restored.getContext('broken'), null);
  await restored.setContext('c', context);
  assert.equal((await restored.getContext('c')).active, true);
  await writeFile(realPath, '{invalid');
  await assert.rejects(new AgentContextStore(realPath).setContext('d', context));
  assert.equal(await readFile(realPath, 'utf8'), '{invalid');
});

test('MCP pins design reads and applies one revision-checked write through the viewer bridge', async t => {
  const request = duplexFetch(await temporaryStore(t));
  const viewer = createFigmigCodexBridge({ fetchImpl: request, clientId: 'a' });
  const other = createFigmigCodexBridge({ fetchImpl: request, clientId: 'b' });
  const card = { ...context.selection, pageId: context.page.id, parentId: context.page.id, fill: '#abcdef' };
  const env = {
    page: context.page, selectedId: card.id, nodeById: new Map([[card.id, card]]),
    childrenById: new Map([[card.pageId, [card.id]]]),
  };
  await viewer.publishContext(context);
  await other.publishContext({ ...context, fileId: 'file-2' });
  let writes = 0;
  // Poll both bridges immediately on creation instead of relying on browser timers.
  const fetchImpl = async (url, options) => {
    const response = await request(url, options);
    if (response.status !== 202) return response;
    assert.equal(await other.nextCommand(), null);
    const command = await viewer.nextCommand();
    if (!command) return response;
    let result;
    if (command.type === 'read_design') {
      result = readAgentDesign(env, command.payload);
    } else {
      const plan = prepareAgentsOperations(command.payload.actions, {
        rootId: card.id, pageId: card.pageId, nodeById: env.nodeById, isLocked: () => false,
      });
      for (const patch of plan) Object.assign(env.nodeById.get(patch.targetId), JSON.parse(patch.payload));
      writes++;
      await viewer.publishContext({ ...context, revision: 'r2', selection: card });
      result = { applied: plan.length, rejected: 0 };
    }
    await viewer.completeCommand(command.id, { result });
    return response;
  };
  const server = createFigmigMcpServer({ fetchImpl, commandTimeoutMs: 2000 });
  const client = new Client({ name: 'figmig-integration', version: '1.0.0' });
  const [front, back] = InMemoryTransport.createLinkedPair();
  t.after(async () => { await client.close(); await server.close(); });
  await Promise.all([server.connect(back), client.connect(front)]);
  const call = (name, args) => client.callTool({ name, arguments: args });
  const run = async (name, args) => {
    const reply = await call(name, args);
    assert.ok(!reply.isError, reply.content[0]?.text);
    return reply.structuredContent;
  };
  const pin = { clientId: 'a', expectedFileId: 'file-1', expectedPageId: 'page-1', expectedRevision: 'r1' };
  assert.deepEqual((await run('figmig_list_viewers', {})).viewers.map(v => v.clientId), ['b', 'a']);
  const search = await run('figmig_search_nodes', { ...pin, query: 'card' });
  const design = await run('figmig_get_design_context', { ...pin, nodeId: search.nodes[0].id, language: 'none' });
  assert.equal(design.nodes[0].fills[0].color, card.fill);
  const edit = { ...pin, expectedSelectionId: card.id, operations: payload.actions, requestId: 'write-1' };
  const receipt = await run('figmig_apply_operations', edit);
  assert.equal(card.opacity, 0.91);
  const stale = await call('figmig_apply_operations', { ...edit, requestId: 'stale' });
  assert.equal(stale.isError, true);
  assert.match(stale.content[0].text, /revision changed/);
  const status = await run('figmig_get_command_status', { clientId: 'a', requestId: edit.requestId });
  assert.equal(status.commandId, receipt.commandId);
  assert.equal(status.applied, 1);
  const retry = await run('figmig_apply_operations', { ...edit, expectedRevision: 'r2' });
  assert.equal(retry.commandId, receipt.commandId);
  assert.equal(writes, 1);
});
