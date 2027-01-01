import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { build } from 'esbuild';

// Exercise the actual entry and stores. Replacing only React's DOM renderer
// makes root ownership observable without claiming browser/layout coverage.
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL('./src/main.tsx', import.meta.url))],
  bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
  plugins: [{ name: 'image-dialog-bootstrap-renderer', setup(builder) {
    builder.onResolve({ filter: /^react-dom(?:\/client)?$/ }, args => ({ path: args.path, namespace: 'bootstrap-renderer' }));
    builder.onLoad({ filter: /.*/, namespace: 'bootstrap-renderer' }, () => ({
      contents: 'export const createRoot=node=>({render:element=>globalThis.__mounts.push([node.id,element.type.name])}); export const createPortal=element=>element; export const flushSync=callback=>callback();', loader: 'js',
    }));
  } }],
});
const entry = Buffer.from(outputFiles[0].contents).toString();
const plain = value => JSON.parse(JSON.stringify(value));
const empty = { toolbar: '', draw: '', vectorMore: false, imageMore: false, crop: false, cropSubmenu: '' };
function bootstrap(mode) {
  const mounts = [], window = {}, document = {
    activeElement: null,
    documentElement: { dataset: { figmigSurface: mode === 'player' ? 'prototype' : 'design' } },
    getElementById: id => mode === 'missing-host' && id === 'editor-image-dialog-root' ? null : { id, dataset: {} },
  };
  vm.runInNewContext(entry, { window, document, __mounts: mounts, require: createRequire(import.meta.url), module: { exports: {} }, exports: {}, process, console, setTimeout, clearTimeout, AbortController, URL }, { timeout: 10000 });
  return { ui: window.FigmigEditorUI, mounts };
}
function harness() {
  const calls=[],context={scopeKey:'document:actor',pageId:'page',ownerKey:'epoch1',sourceKey:'image',available:true};
  const engine={context(){calls.push('context');return context;},operation(){calls.push('operation');return{action:'',phase:'idle'};},beforeOpen(){calls.push('open');},cancelOperation(){calls.push('cancel');},submit(){calls.push('submit');return false;}};
  return{engine,context,calls};
}
test('actual entry mounts one ImageDialogs owner and honors cold native readiness',()=>{
  const{ui,mounts}=bootstrap('editor'),h=harness();h.context.available=false;ui.connectImageDialog(h.engine);
  assert.equal(mounts.filter(([id,name])=>id==='editor-image-dialog-root'&&name==='ImageDialogs').length,1);
  assert.equal(ui.openImageDialog('edit-prompt'),false);assert.equal(ui.readImageDialogSession(),null);
  h.context.available=true;ui.publishImageDialog();assert.equal(ui.openImageDialog('vectorize'),true);assert.equal(ui.readImageDialogSession().kind,'vectorize');ui.closeImageDialog({restoreFocus:false});assert.equal(ui.readImageDialogSession(),null);assert.equal(h.calls.includes('cancel'),true);
});
for(const mode of ['player','missing-host'])test(`${mode} never reads native dialog ports or opens detached UI`,()=>{
  const{ui,mounts}=bootstrap(mode),h=harness();ui.connectImageDialog(h.engine);ui.publishImageDialog();assert.equal(ui.openImageDialog('edit-prompt'),false);ui.closeImageDialog();assert.equal(ui.readImageDialogSession(),null);assert.deepEqual(h.calls,[]);
  assert.equal(mounts.some(([id])=>id==='editor-image-dialog-root'),false);
  if(mode==='player')assert.deepEqual(plain(mounts),[['editor-inspector-frame-root','PrototypeCommentsShell'],['viewer-comments-shell','CommentsPanel'],['editor-comments-canvas-root','CommentsCanvas'],['share-modal-root','SharingDialog']]);
});
test('HTML contains only the empty host; React owns the dialog shell and all forms',async()=>{
  const html=await readFile(new URL('./index.html',import.meta.url),'utf8');assert.equal((html.match(/id="editor-image-dialog-root"/g)||[]).length,1);assert.equal(html.includes('id="image-tools-modal-root"'),false);assert.equal(html.includes('data-image-toolbar-prompt-form'),false);
});
