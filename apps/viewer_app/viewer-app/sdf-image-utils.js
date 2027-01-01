export function createSignedDistanceFieldImageUtils({ clamp = defaultClamp01 } = {}) {
  const clampFn = typeof clamp === 'function' ? clamp : defaultClamp01;
  const ImageDataCtor = typeof globalThis.ImageData === 'function'
    ? globalThis.ImageData
    : class {
      constructor(data, width, height) {
        this.data = data;
        this.width = width;
        this.height = height;
      }
    };

  function clamp01(value) {
    return clampFn(value, 0, 1);
  }

  function distanceTransform1d(source, size) {
    const distance = new Float32Array(size);
    const v = new Int32Array(size);
    const z = new Float32Array(size + 1);
    const inf = 1e20;
    let k = 0;
    v[0] = 0;
    z[0] = -inf;
    z[1] = inf;
    for (let q = 1; q < size; q += 1) {
      let separation = 0;
      while (true) {
        const vertex = v[k];
        separation = ((source[q] + (q * q)) - (source[vertex] + (vertex * vertex))) / ((q * 2) - (vertex * 2));
        if (separation > z[k]) {
          break;
        }
        if (k === 0) {
          break;
        }
        k -= 1;
      }
      if (separation <= z[k]) {
        separation = -inf;
      }
      k += 1;
      v[k] = q;
      z[k] = separation;
      z[k + 1] = inf;
    }
    k = 0;
    for (let q = 0; q < size; q += 1) {
      while (z[k + 1] < q) {
        k += 1;
      }
      const delta = q - v[k];
      distance[q] = (delta * delta) + source[v[k]];
    }
    return distance;
  }

  function distanceTransform2d(source, width, height) {
    const intermediate = new Float32Array(width * height);
    const column = new Float32Array(height);
    for (let x = 0; x < width; x += 1) {
      for (let y = 0; y < height; y += 1) {
        column[y] = source[(y * width) + x];
      }
      const transformed = distanceTransform1d(column, height);
      for (let y = 0; y < height; y += 1) {
        intermediate[(y * width) + x] = transformed[y];
      }
    }
    const output = new Float32Array(width * height);
    const row = new Float32Array(width);
    for (let y = 0; y < height; y += 1) {
      const rowOffset = y * width;
      for (let x = 0; x < width; x += 1) {
        row[x] = intermediate[rowOffset + x];
      }
      const transformed = distanceTransform1d(row, width);
      for (let x = 0; x < width; x += 1) {
        output[rowOffset + x] = transformed[x];
      }
    }
    return output;
  }

  function buildSdfImageData(alphaMask, width, height, sdfRangePx) {
    if (!alphaMask || !Number.isFinite(width) || !Number.isFinite(height)) {
      return null;
    }
    const pixelWidth = Math.max(Math.round(width), 0);
    const pixelHeight = Math.max(Math.round(height), 0);
    if (pixelWidth === 0 || pixelHeight === 0 || alphaMask.length < pixelWidth * pixelHeight) {
      return null;
    }
    const size = pixelWidth * pixelHeight;
    const inside = new Float32Array(size);
    const outside = new Float32Array(size);
    const inf = (pixelWidth * pixelWidth) + (pixelHeight * pixelHeight) + 1;
    for (let index = 0; index < size; index += 1) {
      const filled = alphaMask[index] > 127;
      inside[index] = filled ? 0 : inf;
      outside[index] = filled ? inf : 0;
    }
    const insideDistance = distanceTransform2d(inside, pixelWidth, pixelHeight);
    const outsideDistance = distanceTransform2d(outside, pixelWidth, pixelHeight);
    const rgba = new Uint8ClampedArray(size * 4);
    const range = Math.max(Number(sdfRangePx) || 0, 0.001);
    for (let index = 0; index < size; index += 1) {
      const signedDistance = Math.sqrt(outsideDistance[index]) - Math.sqrt(insideDistance[index]);
      const normalized = clamp01(0.5 + (signedDistance / range));
      const alpha = Math.round(normalized * 255);
      const targetIndex = index * 4;
      rgba[targetIndex] = 255;
      rgba[targetIndex + 1] = 255;
      rgba[targetIndex + 2] = 255;
      rgba[targetIndex + 3] = alpha;
    }
    return new ImageDataCtor(rgba, pixelWidth, pixelHeight);
  }

  return {
    buildSdfImageData,
  };
}

function defaultClamp01(value, min, max) {
  return Math.max(min, Math.min(max, value));
}
