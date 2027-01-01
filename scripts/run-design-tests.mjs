// Some integration suites load a user-supplied import at module evaluation.
// Only those exact suites are conditional. Missing test code always fails.
import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const load = name => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const args = process.argv.slice(2);
const files = args.includes('--editor') ? load('editor-react-tests.json') : args;
const optional = new Map();
for (const [fixture, suites] of Object.entries(load('local-design-tests.json'))) {
  for (const suite of suites) optional.set(suite, fixture);
}
const selected = files.filter(path => {
  if (!existsSync(path)) throw new Error('Missing test file: ' + path);
  if (args.includes('--unit') && path.endsWith('/inspector-paint-definition-portal.test.mjs')) {
    console.log('SKIP browser test:', path);
    return false;
  }
  const fixture = optional.get(path);
  if (!fixture || existsSync(fixture)) return true;
  console.log('SKIP', path, '(requires local import ' + fixture + ')');
  return false;
});
if (selected.length) {
  const result = spawnSync(process.execPath, ['--test', ...selected], { stdio: 'inherit' });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}
