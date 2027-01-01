import assert from 'node:assert/strict';
import test from 'node:test';
import { EngineHost } from './host.js';
import { WebGLSceneRenderer } from './renderer.js';

function canvasFixture() {
  let lost = false;
  let generation = 0;
  let nextId = 1;
  const calls = [];
  const listeners = new Map();
  const gl = new Proxy({
    drawingBufferColorSpace: 'display-p3',
    isContextLost: () => lost,
    getShaderParameter: () => !lost,
    getProgramParameter: () => !lost,
    getAttribLocation: () => 0,
    getError: () => 0,
  }, {
    get(target, name) {
      if (name in target) return target[name];
      if (/^[A-Z0-9_]+$/.test(name)) return name;
      return (...args) => {
        calls.push({name,args,generation});
        if (/^(?:create|getUniformLocation)/.test(name)) return lost ? null : {name,id:nextId++,generation};
        if (!lost && /^(?:bind|useProgram|uniform)/.test(name)) {
          for (const value of args) {
            if (value?.generation !== undefined) assert.equal(value.generation,generation,'retired GPU resource was reused');
          }
        }
      };
    },
  });
  const canvas = {
    width: 1,height: 1,
    getContext: () => gl,
    addEventListener(name,callback) {
      if (!listeners.has(name)) listeners.set(name,new Set());
      listeners.get(name).add(callback);
    },
    removeEventListener(name,callback) { listeners.get(name)?.delete(callback); },
  };
  function event(name) {
    const e={defaultPrevented:false,preventDefault(){this.defaultPrevented=true;}};
    for (const callback of listeners.get(name)||[]) callback(e);
    return e;
  }
  return {canvas,gl,calls,listeners,
    lose(){lost=true;generation++;return event('webglcontextlost');},
    restore(){lost=false;return event('webglcontextrestored');},
  };
}

test('GPU loss stops drawing and restoration recreates resources, dimensions and color space', () => {
  const f=canvasFixture();
  const renderer=new WebGLSceneRenderer(f.canvas,{colorSpace:'srgb'});
  renderer.resize(320,180,2);
  const program=renderer.program;
  assert.equal(renderer.isReady(),true);
  assert.equal(f.lose().defaultPrevented,true,'the browser must be allowed to restore this context');
  assert.equal(renderer.isReady(),false);
  const count=f.calls.length;
  renderer.render({commands:[{kind:'fillRect',x:0,y:0,w:10,h:10,color:[1,0,0,1]}]});
  assert.equal(f.calls.length,count,'no GL work while lost');
  renderer.resize(360,200,2);
  f.restore();
  assert.equal(renderer.isReady(),true);
  assert.notEqual(renderer.program,program);
  assert.equal(f.gl.drawingBufferColorSpace,'srgb');
  assert.equal(f.canvas.width,720);
  assert.equal(f.canvas.height,400);
  renderer.render({commands:[{kind:'fillRect',x:0,y:0,w:10,h:10,color:[1,0,0,1]}]});
  assert.ok(f.calls.some(call=>/^drawArrays/.test(call.name)));
  renderer.destroy();
});

test('host recovers the newest scene and camera in place across repeated GPU losses', () => {
  const f=canvasFixture();
  const layer={hidden:false,dataset:{}};
  const host=new EngineHost({canvasEl:f.canvas,layerEl:layer,forceMockEngine:true});
  const bridge=host.bridge;
  host.resize(320,180,1);
  for(let revision=0;revision<2;revision++) {
    f.lose();
    host.resize(400+revision,240,2);
    host.setCamera({panX:35+revision,panY:20,zoom:2});
    const scene={pageId:`page-${revision}`,bounds:{x:0,y:0,w:500,h:500},paintedRects:[{x:20,y:20,w:80,h:80,fillColor:[0,1,0,1]}]};
    host.setScene(scene);
    assert.equal(host.isReady(),false);
    assert.equal(layer.hidden,true);
    f.restore();
    assert.equal(host.isReady(),true);
    assert.equal(host.scene,scene);
    assert.equal(host.bridge,bridge,'GPU recovery must not replace document/query state');
    assert.equal(host.camera.panX,35+revision);
    assert.equal(f.canvas.width,(400+revision)*2);
    assert.equal(layer.dataset.engineRuntime,'mock');
    assert.equal(layer.hidden,false);
  }
  host.destroy();
});

test('old asynchronous image completions cannot upload into a restored context', () => {
  const oldImage=globalThis.Image;
  const images=[];
  globalThis.Image=class {constructor(){images.push(this);}set src(value){this.url=value;}};
  try {
    const f=canvasFixture();
    const renderer=new WebGLSceneRenderer(f.canvas);
    renderer.textureEntryForUrl('https://fixture.invalid/image.png');
    const oldCallback=images[0].onload;
    f.lose();f.restore();
    renderer.textureEntryForUrl('https://fixture.invalid/image.png');
    let count=f.calls.length;
    oldCallback();
    assert.equal(f.calls.length,count);
    images[1].naturalWidth=2;images[1].naturalHeight=2;images[1].onload();
    assert.ok(f.calls.length>count);
    renderer.destroy();
    count=f.calls.length;
    images[1].onload();
    f.restore();
    assert.equal(f.calls.length,count,'destroyed owners cannot upload or recreate resources');
  } finally {globalThis.Image=oldImage;}
});

test('clearing a document while the GPU is lost does not resurrect it on restore', () => {
  const f=canvasFixture();
  const host=new EngineHost({canvasEl:f.canvas,forceMockEngine:true});
  host.setScene({pageId:'old',bounds:{x:0,y:0,w:10,h:10}});
  f.lose();host.clear();f.restore();
  assert.equal(host.scene,null);
  assert.equal(host.commandCache.initialized,false);
  host.destroy();
});

test('restoration waits for the viewer to publish its current page before revealing the carrier', () => {
  const f = canvasFixture();
  const layer = { hidden: false, dataset: {} };
  const host = new EngineHost({ canvasEl: f.canvas, layerEl: layer, forceMockEngine: true });
  host.setScene({ pageId: 'previous-page', bounds: { x: 0, y: 0, w: 100, h: 100 }, paintedRects: [{ x: 0, y: 0, w: 50, h: 50, fillColor: [1, 0, 0, 1] }] });
  const events = [];
  host.onInvalidate = (event) => events.push(event.contextState);
  f.lose();
  const draws = f.calls.filter(call => /^drawArrays/.test(call.name)).length;
  f.restore();
  assert.deepEqual(events, ['lost', 'restored']);
  assert.equal(layer.hidden, true);
  assert.equal(f.calls.filter(call => /^drawArrays/.test(call.name)).length, draws, 'do not repaint a page left during context loss');
  host.setScene({ pageId: 'current-page', bounds: { x: 0, y: 0, w: 100, h: 100 }, paintedRects: [{ x: 0, y: 0, w: 50, h: 50, fillColor: [0, 1, 0, 1] }] });
  host.render();
  assert.equal(layer.hidden, false);
  assert.equal(host.scene.pageId, 'current-page');
  host.destroy();
  f.lose();
  f.restore();
  assert.deepEqual(events, ['lost', 'restored']);
});
