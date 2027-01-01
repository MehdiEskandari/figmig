import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const {outputFiles}=await build({stdin:{contents:"export { NotificationFeed } from './src/components/organisms/NotificationFeed';",resolveDir:fileURLToPath(new URL('.',import.meta.url))},bundle:true,write:false,platform:'node',format:'esm',jsx:'automatic'});
const {NotificationFeed}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);

function harness(t) {
  const previousDocument=globalThis.document;
  t.after(()=>{if(previousDocument===undefined)delete globalThis.document;else globalThis.document=previousDocument;});
  const document={activeElement:null};globalThis.document=document;
  const model={source:'all',tab:'requests'},feed=new NotificationFeed({model});
  const focus=[];
  const row={dataset:{notificationId:'request'},getBoundingClientRect:()=>({top:0,bottom:60}),querySelector:()=>open};
  const open={isConnected:true,matches:()=>false,closest:()=>row,focus:()=>{document.activeElement=open;focus.push('row');}};
  const decision={isConnected:true,disabled:false,matches:()=>decision.disabled,closest:()=>row};
  const tab={focus:()=>{document.activeElement=tab;focus.push('tab');}};
  const body={scrollTop:0,getBoundingClientRect:()=>({top:0}),querySelectorAll:()=>[row],contains:element=>[open,decision].includes(element),parentElement:{querySelector:()=>tab}};
  feed.body.current=body;
  return{feed,model,document,open,decision,focus,body,row};
}

test('pending decision transfers focus before native disable can erase its row identity, then follows the completed row',t=>{
  const h=harness(t);h.document.activeElement=h.decision;
  const pending=h.feed.getSnapshotBeforeUpdate({model:h.model});
  h.decision.disabled=true;h.document.activeElement=null;
  h.feed.componentDidUpdate({model:h.model},{},pending);
  assert.equal(h.document.activeElement,h.open);
  const completed=h.feed.getSnapshotBeforeUpdate({model:h.model});
  h.open.isConnected=false;h.document.activeElement=null;
  const replacement={focus:()=>h.focus.push('completed-row')};h.row.querySelector=()=>replacement;
  h.feed.componentDidUpdate({model:h.model},{},completed);
  assert.deepEqual(h.focus,['row','completed-row']);
});

test('a pending decision never takes focus from another control or an external owner',t=>{
  const h=harness(t);h.document.activeElement=h.open;
  const snapshot=h.feed.getSnapshotBeforeUpdate({model:h.model});h.decision.disabled=true;
  h.feed.componentDidUpdate({model:h.model},{},snapshot);assert.deepEqual(h.focus,[]);
  h.document.activeElement={};const external=h.feed.getSnapshotBeforeUpdate({model:h.model});
  h.feed.componentDidUpdate({model:h.model},{},external);assert.deepEqual(h.focus,[]);
});
