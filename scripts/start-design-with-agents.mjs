import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const children = [
  spawn('python3', ['apps/converter_app/server.py'], { cwd: repoRoot, stdio: 'inherit' }),
  spawn(process.execPath, ['apps/agent_app/server.mjs'], { cwd: repoRoot, stdio: 'inherit' }),
];

let stopping = false;
function stop(signal = 'SIGTERM') {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (!child.killed) child.kill(signal);
  }
}

for (const child of children) {
  child.once('error', (error) => {
    console.error('[figmig-local] failed to start a service', error);
    process.exitCode = 1;
    stop();
  });
  child.once('exit', (code, signal) => {
    if (!stopping && (code !== 0 || signal)) {
      console.error(`[figmig-local] service exited (${signal || `code ${code}`})`);
      process.exitCode = code || 1;
      stop();
    }
  });
}

process.once('SIGINT', () => stop('SIGINT'));
process.once('SIGTERM', () => stop('SIGTERM'));
