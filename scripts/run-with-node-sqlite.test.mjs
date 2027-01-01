import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

const launcherPath = path.resolve(import.meta.dirname, 'run-with-node-sqlite.sh');
const sqliteProgram = [
  'import { DatabaseSync } from "node:sqlite";',
  'const database = new DatabaseSync(":memory:");',
  'database.close();',
  'process.stdout.write(JSON.stringify({ sqlite: true, version: process.versions.node }));',
].join(' ');

function createFixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'figma-parity-node-'));
  const home = path.join(root, 'home');
  const badBin = path.join(root, 'bad-bin');
  const nvmBin = path.join(home, '.nvm', 'versions', 'node', 'v99.0.0', 'bin');
  fs.mkdirSync(badBin, { recursive: true });
  fs.mkdirSync(nvmBin, { recursive: true });
  const badNode = path.join(badBin, 'node');
  fs.writeFileSync(badNode, '#!/bin/sh\nexit 86\n');
  fs.chmodSync(badNode, 0o755);
  fs.symlinkSync(process.execPath, path.join(nvmBin, 'node'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { root, home, badBin };
}

test('launcher skips an incompatible PATH node and finds a compatible nvm runtime', (t) => {
  const fixture = createFixture(t);
  const result = spawnSync(
    launcherPath,
    ['--input-type=module', '--eval', sqliteProgram],
    {
      encoding: 'utf8',
      env: {
        ...process.env,
        HOME: fixture.home,
        PATH: `${fixture.badBin}:/usr/local/bin:/usr/bin:/bin`,
        FIGMA_PARITY_OPS_NODE_BIN: '',
      },
    },
  );

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    sqlite: true,
    version: process.versions.node,
  });
});

test('launcher honors an explicit compatible Node override', (t) => {
  const fixture = createFixture(t);
  const result = spawnSync(
    launcherPath,
    ['--input-type=module', '--eval', sqliteProgram],
    {
      encoding: 'utf8',
      env: {
        ...process.env,
        HOME: path.join(fixture.root, 'empty-home'),
        PATH: `${fixture.badBin}:/usr/bin:/bin`,
        FIGMA_PARITY_OPS_NODE_BIN: process.execPath,
      },
    },
  );

  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).sqlite, true);
});
