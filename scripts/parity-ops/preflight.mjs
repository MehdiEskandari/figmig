import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { pathToFileURL } from 'node:url';

export const REQUIRED_PARITY_OPS_MCP_TOOLS = [
  'parity_dashboard',
  'parity_get_goal',
  'parity_create_goal',
  'parity_update_goal',
  'parity_create_task',
  'parity_update_task',
  'parity_add_todo',
  'parity_update_todo',
  'parity_add_evidence',
  'parity_record_validation',
  'parity_set_task_assessment',
  'parity_complete_task',
  'parity_start_agent',
  'parity_claim_handoff',
  'parity_agent_heartbeat',
  'parity_agent_inbox',
  'parity_request_decision',
  'parity_ack_directive',
  'parity_publish_assessment',
];

function stripTomlComment(value) {
  let quoted = false;
  let escaped = false;
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (character === '\\' && quoted) {
      escaped = true;
      continue;
    }
    if (character === '"') {
      quoted = !quoted;
      continue;
    }
    if (character === '#' && !quoted) return value.slice(0, index).trim();
  }
  return value.trim();
}

function parseTomlValue(rawValue) {
  const value = stripTomlComment(rawValue);
  if (!value) return '';
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (/^-?\d+(?:\.\d+)?$/.test(value)) return Number(value);
  if (value.startsWith('"') || value.startsWith('[')) {
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  }
  return value;
}

function parseTomlTables(content) {
  const tables = new Map();
  let current = '';
  content.split(/\r?\n/).forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return;
    const table = trimmed.match(/^\[([^\]]+)\]$/);
    if (table) {
      current = table[1].trim();
      if (!tables.has(current)) tables.set(current, {});
      return;
    }
    const assignment = trimmed.match(/^([A-Za-z0-9_.-]+)\s*=\s*(.+)$/);
    if (!assignment || !current) return;
    tables.get(current)[assignment[1]] = parseTomlValue(assignment[2]);
  });
  return tables;
}

export function inspectParityOpsProjectConfig(repoRoot) {
  const resolvedRoot = path.resolve(repoRoot);
  const configPath = path.join(resolvedRoot, '.codex', 'config.toml');
  const result = {
    path: configPath,
    exists: fs.existsSync(configPath),
    serverConfigured: false,
    command: '',
    commandPath: '',
    expectedCommandPath: path.join(resolvedRoot, 'scripts', 'run-with-node-sqlite.sh'),
    launcherConfigured: false,
    launcherExists: false,
    args: [],
    cwd: '',
    scriptPath: '',
    scriptExists: false,
    publicationApprovalMode: '',
    problems: [],
  };
  if (!result.exists) {
    result.problems.push('Project MCP config is missing at .codex/config.toml.');
    return result;
  }

  const tables = parseTomlTables(fs.readFileSync(configPath, 'utf8'));
  const server = tables.get('mcp_servers.parity_ops');
  if (!server) {
    result.problems.push('The parity_ops MCP server is not configured.');
    return result;
  }

  result.serverConfigured = true;
  result.command = typeof server.command === 'string' ? server.command : '';
  result.args = Array.isArray(server.args) ? server.args.map(String) : [];
  result.cwd = path.resolve(
    typeof server.cwd === 'string' && server.cwd ? server.cwd : resolvedRoot,
  );
  result.commandPath = result.command && result.command.includes('/')
    ? path.resolve(result.cwd, result.command)
    : '';
  result.launcherConfigured = result.commandPath === result.expectedCommandPath;
  try {
    fs.accessSync(result.expectedCommandPath, fs.constants.X_OK);
    result.launcherExists = true;
  } catch {
    result.launcherExists = false;
  }
  const scriptArgument = result.args.find((argument) => /parity-ops-mcp\.mjs$/.test(argument)) || '';
  result.scriptPath = scriptArgument
    ? path.resolve(result.cwd, scriptArgument)
    : path.join(resolvedRoot, 'scripts', 'parity-ops-mcp.mjs');
  result.scriptExists = fs.existsSync(result.scriptPath);
  const publication = tables.get('mcp_servers.parity_ops.tools.parity_publish_assessment') || {};
  result.publicationApprovalMode = typeof publication.approval_mode === 'string'
    ? publication.approval_mode
    : '';

  if (!result.command) result.problems.push('The parity_ops MCP command is missing.');
  if (!result.launcherConfigured) {
    result.problems.push('The parity_ops MCP command must use scripts/run-with-node-sqlite.sh.');
  }
  if (!result.launcherExists) {
    result.problems.push(`The Parity Ops Node launcher is missing or not executable: ${result.expectedCommandPath}`);
  }
  if (!result.args.length) result.problems.push('The parity_ops MCP arguments are missing.');
  if (result.cwd !== resolvedRoot) {
    result.problems.push(`The parity_ops MCP cwd must be ${resolvedRoot}.`);
  }
  if (!result.scriptExists) {
    result.problems.push(`The parity_ops MCP script does not exist: ${result.scriptPath}`);
  }
  if (result.publicationApprovalMode !== 'prompt') {
    result.problems.push('parity_publish_assessment must require prompt approval.');
  }
  return result;
}

function waitForExit(child, timeoutMs = 1000) {
  if (child.exitCode !== null) return Promise.resolve();
  return Promise.race([
    new Promise((resolve) => child.once('exit', resolve)),
    new Promise((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
}

export async function probeParityOpsMcp(options = {}) {
  const repoRoot = path.resolve(options.repoRoot || process.cwd());
  const config = options.config || inspectParityOpsProjectConfig(repoRoot);
  if (config.problems.length) {
    return {
      ok: false,
      serverInfo: null,
      toolCount: 0,
      tools: [],
      missingTools: [...REQUIRED_PARITY_OPS_MCP_TOOLS],
      error: config.problems[0],
    };
  }

  const child = spawn(config.command, config.args, {
    cwd: config.cwd,
    env: {
      ...process.env,
      FIGMA_PARITY_OPS_PROBE: '1',
      ...(options.stateDir ? { FIGMA_PARITY_OPS_STATE_DIR: path.resolve(options.stateDir) } : {}),
      ...(options.reportPath ? { FIGMA_PARITY_OPS_REPORT_PATH: path.resolve(options.reportPath) } : {}),
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const reader = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
  const messages = new Map();
  const waiters = new Set();
  let stderr = '';
  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString();
  });
  reader.on('line', (line) => {
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    if (message.id != null) messages.set(message.id, message);
    waiters.forEach((resolve) => resolve());
    waiters.clear();
  });

  const timeoutMs = Number(options.timeoutMs || 5000);
  let nextId = 1;
  async function call(method, params = {}) {
    const id = nextId++;
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const response = messages.get(id);
      if (response) {
        if (response.error) throw new Error(response.error.message);
        return response.result;
      }
      if (child.exitCode !== null) {
        throw new Error(`MCP probe exited with code ${child.exitCode}.${stderr ? ` ${stderr.trim()}` : ''}`);
      }
      await new Promise((resolve) => {
        waiters.add(resolve);
        setTimeout(() => {
          waiters.delete(resolve);
          resolve();
        }, 50);
      });
    }
    throw new Error(`MCP probe timed out while calling ${method}.`);
  }

  try {
    const initialized = await call('initialize', {
      protocolVersion: '2024-11-05',
      clientInfo: { name: 'parity-ops-preflight', version: '1.0.0' },
    });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
    const listed = await call('tools/list');
    const tools = Array.isArray(listed.tools)
      ? listed.tools.map((tool) => String(tool.name || '')).filter(Boolean)
      : [];
    const missingTools = REQUIRED_PARITY_OPS_MCP_TOOLS.filter((name) => !tools.includes(name));
    return {
      ok: initialized.serverInfo?.name === 'figma-viewer-parity-ops' && missingTools.length === 0,
      serverInfo: initialized.serverInfo || null,
      toolCount: tools.length,
      tools,
      missingTools,
      error: missingTools.length ? `Missing MCP tools: ${missingTools.join(', ')}` : '',
    };
  } catch (error) {
    return {
      ok: false,
      serverInfo: null,
      toolCount: 0,
      tools: [],
      missingTools: [...REQUIRED_PARITY_OPS_MCP_TOOLS],
      error: error.message || 'MCP preflight failed.',
    };
  } finally {
    reader.close();
    child.stdin.end();
    await waitForExit(child);
    if (child.exitCode === null) child.kill('SIGTERM');
    await waitForExit(child);
    if (child.exitCode === null) child.kill('SIGKILL');
  }
}

export async function runParityOpsPreflight(options = {}) {
  const repoRoot = path.resolve(options.repoRoot || process.cwd());
  const config = inspectParityOpsProjectConfig(repoRoot);
  const protocol = await probeParityOpsMcp({
    ...options,
    repoRoot,
    config,
  });
  const checks = [
    {
      id: 'project-config',
      label: 'Project MCP config',
      status: config.exists && config.serverConfigured ? 'passing' : 'failing',
      detail: config.exists && config.serverConfigured
        ? path.relative(repoRoot, config.path)
        : config.problems[0] || 'Missing configuration.',
    },
    {
      id: 'repo-cwd',
      label: 'Repository binding',
      status: config.cwd === repoRoot ? 'passing' : 'failing',
      detail: config.cwd || 'No cwd configured.',
    },
    {
      id: 'node-runtime',
      label: 'Node SQLite runtime',
      status: config.launcherConfigured && config.launcherExists ? 'passing' : 'failing',
      detail: config.launcherConfigured && config.launcherExists
        ? path.relative(repoRoot, config.expectedCommandPath)
        : config.problems.find((problem) => problem.includes('Node launcher')
          || problem.includes('MCP command must use')) || 'Runtime launcher is unavailable.',
    },
    {
      id: 'mcp-script',
      label: 'MCP executable',
      status: config.scriptExists ? 'passing' : 'failing',
      detail: config.scriptPath || 'No MCP script configured.',
    },
    {
      id: 'publication-approval',
      label: 'Publication approval',
      status: config.publicationApprovalMode === 'prompt' ? 'passing' : 'failing',
      detail: config.publicationApprovalMode || 'No approval override configured.',
    },
    {
      id: 'mcp-protocol',
      label: 'MCP protocol',
      status: protocol.ok ? 'passing' : 'failing',
      detail: protocol.ok
        ? `${protocol.serverInfo?.name || 'server'} ${protocol.serverInfo?.version || ''}`.trim()
        : protocol.error,
    },
    {
      id: 'tool-contract',
      label: 'Agent tool contract',
      status: protocol.ok && protocol.missingTools.length === 0 ? 'passing' : 'failing',
      detail: protocol.ok
        ? `${protocol.toolCount} tools verified`
        : protocol.missingTools.length
          ? `Missing ${protocol.missingTools.length} required tool(s).`
          : protocol.error,
    },
  ];
  return {
    ready: checks.every((check) => check.status === 'passing'),
    checkedAt: new Date().toISOString(),
    config,
    protocol,
    checks,
    problems: [
      ...config.problems,
      ...(protocol.ok || !protocol.error ? [] : [protocol.error]),
    ],
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runParityOpsPreflight().then((result) => {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    if (!result.ready) process.exitCode = 1;
  }).catch((error) => {
    process.stderr.write(`[parity-ops-preflight] ${error.stack || error.message}\n`);
    process.exitCode = 1;
  });
}
