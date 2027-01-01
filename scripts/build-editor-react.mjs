import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const scriptFile = fileURLToPath(import.meta.url);
const repositoryRoot = path.resolve(path.dirname(scriptFile), '..');
const defaultOutput = path.join(repositoryRoot, 'apps/viewer_app/react-dist');

export async function buildEditorReact(outDir = defaultOutput, { watch = false } = {}) {
  const resolvedOutput = path.resolve(outDir);
  if (!resolvedOutput.startsWith(`${repositoryRoot}${path.sep}`)
      || path.basename(resolvedOutput) !== 'react-dist') {
    throw new Error(`Refusing unsafe Editor build directory: ${resolvedOutput}`);
  }
  return build({
    configFile: path.join(repositoryRoot, 'apps/viewer_app/vite.config.mts'),
    build: { outDir: resolvedOutput, ...(watch ? { watch: {} } : {}) },
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === scriptFile) {
  await buildEditorReact(defaultOutput, { watch: process.argv.includes('--watch') });
}
