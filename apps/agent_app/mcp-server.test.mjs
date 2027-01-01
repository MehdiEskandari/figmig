import assert from 'node:assert/strict';
import test from 'node:test';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { createFigmigMcpServer } from './mcp-server.mjs';
import { normalizeMcpOperations } from './mcp-operations.mjs';

test('only embedded raster fills get the extra wire budget, shared by the batch', () => {
  const patch = fields => ({ type: 'patch_node', targetId: 'item', payload: JSON.stringify(fields) });
  const image = bytes => patch({ fill: { type: 'IMAGE', dataUrl: 'data:image/jpeg;base64,' + Buffer.alloc(bytes).toString('base64') } });
  const valid = [image(700 * 1024)];
  assert.deepEqual(normalizeMcpOperations(valid, 'item'), valid);
  assert.throws(() => normalizeMcpOperations([image(350 * 1024), image(350 * 1024 + 1)], 'item'), /700 KiB/);
  assert.throws(() => normalizeMcpOperations(Array(9).fill(image(3)), 'item'), /eight images/);
  assert.throws(() => normalizeMcpOperations([patch({ fill: { type: 'IMAGE', dataUrl: 'https:\/\/example.org/a.png' } })], 'item'), /base64/);
  assert.throws(() => normalizeMcpOperations([patch({ name: 'x'.repeat(100001) })], 'item'), /100,000/);
});

test('Figmig MCP exposes context, rendered evidence, and bounded write tools', async (t) => {
  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      clientId: 'viewer-mcp',
      updatedAt: 123,
      context: { file: 'Design.fig', selection: { id: '2', name: 'Button', type: 'FRAME' } },
    }),
  });
  const server = createFigmigMcpServer({ fetchImpl });
  const client = new Client({ name: 'figmig-test', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  t.after(async () => {
    await client.close();
    await server.close();
  });

  const tools = await client.listTools();
  assert.deepEqual(tools.tools.map((tool) => tool.name).sort(), [
    'figmig_apply_operations',
    'figmig_capture_evidence',
    'figmig_create_on_empty_page',
    'figmig_get_capabilities',
    'figmig_get_command_status',
    'figmig_get_context',
    'figmig_get_design_context',
    'figmig_get_metadata',
    'figmig_get_screenshot',
    'figmig_get_variable_defs',
    'figmig_list_viewers',
    'figmig_search_nodes',
  ]);
  assert.equal(tools.tools.find((tool) => tool.name === 'figmig_get_context').annotations.readOnlyHint, true);
  assert.equal(tools.tools.find((tool) => tool.name === 'figmig_capture_evidence').annotations.readOnlyHint, true);
  assert.equal(tools.tools.find((tool) => tool.name === 'figmig_apply_operations').annotations.readOnlyHint, false);
  assert.equal(tools.tools.find((tool) => tool.name === 'figmig_apply_operations').annotations.destructiveHint, true);

  const result = await client.callTool({ name: 'figmig_get_context', arguments: {} });
  assert.equal(result.structuredContent.context.selection.name, 'Button');
});

test('Figmig MCP waits for viewer evidence and returns the rendered image after a write', async (t) => {
  const commandBodies = [];
  let commandCount = 0;
  const fetchImpl = async (url, options = {}) => {
    const parsed = new URL(url);
    if (parsed.pathname === '/api/agents/context/latest') {
      return new Response(JSON.stringify({
        clientId: 'viewer-live',
        updatedAt: 321,
        context: {
          file: 'Design.fig',
          page: { id: 'page-1', name: 'Home' },
          selection: { id: 'node-1', name: 'Card', type: 'FRAME' },
        },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (parsed.pathname === '/api/agents/commands' && options.method === 'POST') {
      commandBodies.push(JSON.parse(options.body));
      commandCount += 1;
      return new Response(JSON.stringify({ command: { id: `command-${commandCount}` } }), { status: 202 });
    }
    if (parsed.pathname.startsWith('/api/agents/commands/')) {
      const isApply = parsed.pathname.endsWith('2');
      return new Response(JSON.stringify({
        command: {
          status: 'complete',
          result: {
            applied: isApply ? 1 : 0,
            rejected: 0,
            evidence: {
              selectionId: 'node-1',
              selectionName: 'Card',
              width: 320,
              height: 180,
              imageDataUrl: 'data:image/jpeg;base64,YWZ0ZXI=',
            },
          },
        },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify({ error: 'unexpected request' }), { status: 404 });
  };
  const server = createFigmigMcpServer({ fetchImpl });
  const client = new Client({ name: 'figmig-test', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  t.after(async () => {
    await client.close();
    await server.close();
  });

  const capture = await client.callTool({ name: 'figmig_capture_evidence', arguments: {} });
  assert.equal(capture.structuredContent.selectionId, 'node-1');
  assert.equal(capture.content[1].type, 'image');
  assert.equal(capture.content[1].mimeType, 'image/jpeg');

  const update = await client.callTool({
    name: 'figmig_apply_operations',
    arguments: {
      expectedSelectionId: 'node-1',
      operations: [{ type: 'set_opacity', targetId: 'node-1', value: '0.97' }],
    },
  });
  assert.equal(update.structuredContent.applied, 1);
  assert.equal(update.content[1].type, 'image');
  assert.equal(commandBodies[0].type, 'capture_evidence');
  assert.equal(commandBodies[1].type, 'apply_operations');
  assert.equal(commandBodies[1].expectedContext.selectionId, 'node-1');
});

test('unscoped multi-viewer writes, stale revisions and malformed payloads never reach the queue', async (t) => {
  const calls = [];
  const server = createFigmigMcpServer({ fetchImpl: async url => {
    calls.push(url);
    return Response.json({ clientId: 'live', activeViewerCount: 2, context: {
      selection: { id: '1:2' }, fileId: 'f', revision: '2', page: { id: '1:1' },
    } });
  } });
  const client = new Client({ name: 'figmig-test', version: '1' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(b), client.connect(a)]);
  t.after(async () => { await client.close(); await server.close(); });
  const edit = { expectedSelectionId: '1:2', operations: [{ type: 'set_opacity', value: 0.6 }] };
  for (const [extra, expected] of [
    [{}, /Multiple editors/],
    [{ clientId: 'live', expectedRevision: '1' }, /revision changed/],
    [{ clientId: 'live', operations: [{ type: 'patch_node', targetId: '1:2', payload: '{' }] }, /Invalid JSON/],
    [{ clientId: 'live', operations: [{ type: 'create_node', ref: 'new:a', parentId: 'new:b', payload: {} }] }, /created earlier/],
    [{ clientId: 'live', operations: [{ type: 'set_size', width: 120 }] }, /width and height/],
    [{ clientId: 'live', operations: [{ type: 'set_size', width: -1, height: 20 }] }, /invalid|small|number/i],
  ]) {
    const result = await client.callTool({ name: 'figmig_apply_operations', arguments: { ...edit, ...extra } });
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, expected);
  }
  assert.ok(calls.every(url => url.includes('/context/latest')));
});
