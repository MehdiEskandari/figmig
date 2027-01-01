import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createVectorToolbeltNativePorts } from './vector-toolbelt-native-ports.js';
const { outputFiles } = await build({ stdin: {
  contents: "export {VectorSimplifyControls} from './src/components/molecules/VectorSimplifyControls';export {VectorOffsetControls} from './src/components/molecules/VectorOffsetControls';export {VectorToolbeltActions} from './src/components/molecules/VectorToolbeltActions';export {createElement} from 'react';export {renderToStaticMarkup} from 'react-dom/server';",
  resolveDir: fileURLToPath(new URL('..', import.meta.url)),
}, bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic',
  banner: { js: `import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` },
});
const ui = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
export function renderVectorControls(kind) {
  const active = { id: 1, kind, range: { min: -30, max: 30, step: .01 }, value: 2, join: 'miter', canConfirm: true }, noop = () => {};
  const controls = kind === 'simplify'
    ? ui.createElement(ui.VectorSimplifyControls, { value: 3, onValue: noop })
    : ui.createElement(ui.VectorOffsetControls, { active, numberDraft: '2', onNumber: noop, onSettle: noop, onValue: noop, onJoin: noop });
  return ui.renderToStaticMarkup(controls) + ui.renderToStaticMarkup(ui.createElement(ui.VectorToolbeltActions, { kind, canConfirm: true, onCancel: noop, onConfirm: noop }));
}

/** Actual domain ports with explicit injected record/history services. Mounted
 * native Paper, history, persistence and reload are separately browser-tested. */
export function nativePortsHarness() {
  const original = { id: 'vector', type: 'VECTOR', vectorPaths: [{ svgPath: 'M 0 0 L 5 5 Z' }], privateMetadata: { retained: true } };
  const preview = { ...structuredClone(original), vectorPaths: [{ svgPath: 'M 0 0 L 7 7 Z' }] };
  let node = original, historySuppressed = false, realtimeSuppressed = false;
  const undo = [], redo = ['retained-redo'], publications = [], mirrors = [], persisted = [];
  const ports = createVectorToolbeltNativePorts({ readNode: () => node, equivalent: (a, b) => JSON.stringify(a) === JSON.stringify(b), canWrite: () => true,
    syncRecord: (_, value) => { if (!historySuppressed) throw new Error('unowned history');node = value;if (!realtimeSuppressed) mirrors.push(value);return true; },
    suppressHistory: action => { historySuppressed = true;try { return action(); } finally { historySuppressed = false; } },
    suppressRealtime: action => { realtimeSuppressed = true;try { return action(); } finally { realtimeSuppressed = false; } },
    captureHistory: () => ({ undo: undo.slice(), redo: redo.slice() }), restoreHistory: cursor => { undo.splice(0, undo.length, ...cursor.undo);redo.splice(0, redo.length, ...cursor.redo); },
    pushHistory: label => { undo.push({ label, node: structuredClone(node) });redo.splice(0); },
    mirror: (_, value) => mirrors.push(value), refresh: () => publications.push(node), persist: () => persisted.push(node), report: () => {},
  });
  return { original, preview, ports, undo, redo, publications, mirrors, persisted, node: () => node };
}
