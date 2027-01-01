import assert from 'node:assert/strict';

export function inspectorLayoutFrameBackgroundPoint(box) {
  assert.ok(box?.width > 16 && box?.height > 16, 'Fixture frame must have an interior outside selection chrome');
  // Selection corner squares extend four screen pixels around their corners.
  // A percentage-only inset overlaps them after a 72px variable binding.
  return { x: box.x + Math.max(8, box.width * .03), y: box.y + Math.max(8, box.height * .03) };
}

/** Read screenshot pixels, not record equality or a renderer-ready flag. The
 * fixture uses opaque solid colors, so interior samples tolerate only rounding.
 * Decoding into an unattached OffscreenCanvas does not mutate the viewer. */
export async function assertInspectorLayoutFramePaint({ page, png, shot, frame, child, local, allowFrameOnly = false }) {
  assert.ok(frame, 'Paint probe requires the current authoritative frame');
  if (!allowFrameOnly) assert.ok(child && local, 'The mixed frame paint probe requires both child owners');
  const box = await page.locator('#document-selection-frame').boundingBox();
  assert.ok(box?.width > 0 && box?.height > 0, 'Resized fixture has a visible selection carrier');
  const point = record => ({
    x: box.x + box.width * (record.x - frame.x + record.width / 2) / frame.width,
    y: box.y + box.height * (record.y - frame.y + record.height / 2) / frame.height,
  });
  const probes = [
    { name: 'frame background', ...inspectorLayoutFrameBackgroundPoint(box), expected: [53, 59, 72] },
    ...(child ? [{ name: 'document child', ...point(child), expected: [104, 160, 200] }] : []),
    ...(local ? [{ name: 'local child', ...point(local), expected: [133, 200, 153] }] : []),
  ];
  const read = image => page.evaluate(async ({ encoded, probes }) => {
    const bytes = Uint8Array.from(atob(encoded), value => value.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height), context = canvas.getContext('2d');
    context.drawImage(bitmap, 0, 0); bitmap.close();
    return probes.map(probe => ({ ...probe,
      actual: Array.from(context.getImageData(Math.floor(probe.x), Math.floor(probe.y), 1, 1).data).slice(0, 3),
    }));
  }, { encoded: image.toString('base64'), probes });
  const samples = await read(png);
  const failed = samples.filter(sample => sample.actual.some((value, i) => Math.abs(value - sample.expected[i]) > 2));
  if (failed.length) {
    const diagnostics = () => page.evaluate(() => {
      const tiles = window.__figmaViewerDebug?.__tileStatus?.();
      return { time: performance.now(),
        rasterNavigation: tiles?.rasterNavigation, lastDocumentLayer: tiles?.lastDocumentLayer,
        lastRenderReason: tiles?.lastRenderReason, lastRender: tiles?.lastRender,
        partialRasterSubstitutionReady: tiles?.partialRasterSubstitutionReady,
        pendingTiles: tiles?.pendingTiles,
        layers: [...document.querySelectorAll('[data-engine-runtime]')].map(node => ({ id: node.id, runtime: node.dataset.engineRuntime })),
      };
    });
    const immediate = await diagnostics();
    await page.waitForTimeout(1000);
    const delayed = await read(await shot('layout-frame-width-paint-delayed'));
    console.error('LAYOUT_FRAME_PAINT_FAILURE', JSON.stringify({ samples, immediate, delayed, settled: await diagnostics() }));
  }
  assert.deepEqual(failed, [], 'Resized frame, document child and local child must remain painted at the captured geometry; a later recovery cannot excuse a blank handoff');
}
