// Rebuild the Figmig Android Large bezel at player and inspector sizes.
// All measurements are in logical pixels, before applying the device scale.
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { PROTOTYPE_DEVICE_PRESETS } from '../apps/viewer_app/viewer-app/prototype-device-registry.js';

const { PNG } = createRequire(import.meta.url)('playwright-core/lib/utilsBundle');
const root = new URL('../apps/viewer_app/assets/prototype-devices/android-large/', import.meta.url);
const preset = PROTOTYPE_DEVICE_PRESETS[0];
const { frameWidth, frameHeight, offsetX, offsetY, scaleFactor, imageWidth, imageHeight } = preset;
const outerWidth = imageWidth / scaleFactor;
const outerHeight = imageHeight / scaleFactor;
const bodyWidth = frameWidth + 2 * offsetX;
const radius = 46;
const buttons = [[184, 82], [290, 40]];
const finishes = {
  Grey:   { rim: [88, 98, 110], face: [16, 20, 25] },
  Silver: { rim: [206, 214, 224], face: [32, 36, 41] },
};

// Concentric rounded rectangles describe the metal edge, glass and viewport.
// Positive values are distances inside the device silhouette.
function inset(x, y) {
  const dx = Math.abs(x - bodyWidth / 2) - (bodyWidth / 2 - radius);
  const dy = Math.abs(y - outerHeight / 2) - (outerHeight / 2 - radius);
  if (dx <= 0 || dy <= 0) return radius - Math.max(dx, dy);
  return radius - Math.hypot(dx, dy);
}

function sample(x, y, finish) {
  const d = inset(x, y);
  if (d >= offsetX) return null;
  if (d < 0) {
    if (x < bodyWidth || x >= outerWidth || !buttons.some(([top, h]) => y >= top && y < top + h)) return null;
    return x < bodyWidth + 1 ? finish.face : finish.rim;
  }
  if (d < 0.8) return [51, 56, 61];
  if (d < 5) {
    const light = (d < 1.6 ? 34 : d > 4 ? -42 : 0) + (1 - 2 * y / outerHeight) * 12;
    return finish.rim.map(channel => Math.round(channel + light));
  }
  if (d < 6.5 || d > 13.8) return [7, 9, 12];
  if (y < 13 && Math.hypot(Math.max(0, Math.abs(x - bodyWidth / 2) - 23), y - 10) < 1.5) {
    return [56, 63, 71];
  }
  return finish.face;
}

function render(width, height, finish, samples) {
  const image = new PNG({ width, height, fill: true });
  const scale = height / outerHeight;
  const left = (width - outerWidth * scale) / 2;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // Skip the interior. Only the thin rim needs antialiasing.
      if (inset((x + 0.5 - left) / scale, (y + 0.5) / scale) > offsetX + 1 / scale) continue;
      let red = 0, green = 0, blue = 0, count = 0;
      for (let j = 0; j < samples; j++) {
        for (let i = 0; i < samples; i++) {
          const rgb = sample((x + (i + 0.5) / samples - left) / scale, (y + (j + 0.5) / samples) / scale, finish);
          if (!rgb) continue;
          red += rgb[0];
          green += rgb[1];
          blue += rgb[2];
          count++;
        }
      }
      if (!count) continue;
      image.data.set([red / count, green / count, blue / count, 255 * count / (samples * samples)].map(Math.round),
        (y * width + x) * 4);
    }
  }
  return PNG.sync.write(image);
}

async function save(name, bytes) {
  await writeFile(new URL(name, root), bytes);
  return createHash('sha256').update(bytes).digest('hex');
}

const styles = [];
for (const { presetIdentifier, styleName, frameUrl, thumbnailUrl } of PROTOTYPE_DEVICE_PRESETS) {
  const frame = frameUrl.split('/').pop();
  const thumbnail = thumbnailUrl.split('/').pop();
  const finish = finishes[styleName];
  styles.push({
    presetIdentifier, styleName, frame,
    frameSha256: await save(frame, render(imageWidth, imageHeight, finish, 4)),
    thumbnail,
    thumbnailSha256: await save(thumbnail, render(143, 300, finish, 10)),
  });
}

const svg = [
  '<svg width="' + imageWidth + '" height="' + imageHeight + '" viewBox="0 0 ' + outerWidth + ' ' + outerHeight + '" xmlns="http://www.w3.org/2000/svg">',
  '  <title>Figmig Android Large</title>',
  '  <rect width="' + bodyWidth + '" height="' + outerHeight + '" rx="' + radius + '"/>',
  ...buttons.map(([y, h]) => '  <rect x="' + bodyWidth + '" y="' + y + '" width="' + (outerWidth - bodyWidth) + '" height="' + h + '"/>'),
  '</svg>',
  '',
].join('\n');

const manifest = {
  schemaVersion: 1,
  deviceName: preset.deviceName,
  archived: preset.archived,
  framePreset: { width: frameWidth, height: frameHeight },
  scaleFactor,
  imageSize: { width: imageWidth, height: imageHeight },
  offset: { x: offsetX, y: offsetY },
  styles,
  hitTarget: { path: 'hit-target.svg', sha256: await save('hit-target.svg', svg) },
  source: { project: 'Figmig', generator: 'scripts/generate-android-large.mjs' },
};
await save('device.json', JSON.stringify(manifest, null, 2) + '\n');
