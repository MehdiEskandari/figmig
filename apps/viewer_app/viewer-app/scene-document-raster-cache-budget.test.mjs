import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import {SCENE_DOCUMENT_RASTER_CACHE_LIMIT, SCENE_DOCUMENT_RASTER_CACHE_MAX_PIXELS} from './scene-document-constants.js';
const source=readFileSync(new URL('../viewer-app.js',import.meta.url),'utf8');
const start=source.indexOf('function trimSceneDocumentRasterCache(');
const end=source.indexOf('function clearSceneDocumentRasterCache(',start);

function trim(entries,protectedKeys) {
  const revoked=[];
  const c={sceneDocumentRasterCache:new Map(entries),SCENE_DOCUMENT_RASTER_CACHE_LIMIT,SCENE_DOCUMENT_RASTER_CACHE_MAX_PIXELS,
    URL:{revokeObjectURL:url=>revoked.push(url)},};
  vm.createContext(c);
  vm.runInContext(source.slice(start,end),c);
  c.trimSceneDocumentRasterCache(new Set(protectedKeys));
  return {cache:c.sceneDocumentRasterCache,revoked};
}
const page=(key,size)=>[key,{image:{naturalWidth:size,naturalHeight:size},objectUrl:'blob:'+key}];

test('large page revisions are evicted by total pixels before the eight-entry limit',()=>{
  const {cache,revoked}=trim([page('old',8000),page('middle',8000),page('current',8000)],['current']);
  assert.deepEqual([...cache.keys()],['current']);
  assert.deepEqual(revoked,['blob:old','blob:middle']);
});
test('small page revisits keep the normal LRU count and protected current image',()=>{
  const entries=Array.from({length:10},(_,i)=>page(String(i),100));
  const {cache}=trim(entries,['0']);
  assert.equal(cache.size,8);
  assert.equal(cache.has('0'),true);
  assert.equal(cache.has('1'),false);
  assert.equal(cache.has('2'),false);
});
test('protected in-flight owners cannot cause an unbounded eviction loop',()=>{
  const {cache,revoked}=trim([page('a',8000),page('b',8000)],['a','b']);
  assert.equal(cache.size,2);
  assert.deepEqual(revoked,[]);
});
