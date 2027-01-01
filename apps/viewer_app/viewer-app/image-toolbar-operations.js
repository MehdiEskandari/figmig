const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

function colorDistanceSq(r, g, b, sample) {
  const dr = r - sample.r;
  const dg = g - sample.g;
  const db = b - sample.b;
  return (dr * dr) + (dg * dg) + (db * db);
}

function averageColors(samples) {
  if (!samples.length) return { r: 255, g: 255, b: 255 };
  const total = samples.reduce((sum, sample) => ({
    r: sum.r + sample.r,
    g: sum.g + sample.g,
    b: sum.b + sample.b,
  }), { r: 0, g: 0, b: 0 });
  return {
    r: total.r / samples.length,
    g: total.g / samples.length,
    b: total.b / samples.length,
  };
}

export function estimateImageBackground(rgba, width, height) {
  const samples = [];
  const stride = Math.max(Math.floor(Math.min(width, height) / 24), 1);
  const push = (x, y) => {
    const offset = ((y * width) + x) * 4;
    if ((rgba[offset + 3] ?? 0) > 8) {
      samples.push({ r: rgba[offset], g: rgba[offset + 1], b: rgba[offset + 2] });
    }
  };
  for (let x = 0; x < width; x += stride) {
    push(x, 0);
    if (height > 1) push(x, height - 1);
  }
  for (let y = stride; y < height - 1; y += stride) {
    push(0, y);
    if (width > 1) push(width - 1, y);
  }
  return averageColors(samples);
}

export function removeBackgroundRgba(rgba, width, height, options = {}) {
  const output = new Uint8ClampedArray(rgba);
  if (!width || !height || output.length < width * height * 4) return output;
  const background = options.background || estimateImageBackground(output, width, height);
  const tolerance = clamp(Number(options.tolerance) || 42, 4, 180);
  const feather = clamp(Number(options.feather) || 26, 0, 120);
  const innerSq = tolerance * tolerance;
  const outerSq = (tolerance + feather) * (tolerance + feather);
  const visited = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;
  const enqueue = (index) => {
    if (index < 0 || index >= visited.length || visited[index]) return;
    visited[index] = 1;
    queue[tail++] = index;
  };
  for (let x = 0; x < width; x += 1) {
    enqueue(x);
    enqueue(((height - 1) * width) + x);
  }
  for (let y = 1; y < height - 1; y += 1) {
    enqueue(y * width);
    enqueue((y * width) + width - 1);
  }
  while (head < tail) {
    const index = queue[head++];
    const offset = index * 4;
    const distanceSq = colorDistanceSq(output[offset], output[offset + 1], output[offset + 2], background);
    if (distanceSq > outerSq) continue;
    if (distanceSq <= innerSq || feather <= 0) {
      output[offset + 3] = 0;
    } else {
      const distance = Math.sqrt(distanceSq);
      const alphaScale = clamp((distance - tolerance) / Math.max(feather, 1), 0, 1);
      output[offset + 3] = Math.round(output[offset + 3] * alphaScale);
    }
    const x = index % width;
    const y = Math.floor(index / width);
    if (x > 0) enqueue(index - 1);
    if (x + 1 < width) enqueue(index + 1);
    if (y > 0) enqueue(index - width);
    if (y + 1 < height) enqueue(index + width);
  }
  return output;
}

function pointInPolygon(x, y, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const a = points[i];
    const b = points[j];
    const intersects = ((a.y > y) !== (b.y > y))
      && x < (((b.x - a.x) * (y - a.y)) / ((b.y - a.y) || Number.EPSILON)) + a.x;
    if (intersects) inside = !inside;
  }
  return inside;
}

export function applyPolygonSelectionRgba(rgba, width, height, normalizedPoints, mode = 'erase') {
  const output = new Uint8ClampedArray(rgba);
  const points = (normalizedPoints || [])
    .map((point) => ({
      x: clamp(Number(point?.x) || 0, 0, 1) * width,
      y: clamp(Number(point?.y) || 0, 0, 1) * height,
    }))
    .filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y));
  if (points.length < 3) return output;
  const isolate = String(mode).toLowerCase() === 'isolate';
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const inside = pointInPolygon(x + 0.5, y + 0.5, points);
      if ((isolate && !inside) || (!isolate && inside)) {
        output[((y * width) + x) * 4 + 3] = 0;
      }
    }
  }
  return output;
}

export function parseImageEditPrompt(prompt) {
  const text = String(prompt || '').trim().toLowerCase();
  const operations = [];
  const add = (type, amount = 1) => operations.push({ type, amount });
  if (/remove (the )?background|transparent background/.test(text)) add('remove-background');
  if (/black\s*(and|&)\s*white|grayscale|greyscale|desaturat/.test(text)) add('saturation', 0);
  if (/sepia|vintage/.test(text)) add('sepia', 1);
  if (/invert|negative/.test(text)) add('invert', 1);
  if (/brighten|brighter|increase exposure|more light/.test(text)) add('brightness', 1.18);
  if (/darken|darker|decrease exposure|less light/.test(text)) add('brightness', 0.82);
  if (/more contrast|increase contrast|punchy|dramatic/.test(text)) add('contrast', 1.22);
  if (/less contrast|reduce contrast|muted/.test(text)) add('contrast', 0.82);
  if (/more saturat|vibrant|vivid/.test(text)) add('saturation', 1.28);
  if (/warm|golden|amber/.test(text)) add('temperature', 0.22);
  if (/cool|blue undertone/.test(text)) add('temperature', -0.22);
  if (/sharp|enhance|crisp|clarity|boost resolution|upscale/.test(text)) add('sharpen', 0.65);
  if (/blur|soft focus|soften/.test(text)) add('blur', 1);
  if (!operations.length && text) add('auto-enhance', 1);
  return operations;
}

function adjustContrast(value, amount) {
  return clamp(((value / 255 - 0.5) * amount + 0.5) * 255, 0, 255);
}

export function applyPromptOperationsRgba(rgba, width, height, operations = []) {
  let output = new Uint8ClampedArray(rgba);
  for (const operation of operations) {
    if (operation.type === 'remove-background') {
      output = removeBackgroundRgba(output, width, height);
      continue;
    }
    if (operation.type === 'sharpen' || operation.type === 'blur') continue;
    const amount = Number(operation.amount);
    for (let offset = 0; offset < output.length; offset += 4) {
      let r = output[offset];
      let g = output[offset + 1];
      let b = output[offset + 2];
      if (operation.type === 'brightness') {
        r *= amount; g *= amount; b *= amount;
      } else if (operation.type === 'contrast') {
        r = adjustContrast(r, amount); g = adjustContrast(g, amount); b = adjustContrast(b, amount);
      } else if (operation.type === 'saturation') {
        const luma = (0.2126 * r) + (0.7152 * g) + (0.0722 * b);
        r = luma + ((r - luma) * amount);
        g = luma + ((g - luma) * amount);
        b = luma + ((b - luma) * amount);
      } else if (operation.type === 'temperature') {
        r += 90 * amount;
        b -= 90 * amount;
      } else if (operation.type === 'sepia') {
        const sr = (r * 0.393) + (g * 0.769) + (b * 0.189);
        const sg = (r * 0.349) + (g * 0.686) + (b * 0.168);
        const sb = (r * 0.272) + (g * 0.534) + (b * 0.131);
        r = sr; g = sg; b = sb;
      } else if (operation.type === 'invert') {
        r = 255 - r; g = 255 - g; b = 255 - b;
      } else if (operation.type === 'auto-enhance') {
        r = adjustContrast(r * 1.05, 1.12);
        g = adjustContrast(g * 1.05, 1.12);
        b = adjustContrast(b * 1.05, 1.12);
      }
      output[offset] = clamp(Math.round(r), 0, 255);
      output[offset + 1] = clamp(Math.round(g), 0, 255);
      output[offset + 2] = clamp(Math.round(b), 0, 255);
    }
  }
  return output;
}

export function sharpenRgba(rgba, width, height, amount = 0.65) {
  const source = new Uint8ClampedArray(rgba);
  const output = new Uint8ClampedArray(source);
  const strength = clamp(Number(amount) || 0.65, 0, 2);
  if (width < 3 || height < 3) return output;
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const offset = ((y * width) + x) * 4;
      for (let channel = 0; channel < 3; channel += 1) {
        const center = source[offset + channel];
        const neighbors = source[offset - 4 + channel]
          + source[offset + 4 + channel]
          + source[offset - (width * 4) + channel]
          + source[offset + (width * 4) + channel];
        output[offset + channel] = clamp(Math.round(center + ((center * 4 - neighbors) * strength)), 0, 255);
      }
    }
  }
  return output;
}

function quantizedChannel(value, steps) {
  if (steps <= 1) return value >= 128 ? 255 : 0;
  const bucket = Math.round((value / 255) * (steps - 1));
  return Math.round((bucket / (steps - 1)) * 255);
}

function solidPaint(r, g, b) {
  return {
    type: 'SOLID',
    visible: true,
    opacity: 1,
    blendMode: 'NORMAL',
    color: `rgba(${r}, ${g}, ${b}, 1)`,
  };
}

function limitCellPalette(cells, colorCount) {
  const frequencies = new Map();
  cells.forEach((row) => row.forEach((key) => {
    if (key) frequencies.set(key, (frequencies.get(key) || 0) + 1);
  }));
  if (frequencies.size <= colorCount) return cells;
  const palette = [...frequencies.entries()]
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .slice(0, colorCount)
    .map(([key]) => ({ key, channels: key.split(',').map(Number) }));
  const replacements = new Map();
  frequencies.forEach((_count, key) => {
    if (palette.some((entry) => entry.key === key)) {
      replacements.set(key, key);
      return;
    }
    const channels = key.split(',').map(Number);
    const nearest = palette.reduce((best, entry) => {
      const distance = channels.reduce((sum, channel, index) => (
        sum + ((channel - entry.channels[index]) ** 2)
      ), 0);
      return !best || distance < best.distance ? { key: entry.key, distance } : best;
    }, null);
    replacements.set(key, nearest?.key || key);
  });
  return cells.map((row) => row.map((key) => (key ? replacements.get(key) || key : null)));
}

export function traceImageToVectorPaths(rgba, width, height, options = {}) {
  const mode = ['grayscale', 'black-white'].includes(options.mode) ? options.mode : 'full-color';
  const gridWidth = clamp(Math.round(Number(options.gridWidth) || 32), 8, 64);
  const gridHeight = clamp(Math.round((height / Math.max(width, 1)) * gridWidth), 8, 64);
  const colorCount = clamp(Math.round(Number(options.colorCount) || 8), 2, 16);
  const channelSteps = Math.max(Math.round(Math.cbrt(colorCount)), 2);
  const threshold = clamp(Number(options.threshold) || 0.5, 0, 1) * 255;
  let cells = Array.from({ length: gridHeight }, () => Array(gridWidth));
  for (let gy = 0; gy < gridHeight; gy += 1) {
    for (let gx = 0; gx < gridWidth; gx += 1) {
      const sx = clamp(Math.floor(((gx + 0.5) / gridWidth) * width), 0, Math.max(width - 1, 0));
      const sy = clamp(Math.floor(((gy + 0.5) / gridHeight) * height), 0, Math.max(height - 1, 0));
      const offset = ((sy * width) + sx) * 4;
      if ((rgba[offset + 3] ?? 0) < 24) {
        cells[gy][gx] = null;
        continue;
      }
      let r = rgba[offset];
      let g = rgba[offset + 1];
      let b = rgba[offset + 2];
      if (mode === 'black-white') {
        const value = (0.2126 * r) + (0.7152 * g) + (0.0722 * b) >= threshold ? 255 : 0;
        r = value; g = value; b = value;
      } else if (mode === 'grayscale') {
        const value = quantizedChannel((0.2126 * r) + (0.7152 * g) + (0.0722 * b), colorCount);
        r = value; g = value; b = value;
      } else {
        r = quantizedChannel(r, channelSteps);
        g = quantizedChannel(g, channelSteps);
        b = quantizedChannel(b, channelSteps);
      }
      cells[gy][gx] = `${r},${g},${b}`;
    }
  }
  cells = limitCellPalette(cells, mode === 'black-white' ? 2 : colorCount);
  const pathRuns = new Map();
  const cellWidth = width / gridWidth;
  const cellHeight = height / gridHeight;
  for (let gy = 0; gy < gridHeight; gy += 1) {
    let gx = 0;
    while (gx < gridWidth) {
      const key = cells[gy][gx];
      if (!key) { gx += 1; continue; }
      let end = gx + 1;
      while (end < gridWidth && cells[gy][end] === key) end += 1;
      const x = gx * cellWidth;
      const y = gy * cellHeight;
      const w = (end - gx) * cellWidth;
      const h = cellHeight;
      const command = `M${x.toFixed(3)} ${y.toFixed(3)}h${w.toFixed(3)}v${h.toFixed(3)}h-${w.toFixed(3)}Z`;
      pathRuns.set(key, `${pathRuns.get(key) || ''}${command}`);
      gx = end;
    }
  }
  const vectorPaths = [...pathRuns.entries()].map(([key, svgPath]) => {
    const [r, g, b] = key.split(',').map(Number);
    return { svgPath, windingRule: 'NONZERO', paint: solidPaint(r, g, b) };
  });
  return {
    vectorPaths,
    fills: vectorPaths.length ? [vectorPaths[0].paint] : [solidPaint(0, 0, 0)],
    gridWidth,
    gridHeight,
  };
}

export function normalizeSelectionPath(points, rect) {
  const width = Math.max(Number(rect?.w ?? rect?.width) || 0, 0.0001);
  const height = Math.max(Number(rect?.h ?? rect?.height) || 0, 0.0001);
  return (points || []).map((point) => ({
    x: clamp(((Number(point?.x) || 0) - (Number(rect?.x) || 0)) / width, 0, 1),
    y: clamp(((Number(point?.y) || 0) - (Number(rect?.y) || 0)) / height, 0, 1),
  }));
}
