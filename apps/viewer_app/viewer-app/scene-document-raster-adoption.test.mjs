import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source=readFileSync(new URL('../viewer-app.js',import.meta.url),'utf8');
const start=source.indexOf('function sceneDocumentRasterRequestIsCurrent(');
const end=source.indexOf('function scheduleSceneDocumentNavigationBitmap(',start);
const loadStart=source.indexOf('image.onload = () => {',source.indexOf('function ensureSceneDocumentRaster()'));
const loadEnd=source.indexOf('\n        image.onerror = ',loadStart);
assert.ok(start>=0 && end>start && loadStart>=0 && loadEnd>loadStart);

function harness() {
  const revoked=[], published=[], scheduled=[];
  const context={
    sceneDocumentRasterState:{loadToken:7,pendingMarkup:'old SVG',pendingIdentityKey:'text-owner-a'},
    state:{},
    touchSceneDocumentRasterCacheEntry(){},scheduleSceneDocumentNavigationBitmap(){},
    parityTraceLog(){},utils:{parityTraceRound:value=>value},
    URL:{revokeObjectURL:url=>revoked.push(url)},
    sceneDocumentRasterCache:{set:(...args)=>published.push(args)},
    image:{}, token:7, objectUrl:'blob:old-owner',
    pageId:'page',rasterIdentity:{key:'text-owner-a',contentRevision:2,fontRevision:3,assetRevision:4},
    sceneDocumentSnapshot:{pageId:'page',identityKey:'text-owner-b',contentRevision:2},
    sceneDocumentFontState:{revision:3},sceneDocumentAssetRevisionForPage:()=>4,
    resetSceneDocumentRasterImage(options) { assert.equal(options.preserveCurrentImage,true); context.sceneDocumentRasterState.loadToken++; },
    scheduleSceneDocumentLayerDraw:options=>scheduled.push(options),
  };
  vm.createContext(context);
  vm.runInContext(source.slice(start,end),context);
  vm.runInContext(source.slice(loadStart,loadEnd),context);
  return {context,revoked,published,scheduled};
}

test('adopting a cached raster invalidates an older asynchronous load with different text owners',()=>{
  const {context:c,revoked,published}=harness();
  const replacement={width:100,height:100};
  c.applySceneDocumentRasterCacheEntry('cache-b',{image:replacement},'<svg/>','b',1,'page',{key:'text-owner-b',contentRevision:2,fontRevision:3,assetRevision:4});
  assert.notEqual(c.sceneDocumentRasterState.loadToken,7);
  c.image.onload();
  assert.equal(c.sceneDocumentRasterState.image,replacement);
  assert.equal(c.sceneDocumentRasterState.identityKey,'text-owner-b');
  assert.equal(c.sceneDocumentRasterState.pendingMarkup,'');
  assert.deepEqual(revoked,['blob:old-owner']);
  assert.deepEqual(published,[]);
});

test('a rejected cache entry does not cancel the valid pending load',()=>{
  const {context:c}=harness();
  assert.equal(c.applySceneDocumentRasterCacheEntry('cache-b',{},'',1,1,'page'),false);
  assert.equal(c.sceneDocumentRasterState.loadToken,7);
  assert.equal(c.sceneDocumentRasterState.pendingMarkup,'old SVG');
});

test('the latest load token still cannot publish obsolete DOM-text exclusions',()=>{
  const {context:c,revoked,published,scheduled}=harness();
  c.image.onload();
  assert.deepEqual(revoked,['blob:old-owner']);
  assert.deepEqual(published,[]);
  assert.equal(scheduled.length,1);
  assert.equal(scheduled[0].allowRasterRefresh,true);
  assert.equal(scheduled[0].preserveCurrentCanvasOnPendingRaster,true);
  assert.notEqual(c.sceneDocumentRasterState.loadToken,c.token);
});

test('raster admission includes page, content, font and asset identity',()=>{
  const {context:c}=harness();
  c.sceneDocumentSnapshot.identityKey='text-owner-a';
  assert.equal(c.sceneDocumentRasterRequestIsCurrent('page',c.rasterIdentity),true);
  for (const field of ['key','contentRevision','fontRevision','assetRevision']) {
    assert.equal(c.sceneDocumentRasterRequestIsCurrent('page',{...c.rasterIdentity,[field]:'other'}),false);
  }
  assert.equal(c.sceneDocumentRasterRequestIsCurrent('other-page',c.rasterIdentity),false);
});

test('a cached full-page image publishes pixels and host visibility without rebuilding scene or inspector',()=>{
  const branchStart=source.indexOf('if (cachedEntry?.image) {',source.indexOf('function ensureSceneDocumentRaster()'));
  const branchEnd=source.indexOf('\n      if (ensureAudit)',branchStart);
  const calls=[];
  const c={cachedEntry:{image:{}},cacheKey:'b',rawMarkup:'svg',markupSignature:'b',rasterScale:1,pageId:'p',rasterIdentity:{},
    applySceneDocumentRasterCacheEntry:()=>calls.push('adopt'),
    drawSceneDocumentLayer:()=>calls.push('draw'),updateRenderHost:()=>calls.push('host'),
    renderHosts:{base:{isReady:()=>true}},state:{},finishEnsureAudit:()=>{},
    scheduleCanvasRender:()=>calls.push('scene-and-inspector'),
  };
  vm.createContext(c);
  vm.runInContext('(function(){'+source.slice(branchStart,branchEnd)+'})()',c);
  assert.deepEqual(calls,['adopt','draw','host']);
});
