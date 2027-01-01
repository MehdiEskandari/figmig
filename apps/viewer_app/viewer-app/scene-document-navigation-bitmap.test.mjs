import assert from 'node:assert/strict';
import test from 'node:test';
import { createSceneDocumentNavigationBitmapCache as createRawCache } from './scene-document-navigation-bitmap.js';
const createCache = options => createRawCache({ yieldWork: async () => {}, ...options });
const createSceneDocumentNavigationBitmapCache = options => createCache({...options,mipLevels:1});

const source = () => ({ naturalWidth: 13904, naturalHeight: 4624 });
const view = { worldWidth: 37580, worldHeight: 12497, scale: 0.1, dpr: 1 };
function bitmap(width, height) { return { width, height, closed: 0, close() { this.closed++; } }; }

test('dense-page overview is bounded and keeps the complete source aspect ratio', async () => {
  const image = source();
  let options;
  const cache = createSceneDocumentNavigationBitmapCache({ createBitmap: async (input, plan) => {
    assert.equal(input, image);
    options = plan;
    return bitmap(plan.resizeWidth, plan.resizeHeight);
  }});
  const result = await cache.prepare(image);
  assert.ok(result.width * result.height <= 16 * 1024 * 1024);
  assert.ok(Math.abs(result.width/result.height-image.naturalWidth/image.naturalHeight) < .002);
  assert.equal(options.resizeQuality, 'high');
  assert.equal(cache.sourceFor(image, view), result);
});

test('overview never substitutes an undersampled close view or Retina view', async () => {
  const image = source();
  const cache = createSceneDocumentNavigationBitmapCache({createBitmap:async () => bitmap(7000,2300)});
  const result = await cache.prepare(image);
  assert.equal(cache.sourceFor(image, view), result);
  assert.equal(cache.sourceFor(image, {...view,scale:1}), image);
  assert.equal(cache.sourceFor(image, {...view,dpr:2}), image);
  assert.equal(cache.sourceFor(image, {...view,worldWidth:NaN}), image);
});

test('overview is tied to the actual complete image, including font/edit revisions', async () => {
  const first = source(), replacement = source();
  const cache = createSceneDocumentNavigationBitmapCache({createBitmap:async () => bitmap(7000,2300)});
  const result = await cache.prepare(first);
  assert.equal(cache.sourceFor(replacement, view), replacement);
  await cache.prepare(replacement);
  assert.equal(result.closed, 1);
  assert.equal(cache.sourceFor(first, view), first);
});

test('a late bitmap cannot revive a cleared page', async () => {
  let complete;
  const image = source(), result = bitmap(7000,2300);
  const cache = createSceneDocumentNavigationBitmapCache({createBitmap:() => new Promise(resolve=>{complete=resolve;})});
  const request = cache.prepare(image);
  await Promise.resolve();
  cache.clear();
  complete(result);
  assert.equal(await request, null);
  assert.equal(result.closed, 1);
  assert.equal(cache.sourceFor(image,view), image);
});

test('unsupported bitmap decoding leaves the exact SVG owner usable without retry churn', async () => {
  const image = source();
  let calls = 0;
  const cache = createSceneDocumentNavigationBitmapCache({createBitmap:async () => { calls++; throw new Error('unavailable'); }});
  assert.equal(await cache.prepare(image), null);
  assert.equal(await cache.prepare(image), null);
  assert.equal(calls,1);
  assert.equal(cache.sourceFor(image,view),image);
});

test('browser results that exceed the memory budget are closed and rejected', async () => {
  const result = bitmap(13904,4624);
  const cache = createSceneDocumentNavigationBitmapCache({createBitmap:async () => result});
  assert.equal(await cache.prepare(source()), null);
  assert.equal(result.closed,1);
  assert.equal(cache.status().error,'bitmap-budget');
});

test('rapid font/image revisions decode serially and discard superseded requests', async () => {
  const requests = [], completions = [];
  const cache = createSceneDocumentNavigationBitmapCache({createBitmap:(image) => {
    requests.push(image);
    return new Promise(resolve=>completions.push(resolve));
  }});
  const first=source(), skipped=source(), latest=source();
  const a=cache.prepare(first);
  await Promise.resolve();
  const b=cache.prepare(skipped), c=cache.prepare(latest);
  assert.equal(requests.length,1);
  const old=bitmap(7000,2300);
  completions.shift()(old);
  await a;
  await b;
  await Promise.resolve();
  assert.deepEqual(requests,[first,latest]);
  assert.equal(old.closed,1);
  const current=bitmap(7000,2300);
  completions.shift()(current);
  assert.equal(await c,current);
  cache.clear();
  assert.equal(current.closed,1);
});

test('overview mipmaps share one pixel budget and select only enough detail for the screen',async()=>{
  const created=[];
  const cache=createCache({createBitmap:async (_input,plan)=>{
    const level=bitmap(plan.resizeWidth,plan.resizeHeight);created.push(level);return level;
  }});
  const image=source();
  await cache.prepare(image);
  assert.equal(created.length,6);
  assert.ok(cache.status().pixels<=16*1024*1024);
  const overview=cache.sourceFor(image,{...view,scale:.02});
  assert.ok(overview.width<2000 && overview.width>view.worldWidth*.02*1.25);
  assert.equal(cache.sourceFor(image,{...view,scale:1}),image);
  cache.clear();
  assert.ok(created.every(level=>level.closed===1));
});

test('clearing during mip generation closes both retained and late levels exactly once', async () => {
  const base = bitmap(6000, 2000), late = bitmap(3000, 1000);
  let completeMip;
  const cache = createCache({ createBitmap: input => input === base
    ? new Promise(resolve => { completeMip = resolve; })
    : Promise.resolve(base),
  });
  const pending = cache.prepare(source());
  while (!completeMip) await Promise.resolve();
  cache.clear();
  assert.equal(base.closed, 1);
  completeMip(late);
  assert.equal(await pending, null);
  assert.equal(late.closed, 1);
  assert.equal(cache.status().ready, false);
  assert.equal(cache.status().pixels, 0);
  cache.clear();
  assert.equal(base.closed, 1);
  assert.equal(late.closed, 1);
});

test('an unavailable smaller mip leaves a valid base overview usable', async () => {
  const image = source(), base = bitmap(6000, 2000);
  const cache = createCache({ createBitmap: async input => {
    if (input === base) throw new Error('mip unavailable');
    return base;
  }});
  await cache.prepare(image);
  assert.equal(cache.sourceFor(image, view), base);
  assert.equal(cache.sourceFor(image, { ...view, scale: 1 }), image);
  assert.equal(base.closed, 0);
  cache.clear();
  assert.equal(base.closed, 1);
});

function canvasFactory({ lost = false, unavailable = false, failTransfer = false } = {}) {
  const canvases = [], outputs = [];
  const createCanvas = (width, height) => {
    const context = {
      lost,
      isContextLost() { return this.lost; },
      drawImage(...args) { this.draw = args; },
    };
    const canvas = {
      width, height, context,
      getContext(type, options) { this.type = type; this.options = options; return unavailable ? null : context; },
      transferToImageBitmap() {
        if (failTransfer) throw new Error('transfer unavailable');
        const output = bitmap(this.width, this.height);
        outputs.push(output);
        return output;
      },
    };
    canvases.push(canvas);
    return canvas;
  };
  return { createCanvas, canvases, outputs };
}

test('mips retire scratch canvases, retain source ownership, and use sRGB/high-quality small software levels', async () => {
  const image = source(), base = bitmap(4096, 2048), calls = [];
  const factory = canvasFactory();
  const cache = createCache({ ...factory, createBitmap: async input => { calls.push(input); return base; } });
  await cache.prepare(image);
  assert.deepEqual(calls, [image], 'only the complete SVG crosses createImageBitmap');
  assert.equal(factory.canvases.length, 5);
  assert.deepEqual(factory.canvases.map(c => c.options.willReadFrequently), [false, false, true, true, true]);
  for (const c of factory.canvases) {
    assert.equal(c.type, '2d');
    assert.equal(c.options.colorSpace, 'srgb');
    assert.equal(c.options.alpha, true);
    assert.equal(c.context.imageSmoothingEnabled, true);
    assert.equal(c.context.imageSmoothingQuality, 'high');
    assert.equal(c.width * c.height, 1, 'no full-sized scratch carrier retained');
  }
  assert.equal(base.closed, 0);
  assert.ok(factory.outputs.every(b => b.closed === 0));
  assert.equal(cache.sourceFor(image, { worldWidth:4096, worldHeight:2048, scale:1 }), image);
  cache.clear();
  assert.equal(base.closed, 1);
  assert.ok(factory.outputs.every(b => b.closed === 1));
});

for (const failure of ['unavailable', 'lost', 'failTransfer']) {
  test(`canvas ${failure} falls back once per revision without dropping overview levels`, async () => {
    const factory = canvasFactory({ [failure]: true }), created = [];
    const cache = createCache({ ...factory, createBitmap: async (_input, plan) => {
      const output = bitmap(plan.resizeWidth, plan.resizeHeight); created.push(output); return output;
    }});
    await cache.prepare(source());
    assert.equal(factory.canvases.length, 1, 'a failed context must not be recreated for every mip');
    assert.equal(factory.canvases[0].width * factory.canvases[0].height, 1);
    assert.equal(cache.status().levels.length, 6);
    assert.equal(cache.status().error, '');
    await cache.prepare(source());
    assert.equal(factory.canvases.length, 2, 'a later revision may recover');
    assert.ok(created.slice(0, 6).every(b => b.closed === 1));
    cache.clear();
    assert.ok(created.every(b => b.closed === 1));
  });
}

test('clear at a browser-task boundary stops mip work before touching a retired parent', async () => {
  const base = bitmap(4096, 2048), factory = canvasFactory();
  let resume;
  const cache = createCache({ ...factory, createBitmap: async () => base,
    yieldWork: () => new Promise(resolve => { resume = resolve; }),
  });
  const pending = cache.prepare(source());
  while (!resume) await Promise.resolve();
  cache.clear();
  resume();
  assert.equal(await pending, null);
  assert.equal(base.closed, 1);
  assert.equal(factory.canvases.length, 0);
  assert.equal(cache.status().pixels, 0);
});

test('context loss during transfer closes the unpublished result before fallback', async () => {
  const factory = canvasFactory(), createCanvas = factory.createCanvas;
  factory.createCanvas = (w, h) => {
    const c = createCanvas(w, h), transfer = c.transferToImageBitmap;
    c.transferToImageBitmap = () => { const result = transfer.call(c); c.context.lost = true; return result; };
    return c;
  };
  const cache = createCache({ ...factory, createBitmap: async (_input, plan) => bitmap(plan.resizeWidth, plan.resizeHeight) });
  await cache.prepare(source());
  assert.equal(factory.outputs.length, 1);
  assert.equal(factory.outputs[0].closed, 1);
  assert.equal(cache.status().levels.length, 6);
  cache.clear();
  assert.equal(factory.outputs[0].closed, 1);
});
