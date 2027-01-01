import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { materializeInspectorLayoutRecords } from './editor-react-inspector-layout-capture.mjs';

export const LAYOUT_PERFORMANCE_NAME = 'Inspector Layout private performance fixture';
export const LAYOUT_PERFORMANCE_MARKER = 'editor-inspector-layout-performance-v1';
export const LAYOUT_PERFORMANCE_MANIFEST = '/inspector-layout-performance-fixture.json';
const OBSERVER = '__figmigPrivateLayoutPerformanceObserverV1';
const PREFIX = 'figmig-private-layout-performance:';
const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
const solid = color => [{ type: 'SOLID', color, visible: true, opacity: 1 }];
const matrix = (x, y) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y });

/** Independent manifest: never appends to or mutates the acceptance fixtures. */
export function createInspectorLayoutPerformanceFixture() {
  const nodes = [], localObjects = [], pages = [];
  for (const [size, rows, columns] of [['small', 2, 3], ['large', 20, 24]]) {
    const pageId = `layout-perf-${size}`, rootId = `${pageId}-root`;
    const add = (id, parentId, x, y, width, height, extra = {}) => {
      const parent = nodes.find(node => node.id === parentId);
      const ax = (parent?.x || 0) + x, ay = (parent?.y || 0) + y;
      const index = nodes.filter(node => node.parentId === parentId).length;
      const node = { id, parentId, pageId, name: id, type: 'RECTANGLE', kind: 'RECTANGLE',
        x: ax, y: ay, width, height, localWidth: width, localHeight: height,
        localTransform: matrix(x, y), absoluteTransform: matrix(ax, ay), sort_index: index,
        parentPosition: `idx:${String(index).padStart(8, '0')}`, rotation: 0, visible: true,
        opacity: 1, fills: solid('#68A0C8'), strokes: [], effects: [], ...extra };
      nodes.push(node);return node;
    };
    const layout = { type: 'FRAME', kind: 'FRAME', primaryAxisSizingMode: 'FIXED', counterAxisSizingMode: 'FIXED',
      primaryAxisAlignItems: 'MIN', counterAxisAlignItems: 'MIN',
      layoutSizingHorizontal: 'FIXED', layoutSizingVertical: 'FIXED', clipsContent: false };
    add(rootId, pageId, 30, 30, 880, 680, { ...layout, layoutMode: 'VERTICAL', itemSpacing: 6,
      paddingLeft: 8, paddingRight: 8, paddingTop: 8, paddingBottom: 8, fills: solid('#353B48') });
    for (let row = 0; row < rows; row++) {
      const rowId = `${pageId}-row-${row}`;
      const frame = add(rowId, rootId, 8, 8 + row * 30, 864, 24, { ...layout,
        layoutMode: 'HORIZONTAL', itemSpacing: 2, paddingLeft: 0, paddingRight: 0, paddingTop: 0, paddingBottom: 0,
        layoutPositioning: 'AUTO', layoutAlign: 'STRETCH', layoutSizingHorizontal: 'FILL', fills: [] });
      for (let column = 0; column < columns; column++) add(`${rowId}-doc-${column}`, rowId, column * 30, 0, 28, 24,
        { layoutPositioning: 'AUTO', layoutSizingHorizontal: 'FIXED', layoutSizingVertical: 'FIXED',
          fills: solid(row % 2 ? '#D5A15A' : '#68A0C8') });
      localObjects.push({ id: `${rowId}-local`, pageId, parentId: rowId, kind: 'rectangle', type: 'RECTANGLE',
        label: `${rowId}-local`, x: frame.x + columns * 30, y: frame.y, width: 28, height: 24,
        sort_index: columns, parentPosition: `idx:${String(columns).padStart(8, '0')}`,
        layoutPositioning: 'AUTO', layoutSizingHorizontal: 'FIXED', layoutSizingVertical: 'FIXED',
        rotation: 0, visible: true, opacity: 1, fill: '#85C899', fills: solid('#85C899'),
        stroke: 'none', strokes: [], strokeWeight: 0, strokeAlign: 'INSIDE', cornerRadius: 0 });
    }
    pages.push({ id: pageId, name: `Layout performance ${size}`, sort_index: pages.length,
      topLevelIds: [rootId], nodeCount: nodes.filter(node => node.pageId === pageId).length,
      backgroundColor: '#F5F5F5', backgroundVisible: true, bounds: { x: 0, y: 0, w: 1000, h: 740 } });
  }
  for (const node of nodes) node.childCount = nodes.filter(child => child.parentId === node.id).length;
  return { schemaVersion: 1, sourceFile: LAYOUT_PERFORMANCE_NAME,
    meta: { file_name: LAYOUT_PERFORMANCE_NAME, migration_fixture: LAYOUT_PERFORMANCE_MARKER },
    pages, nodes, tree: null, imageMap: {}, fontFaceCss: '', installedFontFamilies: [], embeddedFontFamilies: [],
    figmigEditorState: { version: 4, updatedAt: 1, fileName: LAYOUT_PERFORMANCE_NAME,
      comments: [], rulerGuides: [], documentState: null, pageState: null, pendingRealtimeMutations: [], pendingRealtimeNodeIds: [], localObjects } };
}

export function inspectorLayoutPerformanceUrl(href) {
  const url = new URL(href);
  assert.equal(url.protocol, 'http:');assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname));
  assert.equal(url.pathname, '/design/');assert.equal(url.searchParams.get('audit'), '1');
  assert.equal(url.searchParams.get('manifest'), LAYOUT_PERFORMANCE_MANIFEST);
  assert.notEqual(url.searchParams.get('restore-local-scene'), '0', 'Persistence must remain enabled');
  for (const key of ['doc', 'branch-id', 'version-id', 'share', 'prototype-flow-session', 'prototype-flow-session-mode'])
    assert.equal(url.searchParams.has(key), false, `Performance fixture rejects ${key}`);
  return url;
}

export async function assertInspectorLayoutPerformanceFixture(page) {
  assert.equal(process.env.FIGMIG_EDITOR_INSPECTOR_LAYOUT_PERFORMANCE, '1', 'Enable private performance capture explicitly');
  const url = inspectorLayoutPerformanceUrl(page.url());
  const response = await page.request.get(new URL(LAYOUT_PERFORMANCE_MANIFEST, url).href);
  assert.ok(response.ok());const fixture = await response.json();
  assert.equal(fixture.sourceFile, LAYOUT_PERFORMANCE_NAME);assert.equal(fixture.meta?.migration_fixture, LAYOUT_PERFORMANCE_MARKER);
  assert.deepEqual(fixture, createInspectorLayoutPerformanceFixture(), 'Only the deterministic private fixture may be observed');
  assert.equal(await page.evaluate(ids => ids.includes(window.FigmaViewerRuntime?.getStateSnapshot?.().pageId),
    fixture.pages.map(value => value.id)), true, 'The mounted runtime must be on a private fixture page');
  return { url, fixture };
}

/** CDP stream ownership is separate from the product. A partial trace is never
 * used to infer the first visible frame. Defaults cap both recording and reads. */
export async function startLayoutPerformanceTrace(page, { maxBytes = 32 * 1024 * 1024, maxDurationMs = 30000 } = {}) {
  assert.ok(Number.isInteger(maxBytes) && maxBytes > 0 && maxBytes <= 32 * 1024 * 1024);
  assert.ok(Number.isInteger(maxDurationMs) && maxDurationMs > 0 && maxDurationMs <= 30000);
  let cdp;
  try { cdp = await page.context().newCDPSession(page); }
  catch (error) { return { stop: async () => ({ available: false, reason: `CDP unavailable: ${error.message}`, frames: [], events: [] }) }; }
  let completion, stopPromise, expired = false, timer;
  const complete = new Promise(resolve => { completion = resolve; });
  const listener = value => completion(value);
  cdp.on('Tracing.tracingComplete', listener);
  try {
    await cdp.send('Tracing.start', { categories: 'devtools.timeline,blink.user_timing,disabled-by-default-devtools.screenshot',
      transferMode: 'ReturnAsStream', streamFormat: 'json', streamCompression: 'none', options: 'record-as-much-as-possible' });
  } catch (error) {
    cdp.off('Tracing.tracingComplete', listener);await cdp.detach();
    return { stop: async () => ({ available: false, reason: `Trace start rejected: ${error.message}`, frames: [], events: [] }) };
  }
  const stop = () => stopPromise ||= (async () => {
    clearTimeout(timer);let handle, endTimer;
    try {
      await cdp.send('Tracing.end');
      const ended = await Promise.race([complete, new Promise((_, reject) => {
        endTimer = setTimeout(() => reject(new Error('Trace completion timeout')), 5000);
      })]);
      clearTimeout(endTimer);handle = ended.stream;
      if (!handle) throw new Error('CDP returned no trace stream');
      const chunks = [];let bytes = 0, truncated = false;
      while (true) {
        const part = await cdp.send('IO.read', { handle, size: 256 * 1024 });
        const buffer = Buffer.from(part.data, part.base64Encoded ? 'base64' : 'utf8');
        bytes += buffer.length;
        if (bytes > maxBytes) { truncated = true;break; }
        chunks.push(buffer);if (part.eof) break;
      }
      const raw = Buffer.concat(chunks), incomplete = expired || truncated || ended.dataLossOccurred === true;
      if (incomplete) return { available: false, reason: 'Trace duration/size/data-loss limit', expired, truncated,
        dataLossOccurred: ended.dataLossOccurred, raw, frames: [], events: [] };
      const trace = JSON.parse(raw.toString('utf8')), events = trace.traceEvents || [];
      const frames = events.filter(event => event.name === 'Screenshot' && Number.isFinite(event.ts)
        && typeof event.args?.snapshot === 'string').map(event => ({ ts: event.ts, jpeg: event.args.snapshot }));
      if (frames.length > 600) return { available: false, reason: 'More than 600 captured frames; analysis omitted', raw, frames: [], events: [] };
      return { available: true, raw, events, frames, reason: frames.length ? '' : 'Trace contains no screenshot frames' };
    } catch (error) { return { available: false, reason: error.message, frames: [], events: [] }; }
    finally {
      clearTimeout(endTimer);if (handle) await cdp.send('IO.close', { handle }).catch(() => {});
      cdp.off('Tracing.tracingComplete', listener);await cdp.detach().catch(() => {});
    }
  })();
  timer = setTimeout(() => { expired = true;void stop(); }, maxDurationMs);
  return { stop };
}

/** Bounds are between observed filmstrip samples, not exact display onset. */
export function capturedPaintInterval(samples, startUs) {
  if (!Number.isFinite(startUs)) return { status: 'unavailable', reason: 'Input mark missing from trace' };
  const rows = samples.filter(row => row.ts >= startUs).sort((a, b) => a.ts - b.ts);
  const first = rows.findIndex(row => row.matches);
  if (first < 0) return { status: 'unavailable', reason: 'No matching captured frame', observedFrames: rows.length };
  return { status: 'observed', earliestMatchingCapturedFrameMs: (rows[first].ts - startUs) / 1000,
    latestEarlierMismatchMs: first ? (rows[first - 1].ts - startUs) / 1000 : null,
    observedFrames: first + 1,
    limit: 'JPEG filmstrip sampling bounds observed frames; it does not identify exact first paint or physical display latency' };
}

export async function installLayoutPerformanceObserver(page, trial) {
  return page.evaluate(({ key, prefix, trial, pageIds }) => {
    if (!pageIds.includes(window.FigmaViewerRuntime?.getStateSnapshot?.().pageId) || window[key]) throw new Error('Private observer scope mismatch');
    const events = [], longTasks = [], pointers = new Set();let action = '', sequence = 0, droppedEvents = 0, droppedLongTasks = 0;
    const listener = event => {
      if (!event.isTrusted || !action) return;
      const inLayout = event.target?.closest?.('[data-design-section="autoLayout"]');
      const historyKey = event.type === 'keydown' && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z';
      if (!inLayout && !historyKey && !pointers.has(event.pointerId)) return;
      if (event.type === 'pointerdown') pointers.add(event.pointerId);
      if (events.length < 2000) {
        const mark = `${prefix}${trial}:${action}:${++sequence}`;
        performance.mark(mark);events.push({ action, mark, type: event.type, key: event.key || '',
          eventTime: event.timeStamp, observedAt: performance.now(), trusted: true });
      } else droppedEvents++;
      if (event.type === 'pointerup' || event.type === 'pointercancel') pointers.delete(event.pointerId);
    };
    const types = ['input', 'keydown', 'pointerdown', 'pointermove', 'pointerup', 'pointercancel'];
    types.forEach(type => document.addEventListener(type, listener, { capture: true, passive: true }));
    let observer;
    if (typeof PerformanceObserver !== 'undefined' && PerformanceObserver.supportedEntryTypes.includes('longtask')) {
      observer = new PerformanceObserver(list => { for (const item of list.getEntries())
        if (longTasks.length < 200) longTasks.push({ startTime: item.startTime, duration: item.duration }); else droppedLongTasks++; });
      observer.observe({ type: 'longtask', buffered: false });
    }
    window[key] = { action(value) { action = value; }, snapshot() { return { events, longTasks, droppedEvents, droppedLongTasks, longTaskObserverAvailable: !!observer }; },
      dispose() { types.forEach(type => document.removeEventListener(type, listener, true));observer?.disconnect();
        for (const event of events) performance.clearMarks(event.mark);delete window[key]; } };
    return { timeOrigin: performance.timeOrigin, userAgent: navigator.userAgent, viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio } };
  }, { key: OBSERVER, prefix: PREFIX, trial, pageIds: ['layout-perf-small', 'layout-perf-large'] });
}

async function pixels(page, encoded, probes) {
  return page.evaluate(async ({ encoded, probes }) => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(encoded), c => c.charCodeAt(0))]));
    try {
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height), ctx = canvas.getContext('2d');ctx.drawImage(bitmap, 0, 0);
      return probes.map(probe => ({ ...probe, actual: [...ctx.getImageData(Math.floor(probe.x * bitmap.width / innerWidth),
        Math.floor(probe.y * bitmap.height / innerHeight), 1, 1).data].slice(0, 3) }));
    } finally { bitmap.close(); }
  }, { encoded, probes });
}
const differs = (sample, tolerance) => sample.actual.some((value, index) => Math.abs(value - sample.expected[index]) > tolerance);
const json = value => JSON.stringify(value, (_key, item) => item instanceof Map ? [...item] : item, 2);

export function layoutPerformancePaintProbes({ frame, beforeFrame, box, document, local }) {
  assert.ok(frame?.width > 0 && frame?.height > 0 && box?.width > 0 && box?.height > 0);
  assert.ok(document && local, 'Both native record domains must be present');
  const point = (record, fx, fy) => ({ x: box.x + (record.x - frame.x + record.width * fx) * box.width / frame.width,
    y: box.y + (record.y - frame.y + record.height * fy) * box.height / frame.height });
  const probes = [{ name: 'frame', x: box.x + box.width - 6, y: box.y + box.height - 6, expected: [53, 59, 72] }];
  for (const [name, record, expected] of [['document', document, [213, 161, 90]], ['local', local, [133, 200, 153]]])
    for (const [fx, fy] of [[.25, .25], [.5, .5], [.75, .75]]) probes.push({ name: `${name}-${fx}`, ...point(record, fx, fy), expected });
  if (beforeFrame.width !== frame.width) probes.push({ name: 'changed frame edge',
    x: box.x + (beforeFrame.width + frame.width) / 2 * box.width / frame.width,
    y: box.y + box.height - 12, expected: frame.width > beforeFrame.width ? [53, 59, 72] : [245, 245, 245] });
  return probes;
}

/** Coordinate validity is independent of expected colors: never discard or
 * reposition a failing probe to a pixel that happens to match. */
export function assertLayoutPerformanceProbeBounds(probes, canvas, hits) {
  assert.ok(canvas?.width > 0 && canvas?.height > 0);
  const invalid = probes.filter((probe, index) => !Number.isFinite(probe.x) || !Number.isFinite(probe.y)
    || probe.x < canvas.x + 2 || probe.y < canvas.y + 2
    || probe.x >= canvas.x + canvas.width - 2 || probe.y >= canvas.y + canvas.height - 2
    || hits[index]?.withinCanvas !== true);
  assert.deepEqual(invalid, [], 'Every paint probe must be inside unobstructed visible canvas; adjust camera before measuring');
}

export async function captureInspectorLayoutPerformance({ page, emitArtifact, expectReact, samples = 3 }) {
  assert.ok(typeof emitArtifact === 'function');assert.ok(Number.isInteger(samples) && samples >= 1 && samples <= 3);
  assert.equal(typeof expectReact, 'boolean', 'Label the native/reference or React run explicitly');
  const { fixture, url } = await assertInspectorLayoutPerformanceFixture(page);
  const savedStorage = await page.evaluate(() => ({ local: Object.entries(localStorage), session: Object.entries(sessionStorage) }));
  const root = page.locator('[data-design-section="autoLayout"]');
  const report = { status: 'running', fixture: LAYOUT_PERFORMANCE_MARKER, renderer: expectReact ? 'react' : 'native', samples, trials: [],
    fixtureClosures: { small: { descendants: 10, locals: 2 }, large: { descendants: 520, locals: 20 } },
    limits: ['Three or fewer observations are not a meaningful p95 or benchmark population',
      'Browser tracing and screenshot capture add overhead; use identical instrumentation for both trees',
      'Persisted-record polling is an upper observation bound, not native commit duration',
      'Trace filmstrip is lossy JPEG and may omit intermediate frames; strict terminal PNG probes are separate',
      'Interior color probes cover the frame and representative document/local children, not every pixel of all 520 descendants',
      'These synthetic mixed hierarchies are bounded workload examples, not a real-document population',
      'No monitor presentation timestamp or physical input-to-display latency is measured'] };
  const settle = () => page.evaluate(async () => { await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
  const read = async () => materializeInspectorLayoutRecords(fixture, await page.evaluate(name =>
    [localStorage, sessionStorage].flatMap(storage => Object.keys(storage).filter(key => key.startsWith('figma-viewer:local-scene:'))
      .map(key => { try { return JSON.parse(storage.getItem(key)); } catch { return null; } }))
      .filter(value => value?.fileName === name).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null, LAYOUT_PERFORMANCE_NAME));
  const poll = async predicate => {
    const started = Date.now();let value;
    do { value = await read();if (predicate(value)) return value;await page.waitForTimeout(25); } while (Date.now() - started < 10000);
    throw new Error('Performance action did not reach its complete persisted-record expectation within 10 seconds');
  };
  const history = async redo => { await page.locator('.viewer-canvas-focus-target[role="application"]').focus();
    await page.keyboard.press(`${modifier}+${redo ? 'Shift+' : ''}z`); };
  let trace, observerInstalled = false, failure;
  try {
    assert.deepEqual(await read(), materializeInspectorLayoutRecords(fixture, null), 'Initial fixture records must be pristine');
    for (const size of ['small', 'large']) {
      const pageId = `layout-perf-${size}`, rootId = `${pageId}-root`;
      await page.locator(`button.page-button[data-page-id="${pageId}"]`).click();
      await page.waitForFunction(id => window.FigmaViewerRuntime?.getStateSnapshot?.().pageId === id, pageId);
      await page.locator(`.layer-row[data-node-id="${rootId}"] .layer-name`).click();
      await page.locator('.viewer-canvas-focus-target[role="application"]').focus();await page.keyboard.press('Shift+1');await settle();
      // Fit leaves too little room for the measured +40 width at this viewport.
      // The same trusted UI 50% camera is applied before every native/React trial.
      await page.locator('#inspector-zoom-trigger').click();
      await page.locator('#inspector-zoom-input').fill('50%');
      await page.locator('#inspector-zoom-input').press('Enter');await settle();
      assert.equal((await page.locator('#inspector-zoom-trigger').innerText()).trim(), '50%');
      assert.equal(await root.count(), 1);if (expectReact) assert.equal(await root.getAttribute('data-inspector-layout'), 'react');
      const field = property => root.locator(expectReact ? `[data-inspector-layout-field="${property}"]` : `.design-field[data-design-property="${property}"]`);
      const edit = async (property, value) => {
        const carrier = field(property), input = carrier.locator('input.design-inline-editor');
        if (!await input.isVisible()) await carrier.locator('.design-input strong').click();else await input.click();
        await input.fill(String(value));await input.press('Enter');
      };
      const scrub = async property => {
        const box = await field(property).locator('.design-layout-field-icon.is-scrubbable').boundingBox();assert.ok(box);
        const x = box.x + box.width / 2, y = box.y + box.height / 2;
        await page.mouse.move(x, y);await page.mouse.down();
        try { await page.mouse.move(x + 24, y, { steps: 8 }); } finally { await page.mouse.up(); }
      };
      for (let sample = 0; sample < samples; sample++) {
        const trialId = `${size}-${sample + 1}`, actions = [];
        trace = await startLayoutPerformanceTrace(page);
        const environment = await installLayoutPerformanceObserver(page, trialId);observerInstalled = true;
        const base = await read();
        const act = async (name, run, accept) => {
          assert.equal(await page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot().pageId), pageId);
          inspectorLayoutPerformanceUrl(page.url());
          const beforePng = await page.screenshot(), beforeRecords = await read();
          const beforeMatrix = await page.locator('#scene-root').evaluate(element => getComputedStyle(element).transform);
          await page.evaluate(({ key, name }) => window[key].action(name), { key: OBSERVER, name });
          const start = await page.evaluate(() => performance.now());await run();
          const after = await poll(accept), recordObservedAt = await page.evaluate(() => performance.now());await settle();
          const png = await page.screenshot(), terminalObservedAt = await page.evaluate(() => performance.now());
          assert.equal(await page.locator('#scene-root').evaluate(element => getComputedStyle(element).transform), beforeMatrix, 'Camera must stay identical within measured action');
          const frame = after.documents.get(rootId), box = await page.locator('#document-selection-frame').boundingBox();assert.ok(box);
          const doc = after.documents.get(`${pageId}-row-1-doc-0`), local = after.locals.find(item => item.id === `${pageId}-row-1-local`);
          const beforeFrame = beforeRecords.documents.get(rootId);
          const probes = layoutPerformancePaintProbes({ frame, beforeFrame, box, document: doc, local });
          const probeGeometry = await page.evaluate(probes => {
            const viewport = document.getElementById('viewport'), rect = viewport.getBoundingClientRect();
            return { canvas: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
              hits: probes.map(probe => { const target = document.elementFromPoint(probe.x, probe.y);
                return { withinCanvas: !!target && viewport.contains(target), id: target?.id || '', tag: target?.tagName || '' }; }) };
          }, probes);
          await emitArtifact(`${trialId}-${name}-probe-geometry.json`, json({ probes, ...probeGeometry }));
          assertLayoutPerformanceProbeBounds(probes, probeGeometry.canvas, probeGeometry.hits);
          const strictPixels = await pixels(page, png.toString('base64'), probes);
          const previousPixels = await pixels(page, beforePng.toString('base64'), probes);
          const separable = probes.filter((_, index) => differs(previousPixels[index], 18));
          const row = { name, start, recordObservedAt, terminalObservedAt, beforeMatrix, strictPixels,
            separableProbes: separable, passedPaint: strictPixels.every(value => !differs(value, 2)) };
          actions.push(row);await emitArtifact(`${trialId}-${name}.png`, png);
          await emitArtifact(`${trialId}-${name}-records.json`, json({ before: beforeRecords, after }));
          assert.equal(row.passedPaint, true, `${name}: strict terminal PNG must paint frame and both record domains`);
          return after;
        };
        let traceResult, observation;
        try {
          const width = base.documents.get(rootId).width;
          const resized = await act('width', () => edit('width', width + 40), value => value.documents.get(rootId).width === width + 40);
          await act('undo-width', () => history(false), value => isDeepStrictEqual(value, base));
          await act('redo-width', () => history(true), value => isDeepStrictEqual(value, resized));
          await act('cleanup-width', () => history(false), value => isDeepStrictEqual(value, base));
          for (const [name, property, recordProperty] of [['gap-scrub', 'itemSpacing', 'itemSpacing'], ['padding-scrub', 'horizontal', 'paddingLeft']]) {
            await act(name, () => scrub(property), value => value.documents.get(rootId)[recordProperty] !== base.documents.get(rootId)[recordProperty]);
            await act(`undo-${name}`, () => history(false), value => isDeepStrictEqual(value, base));
          }
        } finally {
          observation = await page.evaluate(key => { const owner = window[key], value = owner?.snapshot();owner?.dispose();return value; }, OBSERVER).catch(() => null);
          observerInstalled = false;traceResult = await trace.stop();trace = null;
          if (traceResult.raw) await emitArtifact(`${trialId}${traceResult.available ? '.trace.json' : '.partial-trace'}`, traceResult.raw);
          const trial = { id: trialId, temperature: sample ? 'warm repeated actions' : 'first measured actions after fit and real UI 50% zoom',
            environment, observation, actions, trace: { available: traceResult.available, reason: traceResult.reason,
              frames: traceResult.frames.length, expired: traceResult.expired, truncated: traceResult.truncated,
              dataLossOccurred: traceResult.dataLossOccurred } };
          report.trials.push(trial);
          for (const action of actions) {
            const events = observation?.events.filter(event => event.action === action.name) || [];
            const startEvent = action.name.includes('scrub') && !action.name.startsWith('undo')
              ? events.find(event => event.type === 'pointerdown')
              : events.find(event => event.type === 'keydown' && (event.key === 'Enter' || event.key.toLowerCase() === 'z'));
            const mark = traceResult.events.find(event => event.name === startEvent?.mark && Number.isFinite(event.ts));
            const nextStart = actions[actions.indexOf(action) + 1]?.start ?? Infinity;
            if (startEvent) action.recordObservationFromInputMs = action.recordObservedAt - startEvent.observedAt;
            if (!traceResult.available || !mark || !action.separableProbes.length || observation?.droppedEvents) {
              action.paintObservation = { status: 'unavailable', reason: !traceResult.available ? traceResult.reason : observation?.droppedEvents ? 'Trusted event observer reached its bounded limit' : !mark ? 'Trusted input trace mark missing' : 'No changed interior probe separates initial/final paint' };
              continue;
            }
            const windowUs = (nextStart - startEvent.observedAt) * 1000;
            const frames = traceResult.frames.filter(frame => frame.ts >= mark.ts && frame.ts < mark.ts + windowUs);
            const frameSamples = [];
            for (const frame of frames) frameSamples.push({ ts: frame.ts,
              matches: (await pixels(page, frame.jpeg, action.strictPixels)).every(value => !differs(value, 18)) });
            action.paintObservation = capturedPaintInterval(frameSamples, mark.ts);
            action.paintObservation.sampledFrames = frameSamples.map(value => ({ afterInputMs: (value.ts - mark.ts) / 1000, matches: value.matches }));
            if (action.paintObservation.status === 'observed') {
              const first = frames.find(frame => frame.ts === frameSamples.find(value => value.matches)?.ts);
              await emitArtifact(`${trialId}-${action.name}-first-matching-filmstrip.jpg`, Buffer.from(first.jpeg, 'base64'));
            }
          }
          await emitArtifact(`${trialId}-observations.json`, json(trial));
        }
      }
    }
    report.status = 'observed';
  } catch (error) { failure = error;report.status = 'failed';report.failure = error.stack || error.message; }
  finally {
    if (observerInstalled) await page.evaluate(key => window[key]?.dispose(), OBSERVER).catch(() => {});
    if (trace) await trace.stop();
    const cleanupErrors = [];
    const clean = async (label, run) => { try { await run(); } catch (error) { cleanupErrors.push({ label, error: error.message }); } };
    await clean('pointer release', () => page.mouse.up());
    await clean('private origin', async () => assert.equal(new URL(page.url()).origin, url.origin));
    // Leave the editor before restoring storage so pagehide cannot rewrite it.
    // The caller supplies a dedicated private page/context and closes it later.
    let inert = false;
    await clean('inert fixture navigation', async () => {
      const manifestUrl = new URL(LAYOUT_PERFORMANCE_MANIFEST, url).href;
      await page.goto(manifestUrl);assert.equal(page.url(), manifestUrl);inert = true;
    });
    await clean('restore original storage', async () => {
      assert.ok(inert, 'Do not restore storage while an editor or foreign page may still be active');
      await page.evaluate(({ local, session }) => {
        localStorage.clear(); sessionStorage.clear();
        for (const [key, value] of local) localStorage.setItem(key, value);
        for (const [key, value] of session) sessionStorage.setItem(key, value);
      }, savedStorage);
    });
    await clean('original private URL', () => page.goto(url.href));
    report.cleanup = { restored: !cleanupErrors.length, errors: cleanupErrors };
    if (cleanupErrors.length) { report.status = 'failed';failure = new AggregateError([failure, ...cleanupErrors.map(value => new Error(`${value.label}: ${value.error}`))].filter(Boolean), 'Performance cleanup failed'); }
    await emitArtifact('layout-performance-summary.json', json(report));
  }
  if (failure) throw failure;
  return report;
}
