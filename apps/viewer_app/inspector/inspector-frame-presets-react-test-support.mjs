import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const { outputFiles } = await build({
  stdin: {
    contents: "export * from './src/features/inspector-frame-presets/store';export * from './src/components/organisms/InspectorFramePresets';export {createElement} from 'react';export {renderToStaticMarkup} from 'react-dom/server';",
    resolveDir: fileURLToPath(new URL('..', import.meta.url)),
  },
  bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic',
  banner: { js: `import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` },
});
export const framePresetsReactApi = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);

/** SSR reads the currently published state, matching the mounted browser owner. */
export function renderFramePresets(store) {
  return framePresetsReactApi.renderToStaticMarkup(framePresetsReactApi.createElement(
    framePresetsReactApi.InspectorFramePresets, { store: { ...store, getInitialState: store.getState } },
  ));
}
