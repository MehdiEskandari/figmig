import path from 'node:path';
import { rm, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const scriptFile = fileURLToPath(import.meta.url);
const repositoryRoot = path.resolve(path.dirname(scriptFile), '..');
const defaultOutput = path.join(repositoryRoot, 'apps/login_app/react-dist');

export async function buildAuthReact(outDir = defaultOutput, { watch = false, production = false } = {}) {
  const resolvedOutput = path.resolve(outDir);
  if (!resolvedOutput.startsWith(`${repositoryRoot}${path.sep}`)
      || path.basename(resolvedOutput) !== 'react-dist') {
    throw new Error(`Refusing unsafe Auth build directory: ${resolvedOutput}`);
  }
  await rm(resolvedOutput, { recursive: true, force: true });
  await mkdir(resolvedOutput, { recursive: true });
  const login = await build({
    configFile: path.join(repositoryRoot, 'apps/login_app/vite.config.mts'),
    define: { __FIGMIG_PRODUCTION__: JSON.stringify(production) },
    build: { outDir: resolvedOutput, emptyOutDir: false, ...(watch ? { watch: {} } : {}) },
  });
  const invite = await build({
    configFile: path.join(repositoryRoot, 'apps/login_app/vite.config.mts'),
    define: { __FIGMIG_PRODUCTION__: JSON.stringify(production) },
    build: {
      outDir: resolvedOutput, emptyOutDir: false, ...(watch ? { watch: {} } : {}),
      lib: {
        entry: path.join(repositoryRoot, 'apps/login_app/src/invite-main.tsx'),
        name: 'FigmigAccountEntry', fileName: () => 'invite-react.js', cssFileName: 'invite-react',
      },
    },
  });
  return [login, invite];
}

if (process.argv[1] && path.resolve(process.argv[1]) === scriptFile) {
  await buildAuthReact(defaultOutput, { watch: process.argv.includes('--watch') });
}
