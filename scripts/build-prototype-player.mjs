#!/usr/bin/env node

import { promises as fs } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(scriptDirectory, '..');
const defaultOutputPath = path.join(
  repositoryRoot,
  '.figmig-cache',
  'prototype-player',
  'viewer-app.js',
);

function requestedOutputPath(argv = process.argv.slice(2)) {
  const outputIndex = argv.indexOf('--outfile');
  if (outputIndex < 0) return defaultOutputPath;
  const requested = String(argv[outputIndex + 1] || '').trim();
  if (!requested) throw new Error('--outfile requires a path.');
  return path.resolve(repositoryRoot, requested);
}

export async function buildPrototypePlayer({ outputPath = defaultOutputPath } = {}) {
  const resolvedOutputPath = path.resolve(outputPath);
  await fs.mkdir(path.dirname(resolvedOutputPath), { recursive: true });

  const result = await esbuild.build({
    absWorkingDir: repositoryRoot,
    bundle: true,
    charset: 'utf8',
    define: { __FIGMIG_PRODUCTION__: 'false' },
    entryPoints: ['apps/viewer_app/viewer-app.js'],
    external: ['/vendor/*'],
    format: 'esm',
    legalComments: 'none',
    metafile: true,
    minify: true,
    outfile: resolvedOutputPath,
    platform: 'browser',
    sourcemap: false,
    target: ['es2020'],
    treeShaking: true,
  });

  const outputBytes = result.metafile.outputs[
    path.relative(repositoryRoot, resolvedOutputPath).split(path.sep).join('/')
  ]?.bytes ?? (await fs.stat(resolvedOutputPath)).size;
  return {
    inputCount: Object.keys(result.metafile.inputs).length,
    outputBytes,
    outputPath: resolvedOutputPath,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await buildPrototypePlayer({ outputPath: requestedOutputPath() });
  process.stdout.write(
    `[prototype-player] ${result.inputCount} modules -> ${result.outputBytes} bytes at ${path.relative(repositoryRoot, result.outputPath)}\n`,
  );
}
