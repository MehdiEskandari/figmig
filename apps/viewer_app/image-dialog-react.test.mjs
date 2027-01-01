import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createImageDialogReactAdapter } from './viewer-app/image-dialog-react-adapter.js';
import { createImageToolbarOperationController } from './viewer-app/image-toolbar-operation-controller.js';
const { outputFiles } = await build({ stdin: { contents: `export {createImageDialogStore,imageDialogStore} from './src/features/image-dialog/store'; export {ImageDialogs} from './src/components/organisms/ImageDialogs'; export {ImagePromptForm} from './src/components/molecules/ImagePromptForm'; export {ImageVectorForm} from './src/components/molecules/ImageVectorForm'; export {renderToStaticMarkup} from 'react-dom/server'; export {createElement} from 'react';`, resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic', banner: { js: `import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` } });
const { createImageDialogStore, imageDialogStore, ImageDialogs, ImagePromptForm, ImageVectorForm, renderToStaticMarkup, createElement } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
function harness(options = {}) {
  const body = { isConnected: true }, focus = { activeElement: body, body }, state = { context: { scopeKey: 'document:actor', pageId: 'page', ownerKey: 'editable:design:epoch1', sourceKey: 'image:fill0:record1', available: true }, operation: { action: '', phase: 'idle' } };
  const calls = [], store = createImageDialogStore({ focusEnvironment: () => focus });
  const engine = { context: () => state.context, operation: () => state.operation, beforeOpen: () => calls.push('before'), cancelOperation: () => calls.push('cancel'), submit: (...args) => { calls.push(args); return options.submit?.(...args) ?? false; }, failed: error => calls.push(['error', error.message]) };
  store.getState().connect(engine); return { store, state, calls, engine, focus };
}
test('dialog owns same-source drafts, preserves explicit zero threshold and resets private drafts on scope/source changes', () => {
  const h = harness(), s = () => h.store.getState(); assert.equal(s().open('edit-prompt'), true); s().setPrompt('private <prompt>'); s().close(); s().open('edit-prompt'); assert.equal(s().prompt, 'private <prompt>');
  s().close(); s().open('vectorize'); s().setVectorMode('black-white'); s().setColorCount(99); s().setThreshold(0); assert.equal(s().colorCount, 16); assert.equal(s().threshold, 0);
  h.state.context = { ...h.state.context, sourceKey: 'replacement' }; s().publish(); assert.equal(s().dialog, null); assert.equal(s().prompt, ''); assert.equal(s().threshold, 50);
  s().open('edit-prompt'); s().setPrompt('new private prompt'); h.state.context = { ...h.state.context, pageId: 'other' }; s().publish(); assert.equal(s().prompt, ''); assert.equal(s().dialog, null);
});
test('unavailable, unsupported image and disconnected engines cannot open or submit', async () => {
  const h = harness(); h.state.context.available = false; assert.equal(h.store.getState().open('vectorize'), false); assert.equal(await h.store.getState().submit(), false);
  h.state.context.available = true; h.state.context.sourceKey = ''; assert.equal(h.store.getState().open('edit-prompt'), false);
  h.store.getState().disconnect(); assert.equal(h.store.getState().ready, false); assert.equal(h.store.getState().open('vectorize'), false); assert.equal(h.calls.length, 0);
});
test('single-shot submission freezes the selected payload and blocks draft changes while pending', async () => {
  const wait = deferred(), h = harness({ submit: () => wait.promise }), s = () => h.store.getState();
  s().open('vectorize'); s().setVectorMode('black-white'); s().setThreshold(0); s().setColorCount(4);
  const pending = s().submit(); s().setThreshold(99); s().setVectorMode('full-color'); assert.equal(await s().submit(), false);
  const [command, operation] = h.calls.find(Array.isArray); assert.deepEqual(command, { kind: 'vectorize', mode: 'black-white', colorCount: 4, threshold: 0 }); assert.equal(Object.isFrozen(command), true); assert.equal(operation.isCurrent(), true);
  wait.resolve(true); assert.equal(await pending, true); assert.equal(s().dialog, null); assert.equal(s().busy, false); assert.equal(operation.isCurrent(), false);
});
test('cancel/reopen fences an abort-ignoring older result without clearing the new draft or busy owner', async () => {
  const first = deferred(), second = deferred(); let request = 0; const h = harness({ submit: () => ++request === 1 ? first.promise : second.promise }), s = () => h.store.getState();
  s().open('edit-prompt'); s().setPrompt('old'); const old = s().submit(); s().close(); s().open('edit-prompt'); s().setPrompt('new'); const current = s().submit();
  first.resolve(true); assert.equal(await old, false); assert.equal(s().prompt, 'new'); assert.equal(s().busy, true); assert.equal(s().dialog.kind, 'edit-prompt');
  second.resolve(false); assert.equal(await current, false); assert.equal(s().busy, false); assert.equal(s().prompt, 'new');
});
test('page ABA and permission/source replacement during preparation retire the captured request', async () => {
  for (const change of [state => { state.context = { ...state.context, ownerKey: 'editable:design:epoch2' }; }, state => { state.context = { ...state.context, available: false }; }, state => { state.context = { ...state.context, sourceKey: 'new-record' }; }]) {
    const wait = deferred(), h = harness({ submit: () => wait.promise }), s = () => h.store.getState(); s().open('vectorize'); const pending = s().submit(), context = h.calls.find(Array.isArray)[1];
    change(h.state); s().publish(); assert.equal(context.isCurrent(), false); assert.equal(s().dialog, null); wait.resolve(true); assert.equal(await pending, false);
  }
});
test('actual native operation own-commit publication can replace the source and complete without cancelling itself', async () => {
  const h = harness(), s = () => h.store.getState(), calls = [];
  let captured, operation = { action: '', phase: 'idle' };
  const native = createImageToolbarOperationController({
    captureTarget: context => { captured = context; return { documentId: '', canUpload: false, isCurrent: context.isCurrent, canFinish: context.canFinish }; },
    readSource: async () => ({ canvas: { width: 32, height: 24 } }), trace: async () => ({ vectorPaths: [{ svgPath: 'M0 0H32V24Z' }] }),
    commitVector() { operation = { action: 'vectorize', phase: 'committing' }; h.state.context = { ...h.state.context, sourceKey: '' }; s().publish(); assert.equal(s().dialog.kind, 'vectorize'); assert.equal(captured.canFinish(), true); calls.push('native commit'); return { id: 'image', type: 'VECTOR', vectorPaths: [] }; },
    beginUi() { operation = { action: 'vectorize', phase: 'preparing' }; }, finishUi() { operation = { action: '', phase: 'idle' }; s().publish(); calls.push('native finish'); },
  });
  s().connect({ ...h.engine, operation: () => operation, submit: (command, context) => native.vectorize(command, context), cancelOperation: () => { calls.push('cancel'); native.cancel(); } });
  s().open('vectorize'); assert.equal(await s().submit(), true); assert.deepEqual(calls, ['native commit', 'native finish']); assert.equal(s().dialog, null); assert.equal(s().busy, false);
});
test('current rejected commands keep their draft and announce error; retired rejections remain silent', async () => {
  const wait = deferred(), h = harness({ submit: () => wait.promise }), s = () => h.store.getState(); s().open('edit-prompt'); s().setPrompt('keep'); const pending = s().submit(); wait.reject(new Error('private decode failed')); assert.equal(await pending, false); assert.equal(s().prompt, 'keep'); assert.equal(s().busy, false); assert.equal(s().error, 'private decode failed');
  const stale = deferred(); h.engine.submit = () => stale.promise; const next = s().submit(); s().close(); stale.reject(new Error('must stay silent')); await next; assert.equal(s().error, ''); assert.equal(h.calls.filter(value => Array.isArray(value) && value[0] === 'error').length, 1);
});
test('late old completion cannot act after disconnect/reconnect', async () => {
  const wait = deferred(), h = harness({ submit: () => wait.promise }), s = () => h.store.getState(); s().open('vectorize'); const old = s().submit(); s().disconnect(); s().connect(h.engine); s().open('edit-prompt'); s().setPrompt('current'); wait.resolve(true); await old; assert.equal(s().dialog.kind, 'edit-prompt'); assert.equal(s().prompt, 'current');
});
test('scheduled suggestion and return focus honor intervening user focus', () => {
  const h = harness(), s = () => h.store.getState(), trigger = { isConnected: true }, external = { isConnected: true }; h.focus.activeElement = trigger;
  s().open('edit-prompt', { returnFocus: trigger }); s().setPrompt('suggestion', { focus: true }); const first = s().focus; assert.equal(s().canApplyFocus(first.id), true);
  h.focus.activeElement = external; assert.equal(s().canApplyFocus(first.id), false); s().consumeFocus(first.id); assert.equal(s().focus, null);
  s().close(); const closing = s().focus; h.focus.activeElement = h.focus.body; assert.equal(s().canApplyFocus(closing.id), true); h.focus.activeElement = trigger; assert.equal(s().canApplyFocus(closing.id), false);
});
test('real form callbacks preserve controlled draft, zero threshold and native form submission', () => {
  const calls = [], prompt = ImagePromptForm({ prompt: 'warm', busy: false, onPrompt: v => calls.push(v), onSuggestion: v => calls.push(v), onSubmit: () => calls.push('submit') });
  prompt.props.onSubmit({ preventDefault: () => calls.push('prevent') }); prompt.props.children[0].props.children[1].props.onChange({ target: { value: '<safe>' } }); assert.deepEqual(calls, ['prevent', 'submit', '<safe>']);
  const vector = ImageVectorForm({ mode: 'black-white', colorCount: 8, threshold: 0, busy: false, onMode: v => calls.push(v), onColors: v => calls.push(v), onThreshold: v => calls.push(v), onSubmit: () => {} });
  vector.props.children[1].props.children[1].props.onChange({ target: { value: '0' } }); assert.equal(calls.at(-1), 0);
});
test('actual Atomic modal SSR retains native classes/controls and adds shared accessible dialog ownership', () => {
  const h = harness(); imageDialogStore.getInitialState = imageDialogStore.getState; imageDialogStore.getState().connect(h.engine); imageDialogStore.getState().open('edit-prompt'); imageDialogStore.getState().setPrompt('<warm & sharp>');
  const prompt = renderToStaticMarkup(createElement(ImageDialogs)); assert.match(prompt, /data-editor-image-dialog="react"/); assert.match(prompt, /role="dialog"/); assert.match(prompt, /aria-modal="true"/); assert.match(prompt, /&lt;warm &amp; sharp&gt;/); assert.equal((prompt.match(/data-image-toolbar-prompt-suggestion=/g) || []).length, 4); assert.doesNotMatch(prompt, /Upgrade|Starter plan|Professional/);
  imageDialogStore.getState().close(); imageDialogStore.getState().open('vectorize'); imageDialogStore.getState().setVectorMode('black-white'); imageDialogStore.getState().setThreshold(0);
  const vector = renderToStaticMarkup(createElement(ImageDialogs)); assert.match(vector, /data-image-toolbar-vector-threshold/); assert.match(vector, /<output>0%<\/output>/); assert.doesNotMatch(vector, /data-image-toolbar-vector-colors/); assert.equal((vector.match(/name="image-vector-mode"/g) || []).length, 3); imageDialogStore.getState().disconnect();
});
test('native adapter passes detached typed options and revalidates source/capability before native invocation', async () => {
  const h = harness(), s = () => h.store.getState(), calls = [];
  const adapter = createImageDialogReactAdapter({ getContext: () => h.state.context, getOperation: () => h.state.operation, beforeOpen: () => {}, cancelOperation: () => {}, submitPrompt: (...args) => { calls.push(args); return true; }, submitVector: (...args) => { calls.push(args); return true; }, editorUi: { connectImageDialog: owner => s().connect(owner), publishImageDialog: () => s().publish(), openImageDialog: (...args) => s().open(...args), closeImageDialog: options => s().close(options), readImageDialogSession: () => s().session() } });
  adapter.open('vectorize'); s().setVectorMode('grayscale'); s().setColorCount(12); assert.equal(await s().submit(), true); assert.deepEqual(calls[0][0], { mode: 'grayscale', colorCount: 12, threshold: .5 }); assert.equal(Object.isFrozen(calls[0][0]), true); assert.equal(adapter.session(), null);
  h.state.context.available = false; assert.equal(adapter.open('edit-prompt'), false); assert.equal(calls.length, 1);
  assert.throws(() => createImageDialogReactAdapter({ editorUi: {} }), /could not load/);
});

test('repeated closed unavailable publication is silent and a replaced unreported source cannot claim old success', async () => {
  const h = harness(), s = () => h.store.getState(); h.state.context.available = false; s().publish(); let publications = 0; h.store.subscribe(() => publications++);
  for (let i = 0; i < 100; i++) s().publish(); assert.equal(publications, 0);
  h.state.context.available = true; const held = deferred(); h.engine.submit = () => held.promise; s().open('edit-prompt'); s().setPrompt('private old source'); const pending = s().submit();
  // An abort-ignoring continuation must not use a missing native publication as
  // permission to report success for another image.
  h.state.context = { ...h.state.context, sourceKey: 'externally-replaced-image' }; held.resolve(true);
  assert.equal(await pending, false); assert.equal(s().dialog, null); assert.equal(s().prompt, ''); assert.equal(s().focus, null);
});
