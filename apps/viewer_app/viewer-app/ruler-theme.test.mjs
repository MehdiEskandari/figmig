import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../viewer-app.js',import.meta.url),'utf8');
const start=source.indexOf('    function drawSceneRulers(');
const draw=source.slice(start,source.indexOf('    function drawSceneChromeLayer()',start));
function render(theme, selection=false) {
 const ops=[];const paints=[];
 const ctx=new Proxy({}, {set(target,key,value){target[key]=value;if(/Style$/.test(key))paints.push([key,value]);return true;},get(target,key){if(key in target)return target[key];if(key==='measureText')return text=>({width:text.length*6});return (...args)=>ops.push([key,...args]);}});
 const rect={x:80,y:50,width:130,height:80};
 const context=vm.createContext({document:{documentElement:{dataset:{resolvedTheme:theme}}},CONST:{CANVAS_RULER_GUTTER_PX:20},state:{rulerGuideDrag:null},el:{sceneGpuChromeLayer:{dataset:{}}},nodeById:new Map(),currentPage:()=>({id:'page'}),sceneChromeSnapshot:{bounds:{x:0,y:0,w:500,h:300},rulerSelectionRect:selection?rect:null},rulerMajorStepForScale:()=>100,rulerMinorStepForScale:()=>20,rulerCoordinateOrigin:()=>({x:0,y:0}),rulerOriginRectForSelectedNodeIds:()=>null,selectedDocumentCommandIds:()=>[],normalizedInteractionRect:x=>x,rectInViewportSpace:x=>x,rulerSelectionCoordinateEdges:()=>({left:80,right:210,top:50,bottom:130}),roundMetric:x=>x,utils:{clamp:(x,min,max)=>Math.min(max,Math.max(min,x))},FIGMA_CANVAS_CHROME_BLUE:'#0d99ff',FIGMA_CANVAS_CHROME_BLUE_RGB:'13,153,255'});
 vm.runInContext(draw,context);context.drawSceneRulers(ctx,{width:500,height:300},1,0,0,{left:0,top:0});return {ops,paints};
}
for(const selection of [false,true]) test(`Light rulers use light paint without changing coordinates (selection=${selection})`,()=>{
 const light=render('light',selection), dark=render('dark',selection);
 assert.deepEqual(light.ops,dark.ops,'theme must not move ticks, labels, selection edges or guides');
 assert.ok(light.paints.some(([k,v])=>k==='fillStyle'&&v==='#ffffff'));
 assert.ok(light.paints.some(([k,v])=>k==='strokeStyle'&&v==='#e6e6e6'));
 assert.ok(light.paints.some(([k,v])=>k==='fillStyle'&&v==='rgba(0, 0, 0, 0.3)'));
 assert.ok(!light.paints.some(([,v])=>v==='#2c2c2c'));
 assert.ok(dark.paints.some(([,v])=>v==='#2c2c2c'));
 assert.ok(dark.paints.some(([,v])=>v==='#424242'));
 if(selection)assert.ok(light.paints.some(([,v])=>v==='#0d99ff'));
});
test('changing the resolved theme redraws existing chrome but does not render a document',()=>{
 let callback,observed,draws=0;const root={};
 const context=vm.createContext({document:{documentElement:root},MutationObserver:class {constructor(fn){callback=fn;}observe(...args){observed=args;}},drawSceneChromeLayer:()=>draws++});
 const start=source.indexOf('    let sceneChromeSnapshot = null;');const end=source.indexOf('    let currentDocumentSceneNodes',start);
 vm.runInContext(source.slice(start,end),context);callback();assert.equal(draws,0);
 vm.runInContext('sceneChromeSnapshot={showRulers:true}',context);callback();assert.equal(draws,1);assert.equal(observed[0],root);assert.equal(observed[1].attributeFilter[0],'data-resolved-theme');
});
