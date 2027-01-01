import { setTimeout as delay } from 'node:timers/promises';

export function createAgentClient({
  fetchImpl = globalThis.fetch,
  agentUrl = process.env.FIGMIG_AGENT_URL || 'http://127.0.0.1:8130',
  commandTimeoutMs = Number(process.env.FIGMIG_MCP_COMMAND_TIMEOUT_MS) || 15_000,
} = {}) {
  const timeoutMs = Math.trunc(Math.min(120_000, Math.max(1000, commandTimeoutMs)));
  const base = new URL(agentUrl);
  if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password || base.search || base.hash) {
    throw new Error('FIGMIG_AGENT_URL must be an HTTP(S) base URL without credentials or query parameters.');
  }
  const prefix = base.href.replace(/\/+$/, '');

  async function request(path, { body, signal, timeout = 4000 } = {}) {
    const deadline = AbortSignal.timeout(Math.max(1, Math.ceil(timeout)));
    let response, payload;
    try {
      const options = { signal: signal ? AbortSignal.any([signal, deadline]) : deadline, redirect: 'error' };
      if (body) {
        options.method = 'POST';
        options.headers = { 'Content-Type': 'application/json' };
        options.body = JSON.stringify(body);
        if (Buffer.byteLength(options.body) > 1024 * 1024) throw new RangeError('Command exceeds 1 MiB. Split it into smaller batches.');
      }
      response = await fetchImpl(prefix + path, options);
      payload = await response.json();
    } catch (error) {
      if (signal?.aborted) throw new Error('Request cancelled.');
      if (deadline.aborted) throw new Error('Figmig agent request timed out.');
      if (error instanceof RangeError) throw error;
      if (response) throw new Error(`Invalid Figmig agent response (HTTP ${response.status}). Check FIGMIG_AGENT_URL.`);
      throw new Error(`Cannot reach the agent at ${base.origin}. Run npm run start:agents and open the Figmig editor.`);
    }
    if (!response.ok || !payload || payload.ok === false) {
      throw new Error(payload?.error || `Figmig agent returned HTTP ${response.status}.`);
    }
    return payload;
  }

  async function latest(clientId, signal) {
    const record = await request('/api/agents/context/latest' + (clientId ? '?clientId=' + encodeURIComponent(clientId) : ''), { signal });
    if (!record?.context || !record.clientId || (clientId && record.clientId !== clientId)) {
      throw new Error('No matching viewer. Open a design and use figmig_list_viewers.');
    }
    return record;
  }

  async function status({ clientId, commandId, requestId }, signal) {
    const path = commandId ? '/api/agents/commands/' + encodeURIComponent(commandId)
      : '/api/agents/commands/by-request?' + new URLSearchParams({ clientId, requestId });
    const { command } = await request(path, { signal });
    if (!command || (clientId && command.clientId && command.clientId !== clientId)) throw new Error('No matching command.');
    return command;
  }

  async function run(record, type, payload, signal, requestId) {
    if (record.active === false) throw new Error('This viewer is offline. Reopen the file and call figmig_list_viewers.');
    const { clientId, context, updatedAt } = record;
    const expectedContext = {
      file: context.file, fileId: context.fileId, revision: context.revision,
      pageId: context.page?.id || '', selectionId: context.selection?.id || '', contextUpdatedAt: updatedAt,
    };
    const write = type === 'apply_operations';
    const deadline = Date.now() + timeoutMs;
    let command;
    try {
      ({ command } = await request('/api/agents/commands', {
        body: { clientId, type, payload, expectedContext, timeoutMs, requestId },
        signal, timeout: Math.min(timeoutMs, 4000),
      }));
    } catch (error) {
      if (write) throw new Error(`${error.message} Check figmig_get_command_status with clientId=${clientId} and requestId=${requestId} before retrying.`);
      throw error;
    }
    const id = command?.id;
    if (!id) throw new Error('Figmig did not return a command id.');
    try {
      while (!['complete', 'failed', 'cancelled', 'expired'].includes(command.status)) {
        const remaining = deadline - Date.now();
        if (remaining <= 0) throw new Error('The viewer did not answer in time.');
        ({ command } = await request('/api/agents/commands/' + encodeURIComponent(id), {
          signal, timeout: Math.min(remaining, 4000),
        }));
        if (!command || (command.id && command.id !== id) || (command.clientId && command.clientId !== clientId)) {
          throw new Error('Mismatched command response.');
        }
        if (['pending', 'running'].includes(command.status)) {
          await delay(Math.min(100, Math.max(0, deadline - Date.now())), undefined, { signal });
        } else if (!['complete', 'failed', 'cancelled', 'expired'].includes(command.status)) {
          throw new Error('Unrecognized Figmig command status.');
        }
      }
    } catch (error) {
      await request('/api/agents/commands/' + encodeURIComponent(id) + '/cancel', {
        body: { clientId }, timeout: 1000,
      }).catch(() => {});
      throw new Error(`${error.message} ${write ? 'The write may have run. Check figmig_get_command_status before retrying.' : 'Keep your editor open.'} commandId=${id}`);
    }
    if (command.status !== 'complete') throw new Error(`${command.error || 'Viewer rejected command.'} commandId=${id}`);
    return { commandId: id, result: command.result || {} };
  }

  return { latest, status, run, list: signal => request('/api/agents/contexts', { signal }) };
}
