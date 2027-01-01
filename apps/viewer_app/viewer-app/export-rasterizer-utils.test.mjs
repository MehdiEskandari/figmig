import assert from 'node:assert/strict';
import test from 'node:test';
import { createCapturedExportOperation } from './export-operation.js';

import {
  exportRasterColorSpace,
  rasterizeSvgMarkupToBlob,
  rasterizeSvgMarkupToDataUrl,
} from './export-rasterizer-utils.js';

function withBrowserStubs({
  width = 10,
  height = 20,
  toBlobValue = new Blob(['rasterized']),
  dataUrlValue = 'data:image/png;base64,OK',
  load = true,
}) {
  const createdObjectUrls = [];
  const revokedObjectUrls = [];
  const contextRequests = [];
  const context = {
    clearRect: () => {},
    drawImage: () => {},
  };
  const createObjectURL = (blob) => {
    const id = `blob:${++createObjectURL.callCount}`;
    createdObjectUrls.push(id);
    return id;
  };
  createObjectURL.callCount = 0;

  const originalImage = global.Image;
  const originalURL = global.URL;
  const originalDocument = global.document;

  global.document = {
    createElement: (tagName) => {
      if (tagName === 'canvas') {
        return {
          width: 1,
          height: 1,
          getContext: (...args) => {
            contextRequests.push(args);
            return context;
          },
          toBlob: (cb) => cb(toBlobValue),
          toDataURL: () => dataUrlValue,
        };
      }
      if (tagName === 'img') {
        return {};
      }
      throw new Error(`unexpected tag: ${tagName}`);
    },
  };

  global.Image = class {
    set onload(fn) {
      this._onload = fn;
    }

    set onerror(fn) {
      this._onerror = fn;
    }

    set src(_value) {
      const callback = load ? this._onload : this._onerror;
      if (typeof callback === 'function') {
        setTimeout(() => callback(), 0);
      }
    }
  };

  global.URL = {
    ...originalURL,
    createObjectURL,
    revokeObjectURL: (url) => {
      revokedObjectUrls.push(url);
    },
  };
  global.CanvasRenderingContext2D = global.CanvasRenderingContext2D || function () {};

  const restore = () => {
    if (originalImage === undefined) {
      delete global.Image;
    } else {
      global.Image = originalImage;
    }
    if (originalURL === undefined) {
      delete global.URL;
    } else {
      global.URL = originalURL;
    }
    if (originalDocument === undefined) {
      delete global.document;
    } else {
      global.document = originalDocument;
    }
  };

  return {
    createdObjectUrls,
    revokedObjectUrls,
    restore,
    toBlobValue,
    dataUrlValue,
    context,
    contextRequests,
  };
}

test('rasterizeSvgMarkupToBlob resolves canvas-produced blob', async () => {
  const expectedBlob = new Blob(['rasterized']);
  const {
    createdObjectUrls,
    revokedObjectUrls,
    restore,
  } = withBrowserStubs({
    toBlobValue: expectedBlob,
    width: 32,
    height: 24,
  });

  const result = await rasterizeSvgMarkupToBlob('<svg/>', 32, 24, 'image/png');
  assert.equal(result, expectedBlob);
  assert.equal(createdObjectUrls.length, 1);
  assert.equal(revokedObjectUrls.length, 1);
  assert.equal(revokedObjectUrls[0], createdObjectUrls[0]);
  restore();
});

test('rasterizeSvgMarkupToBlob resolves null on render error', async () => {
  const {
    restore,
  } = withBrowserStubs({
    load: true,
  });

  const originalGetContext = global.document.createElement;
  global.document.createElement = () => ({
    width: 1,
    height: 1,
    getContext: () => null,
    toBlob: () => {},
  });
  const result = await rasterizeSvgMarkupToBlob('<svg/>', 10, 10, 'image/png');
  assert.equal(result, null);
  global.document.createElement = originalGetContext;
  restore();
});

test('rasterizeSvgMarkupToDataUrl resolves data url', async () => {
  const { restore, dataUrlValue } = withBrowserStubs({
    dataUrlValue: 'data:image/png;base64,OK',
  });
  const result = await rasterizeSvgMarkupToDataUrl('<svg/>', 8, 9, 'image/jpeg');
  restore();
  assert.equal(result, dataUrlValue);
  assert.equal(result.startsWith('data:'), true);
});

test('raster export consumes Figma color profile and resampling settings', async () => {
  assert.equal(exportRasterColorSpace('sRGB', 'display-p3'), 'srgb');
  assert.equal(exportRasterColorSpace('Display P3', 'srgb'), 'display-p3');
  assert.equal(exportRasterColorSpace('sRGB (same as file)', 'display-p3'), 'display-p3');

  const basic = withBrowserStubs({});
  await rasterizeSvgMarkupToBlob('<svg/>', 8, 8, 'image/png', {
    colorProfile: 'sRGB (same as file)',
    fileColorProfile: 'srgb',
    imageResampling: 'Basic',
  });
  assert.deepEqual(basic.contextRequests[0], ['2d', { colorSpace: 'srgb' }]);
  assert.equal(basic.context.imageSmoothingEnabled, false);
  basic.restore();

  const detailed = withBrowserStubs({});
  await rasterizeSvgMarkupToBlob('<svg/>', 8, 8, 'image/png', {
    colorProfile: 'Display P3',
    fileColorProfile: 'srgb',
    imageResampling: 'Detailed',
  });
  assert.deepEqual(detailed.contextRequests[0], ['2d', { colorSpace: 'display-p3' }]);
  assert.equal(detailed.context.imageSmoothingEnabled, true);
  assert.equal(detailed.context.imageSmoothingQuality, 'high');
  detailed.restore();
});

test('retiring a held raster codec resolves null, removes handlers and releases its URL exactly once', async () => {
  const h = withBrowserStubs({}), operation = createCapturedExportOperation(() => ({ key: 'selection' }));
  const originalCreateElement = global.document.createElement;
  let callback, entered;
  const held = new Promise(resolve => { entered = resolve; });
  global.document.createElement = tag => {
    const element = originalCreateElement(tag);
    if (tag === 'canvas') element.toBlob = cb => { callback = cb;entered(); };
    return element;
  };
  try {
    const run = rasterizeSvgMarkupToBlob('<svg/>', 10, 20, 'image/png', { operation });
    await held;operation.cancel();assert.equal(await run, null);
    assert.deepEqual(h.revokedObjectUrls, h.createdObjectUrls);
    callback(new Blob(['late']));assert.equal(h.revokedObjectUrls.length, 1);
    assert.equal(await rasterizeSvgMarkupToBlob('<svg/>', 10, 20, 'image/png', { operation }), null);
    assert.equal(h.createdObjectUrls.length, 1, 'retired work allocates no further image resource');
  } finally { h.restore(); }
});
