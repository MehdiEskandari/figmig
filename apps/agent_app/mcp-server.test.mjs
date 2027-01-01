import assert from 'node:assert/strict';
import test from 'node:test';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { createFigmigMcpServer } from './mcp-server.mjs';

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
    'figmig_get_capabilities',
    'figmig_get_context',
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
