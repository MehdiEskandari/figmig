import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { publishStaticAssets } from './static-assets.mjs';

test('shared theme bootstrap is fingerprinted and available offline for both editor entry points', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'figmig-theme-release-'));
  t.after(() => fs.rm(dir, {recursive:true, force:true}));
  const inputs = {'runtime-config.js':'window.config={};','files/files-theme.js':'window.theme="system";'};
  for (const route of ['design','proto']) {
    inputs[route+'/index.html'] = '<head><script src="../files/files-theme.js"></script><link rel="stylesheet" href="./viewer.css"></head>';
    inputs[route+'/viewer.css'] = ':root{color-scheme:light dark}';
    inputs[route+'/offline-service-worker.js'] = 'self.addEventListener("fetch",()=>{});';
  }
  for (const [name, value] of Object.entries(inputs)) { await fs.mkdir(path.dirname(path.join(dir,name)),{recursive:true}); await fs.writeFile(path.join(dir,name),value); }
  const release = await publishStaticAssets(dir);
  const theme = release.assets['/files/files-theme.js'];
  assert.ok(theme);
  for (const route of ['design','proto']) {
    const html = await fs.readFile(path.join(dir,route,'index.html'),'utf8');
    assert.ok(html.includes(theme));
    const worker = await fs.readFile(path.join(dir,route,'offline-service-worker.js'),'utf8');
    const embedded = JSON.parse(worker.match(/^const FIGMIG_SHELL_RELEASE=(.*);\n/)[1]);
    assert.ok(embedded.core.includes(theme), route+' precaches the first-paint preference');
    assert.ok(embedded.assets.includes(theme), route+' allows the shared asset on offline fetch');
  }
});
