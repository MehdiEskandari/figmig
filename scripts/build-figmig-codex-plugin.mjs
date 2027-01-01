import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputDirectory = path.join(repoRoot, 'plugins', 'figmig-codex', 'scripts');
const outputFile = path.join(outputDirectory, 'mcp-server.mjs');

await mkdir(outputDirectory, { recursive: true });
const { outputFiles } = await build({
  write: false,
  entryPoints: [path.join(repoRoot, 'apps', 'agent_app', 'mcp-server.mjs')],
  outfile: outputFile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: ['node18'],
  sourcemap: false,
  legalComments: 'inline',
});

// Zod embeds generated source with whitespace-only lines in the tracked bundle.
await writeFile(outputFile, outputFiles[0].text.replace(/^[ \t]+$/gm, ''));

console.log(`[figmig-plugin] bundled MCP server: ${path.relative(repoRoot, outputFile)}`);
