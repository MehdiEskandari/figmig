import test from 'node:test';import assert from 'node:assert/strict';
import {installInspectorPositionScopeLifecycle} from './inspector-position-scope-lifecycle.js';
test('Position observes live actor/session changes, ignores other-tab storage and tears down once',()=>{
 const target=new EventTarget();target.sessionStorage={};let publications=0,disposals=0;
 const cleanup=installInspectorPositionScopeLifecycle({target,publish:()=>publications++,dispose:()=>disposals++});
 const emit=(type,fields={})=>{const e=new Event(type);Object.assign(e,fields);target.dispatchEvent(e);};
 emit('storage',{key:'other',storageArea:target.sessionStorage});emit('storage',{key:'figma.auth',storageArea:{}});assert.equal(publications,0);
 emit('storage',{key:'figma.auth',storageArea:target.sessionStorage});emit('storage',{key:'figma.viewer.auth',storageArea:target.sessionStorage});emit('storage',{key:null,storageArea:target.sessionStorage});emit('figma:session-access-changed');assert.equal(publications,4);
 emit('pagehide',{persisted:true});emit('figma:session-access-changed');assert.equal(publications,5);assert.equal(disposals,0);
 emit('pagehide',{persisted:false});cleanup();emit('figma:session-access-changed');assert.equal(publications,5);assert.equal(disposals,1);
});
