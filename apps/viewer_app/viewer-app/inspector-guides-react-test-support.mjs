import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const { outputFiles } = await build({ stdin: {
  contents: "export {InspectorGuidesHost} from './src/features/inspector-guides/host';export {createStore} from 'zustand/vanilla';export {createElement} from 'react';export {renderToStaticMarkup} from 'react-dom/server';",
  resolveDir: fileURLToPath(new URL('..', import.meta.url)),
}, bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic',
plugins: [{ name: 'guide-static-portals', setup(builder) {
  builder.onResolve({ filter: /^react-dom$/ }, args => args.importer.endsWith('/inspector-guides/host.tsx')
    ? { path: 'guide-portal', namespace: 'guide-static' } : undefined);
  builder.onLoad({ filter: /.*/, namespace: 'guide-static' }, () => ({ contents: 'export const createPortal = children => children;' }));
} }],
banner: { js: `import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});const document={body:null};` } });
const { InspectorGuidesHost, createStore, createElement, renderToStaticMarkup } = await import(
  `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`,
);

/** The installed React host, with an initial read-only presentation snapshot.
 * Browser fixtures exercise portals, focus, interaction and native transport. */
export function renderGuideSnapshot(snapshot, menu = null) {
  const store = createStore(() => ({ token: 'guide-fixture', snapshot, menu, query: '', expanded: true, menuPositions: {} }));
  return renderToStaticMarkup(createElement(InspectorGuidesHost, { store }));
}
