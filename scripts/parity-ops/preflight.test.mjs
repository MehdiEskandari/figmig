import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  inspectParityOpsProjectConfig,
  REQUIRED_PARITY_OPS_MCP_TOOLS,
  runParityOpsPreflight,
} from './preflight.mjs';

function writeFile(root, relativePath, content = '') {
  const filePath = path.join(root, relativePath);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content);
  return filePath;
}

function createFixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'figma-parity-preflight-'));
  const sourceScript = path.resolve(import.meta.dirname, '..', 'parity-ops-mcp.mjs');
  const sourceLauncher = path.resolve(import.meta.dirname, '..', 'run-with-node-sqlite.sh');
  const sourceStore = path.resolve(import.meta.dirname, 'store.mjs');
  const sourceSeed = path.resolve(import.meta.dirname, 'seed.mjs');
  writeFile(root, 'scripts/parity-ops-mcp.mjs', fs.readFileSync(sourceScript));
  const launcherPath = writeFile(
    root,
    'scripts/run-with-node-sqlite.sh',
    fs.readFileSync(sourceLauncher),
  );
  fs.chmodSync(launcherPath, 0o755);
  writeFile(root, 'scripts/parity-ops/store.mjs', fs.readFileSync(sourceStore));
  writeFile(root, 'scripts/parity-ops/seed.mjs', fs.readFileSync(sourceSeed));
  writeFile(root, 'apps/admin_app/product-maturity.json', '{"capabilities":[]}\n');
  writeFile(root, '.codex/config.toml', `[mcp_servers.parity_ops]
command = "./scripts/run-with-node-sqlite.sh"
args = ["scripts/parity-ops-mcp.mjs"]
cwd = "${root.replaceAll('\\', '\\\\')}"
required = false
default_tools_approval_mode = "auto"
tool_timeout_sec = 30

[mcp_servers.parity_ops.tools.parity_publish_assessment]
approval_mode = "prompt"
`);
  const stateDir = path.join(root, '.state');
  const reportPath = path.join(root, 'docs/operations/parity-ops-progress.md');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { root, stateDir, reportPath };
}

test('preflight verifies the project MCP config and complete tool contract without state events', async (t) => {
  const fixture = createFixture(t);
  const result = await runParityOpsPreflight({
    repoRoot: fixture.root,
    stateDir: fixture.stateDir,
    reportPath: fixture.reportPath,
  });

  assert.equal(result.ready, true);
  assert.equal(result.protocol.serverInfo.name, 'figma-viewer-parity-ops');
  assert.equal(result.protocol.toolCount, REQUIRED_PARITY_OPS_MCP_TOOLS.length);
  assert.deepEqual(result.protocol.missingTools, []);
  assert.ok(result.checks.every((check) => check.status === 'passing'));

  const { ParityOpsStore } = await import('./store.mjs');
  const store = new ParityOpsStore({
    repoRoot: fixture.root,
    stateDir: fixture.stateDir,
    reportPath: fixture.reportPath,
    recoverInterruptedAgents: false,
  });
  t.after(() => store.close());
  assert.equal(store.getDashboard().clients.length, 0);
  assert.equal(store.getDashboard().events.length, 0);
});

test('preflight fails closed when the repo binding or publication approval is unsafe', async (t) => {
  const fixture = createFixture(t);
  writeFile(fixture.root, '.codex/config.toml', `[mcp_servers.parity_ops]
command = "./scripts/run-with-node-sqlite.sh"
args = ["scripts/parity-ops-mcp.mjs"]
cwd = "/tmp/wrong-repo"

[mcp_servers.parity_ops.tools.parity_publish_assessment]
approval_mode = "auto"
`);

  const config = inspectParityOpsProjectConfig(fixture.root);
  assert.equal(config.serverConfigured, true);
  assert.ok(config.problems.some((problem) => problem.includes('cwd must be')));
  assert.ok(config.problems.some((problem) => problem.includes('prompt approval')));

  const result = await runParityOpsPreflight({
    repoRoot: fixture.root,
    stateDir: fixture.stateDir,
    reportPath: fixture.reportPath,
  });
  assert.equal(result.ready, false);
  assert.equal(result.protocol.ok, false);
  assert.ok(result.checks.some((check) => check.id === 'repo-cwd' && check.status === 'failing'));
  assert.ok(result.checks.some((check) =>
    check.id === 'publication-approval' && check.status === 'failing'));
});
