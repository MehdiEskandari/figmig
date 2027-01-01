import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createInspectorFillPresentation } from './inspector-fill-presentation.js';

// Test-only rendering of the shipped Atomic section. Retired HTML factories
// must not remain production dependencies merely to serve as test oracles.
const { outputFiles } = await build({
  stdin: {
    contents: `export { InspectorFillSection } from './src/components/organisms/InspectorFillSection';
      export { createElement } from 'react'; export { renderToStaticMarkup } from 'react-dom/server';`,
    resolveDir: fileURLToPath(new URL('..', import.meta.url)),
  },
  bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic',
  banner: { js: `import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` },
});
const api = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const callbacks = { command() {}, field() {}, scrub() {}, reorder() {} };

export function createFillSectionTestRenderer(deps) {
  const projector = createInspectorFillPresentation({ ...deps, clamp: deps.clamp || deps.utils.clamp });
  const readSection = (node, input = {}, ui = {}) => projector.read({ active: true, editable: true, node, ...input }, ui);
  return {
    readSection,
    renderSection(node, input = {}, ui = {}) {
      return api.renderToStaticMarkup(api.createElement(api.InspectorFillSection, {
        snapshot: readSection(node, input, ui), callbacks,
      }));
    },
  };
}
