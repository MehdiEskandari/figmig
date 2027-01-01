#!/usr/bin/env node

import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';

const repositoryRoot = path.resolve(process.argv[2] || process.cwd());
const listing = spawnSync(
  'git',
  ['ls-files', '-co', '--exclude-standard', '-z'],
  { cwd: repositoryRoot, encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 },
);
if (listing.status !== 0) {
  process.stderr.write('Unable to enumerate the deployable source tree.\n');
  process.exit(1);
}

const files = listing.stdout
  .toString('utf8')
  .split('\0')
  .filter(Boolean)
  .sort((left, right) => left.localeCompare(right, 'en'));
const hash = createHash('sha256');
for (const relativePath of files) {
  hash.update(relativePath);
  hash.update('\0');
  const absolutePath = path.join(repositoryRoot, relativePath);
  try {
    const stat = await fs.lstat(absolutePath);
    if (stat.isSymbolicLink()) {
      hash.update('symlink\0');
      hash.update(await fs.readlink(absolutePath));
    } else if (stat.isFile()) {
      hash.update('file\0');
      hash.update(await fs.readFile(absolutePath));
    } else {
      hash.update('other\0');
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    hash.update('deleted\0');
  }
  hash.update('\0');
}
process.stdout.write(`${hash.digest('hex')}\n`);
