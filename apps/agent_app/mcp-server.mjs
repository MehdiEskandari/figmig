import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const agentUrl = String(process.env.FIGMIG_AGENT_URL || 'http://127.0.0.1:8130').replace(/\/$/, '');
const commandTimeoutMs = Math.max(Number(process.env.FIGMIG_MCP_COMMAND_TIMEOUT_MS) || 15_000, 1_000);

const agentOperationSchema = z.object({
  type: z.enum([
    'rename_selection', 'set_text', 'set_opacity', 'set_visibility', 'set_fill', 'set_position', 'set_size',
    'patch_node', 'create_node', 'delete_node', 'duplicate_node', 'reparent_node',
  ]),
  targetId: z.string().max(300).optional(),
  parentId: z.string().max(300).optional(),
  ref: z.string().max(300).optional(),
  value: z.string().max(20_000).optional(),
  payload: z.string().max(100_000).optional(),
  index: z.number().int().min(-1).max(10_000).optional(),
  x: z.number().finite().min(-1_000_000).max(1_000_000).optional(),
  y: z.number().finite().min(-1_000_000).max(1_000_000).optional(),
  width: z.number().finite().positive().max(100_000).optional(),
  height: z.number().finite().positive().max(100_000).optional(),
});

function commandContent(output, summary) {
  const evidence = output?.evidence;
  const content = [{ type: 'text', text: summary }];
  const imageDataUrl = String(evidence?.imageDataUrl || '');
  const match = imageDataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (match) content.push({ type: 'image', mimeType: match[1], data: match[2] });
  return content;
}

export function createFigmigMcpServer({ fetchImpl = globalThis.fetch } = {}) {
  const server = new McpServer({ name: 'figmig', version: '0.2.0' }, {
    instructions: 'Read the current Figmig context before design work. Capture rendered evidence before and after a canvas change. Apply only bounded structured operations through figmig_apply_operations, then inspect the returned JPEG and repair any visible issue. Never emit or execute arbitrary JavaScript.',
  });

  async function requestAgentJson(pathname, options = {}, timeoutMs = 3_000) {
    const response = await fetchImpl(`${agentUrl}${pathname}`, {
      ...options,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload?.error || `Figmig agent service returned ${response.status}.`);
    return payload;
  }

  async function latestContext(clientId = '') {
    const url = new URL('/api/agents/context/latest', agentUrl);
    if (clientId) url.searchParams.set('clientId', clientId);
    return requestAgentJson(`${url.pathname}${url.search}`);
  }

  async function runViewerCommand({ clientId = '', type, payload, expectedContext }) {
    const created = await requestAgentJson('/api/agents/commands', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId, type, payload, expectedContext }),
    });
    const commandId = created?.command?.id;
    if (!commandId) throw new Error('Figmig did not create a viewer command.');
    const deadline = Date.now() + commandTimeoutMs;
    while (Date.now() < deadline) {
      const status = await requestAgentJson(`/api/agents/commands/${encodeURIComponent(commandId)}`);
      const command = status?.command;
      if (command?.status === 'complete') return command.result || {};
      if (command?.status === 'failed') throw new Error(command.error || 'The Figmig viewer rejected the command.');
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    throw new Error('The Figmig viewer did not answer the MCP command in time. Keep the viewer tab open and retry.');
  }

  server.registerTool('figmig_get_context', {
    title: 'Get current Figmig design context',
    description: 'Return the latest file, page, and selected layer published by the open Figmig viewer.',
    inputSchema: {
      clientId: z.string().max(200).optional().describe('Optional viewer client id. Omit to use the most recently active viewer.'),
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  }, async ({ clientId }) => {
    try {
      const payload = await latestContext(clientId);
      const output = {
        clientId: payload.clientId,
        updatedAt: payload.updatedAt,
        context: payload.context,
      };
      return {
        content: [{ type: 'text', text: JSON.stringify(output, null, 2) }],
        structuredContent: output,
      };
    } catch (error) {
      return {
        isError: true,
        content: [{
          type: 'text',
          text: `Figmig context is unavailable. Start the local agent service and open the Figmig viewer. ${error.message}`,
        }],
      };
    }
  });

  server.registerTool('figmig_capture_evidence', {
    title: 'Capture current Figmig design evidence',
    description: 'Render the active selection as a bounded JPEG so the agent can inspect actual pixels before or after a design task.',
    inputSchema: {
      clientId: z.string().max(200).optional().describe('Optional viewer client id. Omit to use the most recently active viewer.'),
      selectionId: z.string().max(300).optional().describe('Optional selection id safety check. Omit to capture the current selection.'),
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  }, async ({ clientId, selectionId }) => {
    try {
      const current = await latestContext(clientId);
      const activeSelectionId = String(current?.context?.selection?.id || '');
      if (!activeSelectionId) throw new Error('Select a layer in Figmig before capturing evidence.');
      if (selectionId && selectionId !== activeSelectionId) throw new Error('The active Figmig selection changed. Read context again.');
      const output = await runViewerCommand({
        clientId: current.clientId,
        type: 'capture_evidence',
        payload: { selectionId: activeSelectionId },
        expectedContext: {
          selectionId: activeSelectionId,
          pageId: String(current?.context?.page?.id || ''),
          contextUpdatedAt: Number(current?.updatedAt || 0),
        },
      });
      const evidence = output?.evidence || {};
      const structured = {
        clientId: current.clientId,
        selectionId: evidence.selectionId || activeSelectionId,
        selectionName: evidence.selectionName || current?.context?.selection?.name || '',
        width: Number(evidence.width || 0),
        height: Number(evidence.height || 0),
      };
      return {
        content: commandContent(output, JSON.stringify(structured, null, 2)),
        structuredContent: structured,
      };
    } catch (error) {
      return { isError: true, content: [{ type: 'text', text: `Figmig evidence capture failed. ${error.message}` }] };
    }
  });

  server.registerTool('figmig_apply_operations', {
    title: 'Apply bounded operations to the current Figmig selection',
    description: 'Apply structured, history-backed canvas operations to the active selection and return a rendered JPEG of the result for visual verification.',
    inputSchema: {
      clientId: z.string().max(200).optional().describe('Optional viewer client id. Omit to use the most recently active viewer.'),
      expectedSelectionId: z.string().max(300).describe('Selection id returned by figmig_get_context. The command is rejected if selection changed.'),
      operations: z.array(agentOperationSchema).min(1).max(96).describe('Bounded canvas operations. Arbitrary code is never accepted.'),
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
  }, async ({ clientId, expectedSelectionId, operations }) => {
    try {
      const current = await latestContext(clientId);
      const activeSelectionId = String(current?.context?.selection?.id || '');
      if (!activeSelectionId || expectedSelectionId !== activeSelectionId) {
        throw new Error('The active Figmig selection changed. Read context again before applying operations.');
      }
      const output = await runViewerCommand({
        clientId: current.clientId,
        type: 'apply_operations',
        payload: { actions: operations },
        expectedContext: {
          selectionId: activeSelectionId,
          pageId: String(current?.context?.page?.id || ''),
          contextUpdatedAt: Number(current?.updatedAt || 0),
        },
      });
      const evidence = output?.evidence || {};
      const structured = {
        clientId: current.clientId,
        selectionId: evidence.selectionId || activeSelectionId,
        applied: Number(output?.applied || 0),
        rejected: Number(output?.rejected || 0),
        evidence: evidence ? {
          selectionName: evidence.selectionName || '',
          width: Number(evidence.width || 0),
          height: Number(evidence.height || 0),
        } : null,
      };
      return {
        content: commandContent(output, JSON.stringify(structured, null, 2)),
        structuredContent: structured,
      };
    } catch (error) {
      return { isError: true, content: [{ type: 'text', text: `Figmig canvas update failed. ${error.message}` }] };
    }
  });

  server.registerTool('figmig_get_capabilities', {
    title: 'Get Figmig agent capabilities',
    description: 'Describe the current Figmig Codex integration and its safety boundaries.',
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  }, async () => {
    const output = {
      context: ['file', 'page', 'selection'],
      chat: 'The Figmig Agents panel talks to the server-side Codex SDK.',
      evidence: 'figmig_capture_evidence returns a bounded rendered JPEG for pixel-level review.',
      writes: 'figmig_apply_operations applies only allowlisted structured operations to the current selection with history and selection checks.',
      arbitraryCode: 'Never accepted or executed by the Figmig MCP bridge.',
      network: 'Disabled for embedded Codex turns by default.',
    };
    return {
      content: [{ type: 'text', text: JSON.stringify(output, null, 2) }],
      structuredContent: output,
    };
  });

  return server;
}

export async function startMcpServer() {
  const server = createFigmigMcpServer();
  await server.connect(new StdioServerTransport());
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startMcpServer().catch((error) => {
    console.error('[figmig-mcp] failed', error);
    process.exitCode = 1;
  });
}
