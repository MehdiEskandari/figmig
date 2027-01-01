import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

// Keep this entry point for the existing beta contract runner. Find's only
// keyboard policy now lives beside its typed React store.
const {outputFiles}=await build({entryPoints:[fileURLToPath(new URL('../src/features/sidebar-find/policy.ts',import.meta.url))],bundle:true,write:false,platform:'node',format:'esm'});
const {sidebarFindKeyboardAction,sidebarFindRovingIndex}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);

test('Find active result wraps with ArrowUp and ArrowDown but does not invent a zero-result target',()=>{
  assert.equal(sidebarFindRovingIndex(3,0,'previous'),2);
  assert.equal(sidebarFindRovingIndex(3,2,'next'),0);
  assert.equal(sidebarFindRovingIndex(0,0,'next'),0);
});

test('Find leaves textarea editing native and captures only supported result navigation',()=>{
  for(const key of ['ArrowUp','ArrowDown','Enter','Home','End'])assert.equal(sidebarFindKeyboardAction(key,0),'native');
  assert.equal(sidebarFindKeyboardAction('ArrowUp',2),'previous');
  assert.equal(sidebarFindKeyboardAction('ArrowDown',2),'next');
  assert.equal(sidebarFindKeyboardAction('Enter',2),'activate');
  assert.equal(sidebarFindKeyboardAction('Home',2),'native');
  assert.equal(sidebarFindKeyboardAction('End',2),'native');
  assert.equal(sidebarFindKeyboardAction('Escape',0),'close');
});
