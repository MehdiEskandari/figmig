import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const scriptFile = fileURLToPath(import.meta.url);
const repositoryRoot = path.resolve(path.dirname(scriptFile), '..');
const defaultOutput = path.join(repositoryRoot, 'apps/files_app/react-dist');

export async function buildFilesReact(outDir = defaultOutput, { watch = false } = {}) {
  const resolvedOutput = path.resolve(outDir);
  if (!resolvedOutput.startsWith(`${repositoryRoot}${path.sep}`)
      || path.basename(resolvedOutput) !== 'react-dist') {
    throw new Error(`Refusing unsafe Files build directory: ${resolvedOutput}`);
  }
  return build({
    configFile: path.join(repositoryRoot, 'apps/files_app/vite.config.mts'),
    build: { outDir: resolvedOutput, ...(watch ? { watch: {} } : {}) },
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === scriptFile) {
  await buildFilesReact(defaultOutput, { watch: process.argv.includes('--watch') });
}
