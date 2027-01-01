// Development audit only. Exercise real wheel ownership without modifying any
// document records; the caller supplies the current viewer and camera restore.
export async function profileContinuousNavigation({
  stage, canvas, viewport, status, restore, camera = null, restoreOnComplete = true,
}) {
  const saved = { ...viewport };
  const records = [], inputs = [];
  const panels = Array.from(document.querySelectorAll('aside.sidebar, aside.inspector'));
  const panelMutations = {};
  const contextEvents = [];
  const frame = () => new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  let phase = 'prepare', running = true, previous = performance.now();
  const observer = new MutationObserver(changes => {
    panelMutations[phase] = (panelMutations[phase] || 0) + changes.length;
  });
  panels.forEach(panel => observer.observe(panel, { childList: true, subtree: true }));
  const contextEvent = event => contextEvents.push({ type: event.type, at: performance.now(), phase });
  const gpuCanvases = document.querySelectorAll('#scene-gpu-canvas, #scene-gpu-overlay-canvas');
  for (const c of gpuCanvases) {
    c.addEventListener('webglcontextlost', contextEvent);
    c.addEventListener('webglcontextrestored', contextEvent);
  }
  const sample = async () => {
    while (running) {
      await frame();
      const now = performance.now(), current = status();
      const rect = stage.getBoundingClientRect(), painted = canvas.getBoundingClientRect();
      records.push({ at: now, ms: now - previous, phase,
        scale: viewport.scale, panX: viewport.panX, panY: viewport.panY,
        density: canvas.width / painted.width / devicePixelRatio,
        coverage: painted.left <= rect.left + .5 && painted.top <= rect.top + .5
          && painted.right >= rect.right - .5 && painted.bottom >= rect.bottom - .5,
        transform: current.lastTransform, draw: current.lastDocumentLayer,
        settle: current.lastNavigationSettle, render: current.lastRender,
        raster: current.rasterNavigation,
        panels: panels.map(panel => {
          const r = panel.getBoundingClientRect(), css = getComputedStyle(panel);
          return { x: r.x, y: r.y, width: r.width, height: r.height,
            hidden: panel.hidden || css.display === 'none' || css.visibility === 'hidden' || css.opacity === '0' };
        }),
        browserScale: window.visualViewport?.scale || 1,
      });
      previous = now;
    }
  };
  const send = (dx, dy, ctrlKey = false) => {
    const rect = stage.getBoundingClientRect(), start = performance.now();
    stage.dispatchEvent(new WheelEvent('wheel', {
      bubbles: true, cancelable: true, ctrlKey, deltaX: dx, deltaY: dy,
      clientX: rect.x + rect.width / 2, clientY: rect.y + rect.height / 2,
    }));
    inputs.push({ at: start, ms: performance.now() - start, phase, dx, dy, ctrlKey });
  };
  let sampler;
  try {
    if (camera) restore({ ...saved, ...camera });
    const readyStarted = performance.now();
    let stableSince = 0, ready = false;
    while (performance.now() - readyStarted < 30000) {
      if (status().rasterNavigation?.matchesSnapshot) {
        stableSince ||= performance.now();
        if (performance.now() - stableSince > 800) {
          ready = true;
          break;
        }
      } else stableSince = 0;
      await pause(100);
    }
    if (!ready) throw new Error('Continuous navigation audit requires a settled full-page raster.');
    previous = performance.now();
    sampler = sample();
    phase = 'pan';
    for (let i = 0; i < 240; i++) {
      const direction = i % 120 < 60 ? 1 : -1;
      send(20 * direction, 8 * direction);
      await frame();
    }
    phase = 'pan-settle'; await pause(500);
    phase = 'pinch';
    for (let i = 0; i < 144; i++) {
      send(0, i % 72 < 36 ? -2 : 2, true);
      await frame();
    }
    phase = 'pinch-settle'; await pause(500);
    phase = 'bursts';
    for (let burst = 0; burst < 8; burst++) {
      for (let i = 0; i < 6; i++) {
        send(burst % 2 ? -18 : 18, burst % 2 ? -6 : 6);
        await frame();
      }
      await pause(160);
    }
    phase = 'final-settle'; await pause(700);
    return { kind: 'continuous-navigation', saved, camera, records, inputs,
      panelMutations, contextEvents, status: status() };
  } finally {
    running = false;
    await sampler;
    observer.disconnect();
    for (const c of gpuCanvases) {
      c.removeEventListener('webglcontextlost', contextEvent);
      c.removeEventListener('webglcontextrestored', contextEvent);
    }
    if (restoreOnComplete) restore(saved);
  }
}
