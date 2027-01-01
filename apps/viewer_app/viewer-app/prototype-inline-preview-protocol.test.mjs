import test from 'node:test';
import assert from 'node:assert/strict';
import {
  prototypeInlinePreviewNonceHref, prototypeInlinePreviewNonceFromHref,
  prototypeInlinePreviewWithoutNonceHref, readPrototypeInlinePreviewChildMessage,
  readPrototypeInlinePreviewParentCommand, prototypeInlinePreviewCommandMessage,
} from './prototype-inline-preview-protocol.js';

const childWindow = {}, parentWindow = {};
const source = {window:childWindow,origin:'https://private.test',nodeId:'frame:1',nonce:'load-2'};
const state = {type:'figmig:prototype-flow-preview-state',nodeId:'frame:1',nonce:'load-2',
  frameId:'frame:3',previousEnabled:true,nextEnabled:false,privateRecord:{width:37}};
const event = data => ({origin:source.origin,source:childWindow,data});

test('preview nonce changes only its declared query, retaining complete route/hash/other fields', () => {
  const href='https://private.test/design/?doc=d&prototype-flow-session=frame%3A1&prototype-flow-session-mode=preview&other=a#page=p&flow=frame-1';
  const next=prototypeInlinePreviewNonceHref(href,'load-2');
  const url=new URL(next);
  assert.equal(url.searchParams.get('doc'),'d');
  assert.equal(url.searchParams.get('other'),'a');
  assert.equal(url.hash,'#page=p&flow=frame-1');
  assert.equal(prototypeInlinePreviewNonceFromHref(next),'load-2');
  assert.equal(prototypeInlinePreviewWithoutNonceHref(next),href);
  assert.equal(prototypeInlinePreviewNonceFromHref(prototypeInlinePreviewNonceHref(next,'load-3')),'load-3');
});

test('nonce URL cannot manufacture a Preview from Present/missing session, malformed URL or unsafe nonce', () => {
  for(const href of ['bad','https://private.test/design/','https://private.test/proto/?prototype-flow-session=f&prototype-flow-session-mode=present'])
    assert.equal(prototypeInlinePreviewNonceHref(href,'load-2'),'');
  const href='https://private.test/design/?prototype-flow-session=f&prototype-flow-session-mode=preview';
  for(const nonce of ['',null,{},'a b','a/b','x'.repeat(129)]) assert.equal(prototypeInlinePreviewNonceHref(href,nonce),'');
  assert.equal(prototypeInlinePreviewNonceFromHref('bad'),'');
  assert.equal(prototypeInlinePreviewNonceFromHref(href+'&prototype-flow-preview-nonce=a%20b'),'');
});

test('child state projects only detached literal scalars, not records or unknown fields', () => {
  const result=readPrototypeInlinePreviewChildMessage(event(state),source);
  assert.deepEqual(result,{kind:'state',nodeId:'frame:1',nonce:'load-2',frameId:'frame:3',previousEnabled:true,nextEnabled:false});
  assert.equal(Object.isFrozen(result),true);
  state.frameId='frame:4';
  assert.equal(result.frameId,'frame:3');
  state.frameId='frame:3';
});

test('same iframe WindowProxy and same node after retry cannot accept an old load publication', () => {
  assert.equal(readPrototypeInlinePreviewChildMessage(event({...state,nonce:'load-1'}),source),null);
  assert.equal(readPrototypeInlinePreviewChildMessage(event({...state,nonce:''}),source),null);
  assert.equal(readPrototypeInlinePreviewChildMessage(event(state),{...source,nonce:'load-3'}),null);
  assert.equal(readPrototypeInlinePreviewChildMessage(event(state),{...source,nonce:''}),null);
});

test('child observation requires exact native window, origin, starting node and nonce', () => {
  for(const changed of [{source:{}},{origin:'https://foreign.test'},{data:{...state,nodeId:'frame:other'}},
    {data:{...state,nonce:'load-other'}},{data:null}])
    assert.equal(readPrototypeInlinePreviewChildMessage({...event(state),...changed},source),null);
  assert.equal(readPrototypeInlinePreviewChildMessage(event(state),null),null);
  assert.equal(readPrototypeInlinePreviewChildMessage(event(state),{...source,window:null}),null);
});

test('load reports accept only ready/error and preserve literal error without rendering HTML', () => {
  const data={type:'figmig:prototype-flow-preview-load-state',nodeId:source.nodeId,nonce:source.nonce,
    status:'error',pageId:'p',frameId:'f',error:'<b>literal</b>',record:{secret:true}};
  const r=readPrototypeInlinePreviewChildMessage(event(data),source);
  assert.deepEqual(r,{kind:'load',status:'error',nodeId:source.nodeId,nonce:source.nonce,pageId:'p',frameId:'f',error:'<b>literal</b>'});
  assert.equal(readPrototypeInlinePreviewChildMessage(event({...data,status:'loading'}),source),null);
  assert.equal(readPrototypeInlinePreviewChildMessage(event({...data,status:'success'}),source),null);
  assert.equal(readPrototypeInlinePreviewChildMessage(event({...data,type:'unknown'}),source),null);
});

test('unknown or non-boolean navigation values do not enable controls', () => {
  const r=readPrototypeInlinePreviewChildMessage(event({...state,frameId:{id:'f'},previousEnabled:'true',nextEnabled:1}),source);
  assert.equal(r.frameId,'');
  assert.equal(r.previousEnabled,false);
  assert.equal(r.nextEnabled,false);
});

test('parent command is closed, detached and only matched to the exact parent load', () => {
  const scope={...source,window:parentWindow};
  for(const command of ['previous','next','restart']) {
    const message=prototypeInlinePreviewCommandMessage(source.nodeId,source.nonce,command);
    assert.equal(Object.isFrozen(message),true);
    assert.deepEqual(readPrototypeInlinePreviewParentCommand({origin:source.origin,source:parentWindow,data:message},scope),
      {kind:'command',nodeId:source.nodeId,nonce:source.nonce,command});
    assert.equal(readPrototypeInlinePreviewParentCommand({origin:source.origin,source:childWindow,data:message},scope),null);
    assert.equal(readPrototypeInlinePreviewParentCommand({origin:source.origin,source:parentWindow,data:{...message,nonce:'load-1'}},scope),null);
  }
  for(const command of ['close','present','retry','next;exit',{},null])
    assert.equal(prototypeInlinePreviewCommandMessage(source.nodeId,source.nonce,command),null);
  assert.equal(prototypeInlinePreviewCommandMessage('',source.nonce,'next'),null);
});

test('a child observation cannot be treated as a parent command or an achieved effect receipt', () => {
  assert.equal(readPrototypeInlinePreviewParentCommand(event(state),source),null);
  const command=prototypeInlinePreviewCommandMessage(source.nodeId,source.nonce,'next');
  assert.equal(readPrototypeInlinePreviewChildMessage(event(command),source),null);
  const observed=readPrototypeInlinePreviewChildMessage(event(state),source);
  assert.equal('effect' in observed,false);
  assert.equal('successor' in observed,false);
});

test('throwing malformed inputs fail closed rather than escaping to the UI', () => {
  const malformed={get data(){throw Error('unreadable');}};
  assert.equal(readPrototypeInlinePreviewChildMessage(malformed,source),null);
  assert.equal(readPrototypeInlinePreviewParentCommand(malformed,source),null);
});
