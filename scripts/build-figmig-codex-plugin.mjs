import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputDirectory = path.join(repoRoot, 'plugins', 'figmig-codex', 'scripts');
const outputFile = path.join(outputDirectory, 'mcp-server.mjs');

await mkdir(outputDirectory, { recursive: true });
await build({
  entryPoints: [path.join(repoRoot, 'apps', 'agent_app', 'mcp-server.mjs')],
  outfile: outputFile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: ['node18'],
  sourcemap: false,
  legalComments: 'inline',
});

console.log(`[figmig-plugin] bundled MCP server: ${path.relative(repoRoot, outputFile)}`);
