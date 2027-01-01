import test from 'node:test';
import assert from 'node:assert/strict';
import { imageDialogStore as store, ImageDialogs, renderToStaticMarkup, createElement } from '../image-dialog-test-support.mjs';
function setup() {
  let action = '', cancels = 0;
  store.getState().connect({context:()=>({scopeKey:'doc',pageId:'page',ownerKey:'editable',sourceKey:'image',available:true}),operation:()=>({action,phase:action?'preparing':'idle'}),beforeOpen(){action='';},cancelOperation(){cancels++;action='';},submit:()=>false});
  return {busy:value=>{action=value;store.getState().publish();},cancels:()=>cancels,html:()=>{const initial=store.getInitialState;store.getInitialState=store.getState;try{return renderToStaticMarkup(createElement(ImageDialogs));}finally{store.getInitialState=initial;}}};
}
test('typed prompt dialog contains real editing affordances and escapes drafts without upgrade copy',()=>{
  const h=setup();store.getState().open('edit-prompt');store.getState().setPrompt('<warm & sharp>');
  const html=h.html();assert.match(html,/Edit image with prompt/);assert.match(html,/data-image-toolbar-prompt-form/);assert.match(html,/&lt;warm &amp; sharp&gt;/);assert.doesNotMatch(html,/Upgrade|Starter plan|Professional/);
});
test('typed vector dialog retains all three modes and honors a real zero threshold',()=>{
  const h=setup();store.getState().open('vectorize');store.getState().setVectorMode('black-white');store.getState().setThreshold(0);
  const html=h.html();for(const label of ['Full color','Grayscale','Black &amp; white'])assert.ok(html.includes(label));assert.match(html,/data-image-toolbar-vector-threshold/);assert.match(html,/0%/);
});
test('native busy projection disables submission and typed close cancels only its owned session',()=>{
  const h=setup();store.getState().open('edit-prompt');store.getState().setPrompt('Make it brighter');h.busy('edit-prompt');assert.match(h.html(),/Editing…/);assert.equal(store.getState().busy,true);
  const before=h.cancels();store.getState().close();assert.equal(store.getState().session(),null);assert.equal(store.getState().busy,false);assert.equal(h.cancels(),before+1);assert.doesNotMatch(h.html(),/data-image-toolbar-prompt-form/);assert.equal(store.getState().prompt,'Make it brighter');store.getState().disconnect();
});
