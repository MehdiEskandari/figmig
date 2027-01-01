import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { inflateRawSync } from 'node:zlib';
import { isDeepStrictEqual } from 'node:util';
import { DEV_QA_IDS as ids, DEV_QA_MARKER, PROTOTYPE_QA_NAME, PROTOTYPE_QA_MANIFEST, PROTOTYPE_QA_VIEW_DOCUMENT,
  materializeEditorDevModeReactQaRecords, installPrototypeReactQaReadonlyServices, installDevModeReadonlyExportFailureTransport } from './editor-dev-mode-react-qa-fixture.mjs';
import { devModeCodeText, devModeCssDeclarations, devModeSelectionColors, devModeAssets } from '../apps/viewer_app/viewer-app/dev-mode-inspector.js';
import { devModeCodeConnectSnippet, normalizeDevModeCodeConnect } from '../apps/viewer_app/viewer-app/dev-mode-code-connect.js';
import { calculateDevModePluginResult } from '../apps/viewer_app/viewer-app/dev-mode-plugin-result.js';
import { DEV_MODE_READY_HISTORY_KEYS } from '../apps/viewer_app/viewer-app/dev-mode-ready-history.js';

const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
const cursor = scene => ({ undo: scene?.historyState?.undo || [], redo: scene?.historyState?.redo || [] });
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const pairs = [['css', ['px', 'rem']], ['swiftui', ['pt', 'px']], ['uikit', ['pt', 'px']],
  ['compose', ['dp', 'sp', 'px']], ['xml', ['dp', 'sp', 'px']], ['json', ['px']]];

// Independent byte-level ZIP inspection: central directory ordering, complete
// contents, compression method and CRC. No exporter implementation is imported.
function zipEntries(bytes) {
  let end = -1;
  for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 65557); at--) if (bytes.readUInt32LE(at) === 0x06054b50) { end = at;break; }
  assert.ok(end >= 0, 'Native ZIP has EOCD');
  const count = bytes.readUInt16LE(end + 10), entries = [];let at = bytes.readUInt32LE(end + 16);
  for (let index = 0; index < count; index++) {
    assert.equal(bytes.readUInt32LE(at), 0x02014b50);
    const method = bytes.readUInt16LE(at + 10), crc = bytes.readUInt32LE(at + 16), packed = bytes.readUInt32LE(at + 20), size = bytes.readUInt32LE(at + 24);
    const nameLength = bytes.readUInt16LE(at + 28), extra = bytes.readUInt16LE(at + 30), comment = bytes.readUInt16LE(at + 32);
    const name = bytes.subarray(at + 46, at + 46 + nameLength).toString('utf8'), local = bytes.readUInt32LE(at + 42);
    assert.equal(bytes.readUInt32LE(local), 0x04034b50);assert.equal(bytes.readUInt16LE(local + 8), method);
    const dataStart = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    const encoded = bytes.subarray(dataStart, dataStart + packed);
    assert.ok([0, 8].includes(method), 'Native ZIP uses store or deflate');const content = method === 8 ? inflateRawSync(encoded) : encoded;
    assert.equal(content.length, size);let actual = 0xffffffff;
    for (const byte of content) { actual ^= byte;for (let bit = 0; bit < 8; bit++) actual = (actual >>> 1) ^ ((actual & 1) ? 0xedb88320 : 0); }
    assert.equal((actual ^ 0xffffffff) >>> 0, crc, 'Complete native ZIP entry CRC');
    entries.push({ name, method, crc, size, sha256: sha(content), base64: content.toString('base64') });
    at += 46 + nameLength + extra + comment;
  }
  return entries;
}

/** Actual UI entrances, read-only public observations and real browser
 * clipboard/codecs/downloads. Provider holds delay actual completion only. */
export async function checkEditorDevModeReactQa({ page, fixture, checks, shot, emitArtifact, expectReact }) {
  const outcomes = [], downloads = [], observedDownloads = [], clipboardOutcomes = [], qualifications = [
    'Private Chromium fixture. No live Figma reference, backend version service, live collaboration, OS IME, latency or launch claim.',
    'Declared DOM composition events are event-level lifecycle evidence only.',
    'Asset controls retain native whole-selection export semantics; row indexes do not imply per-asset/preset downloads.',
    'Canvas Ready menu uses public canonical world/canvas projection and audited native badge metrics for this selected-frame fixture; no debug command or arbitrary badge eligibility claim.',
    'Clipboard holds happen after the actual external write. Retirement cannot undo those already written bytes.',
    'Synthetic clipboard rejection denies only browser providers/fallback; native records, command results and ACKs are never replaced.',
    'No account/actor event transport, native history restore during search, or immutable server-version creation is assigned by this fixture.',
  ];
  if (!expectReact) qualifications.push('Frozen pre-Dev baseline: mapped snippet Copy is intentionally inert, result A→B→A can reappear, and React-only retained-input/late publication assertions are recorded as separate cutover cases.');
  let phase = 'bootstrap', failure = null, baselineRecords, baselineCursor;
  const panel = page.locator('#inspector-body .dev-mode-panel');
  const search = () => panel.locator('[data-dev-plugin-search]');
  const state = () => page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot());
  const saved = async () => {
    const url = new URL(page.url());assert.equal(url.pathname, '/design/');assert.notEqual(url.port, '8123');
    assert.equal(url.searchParams.get('manifest'), PROTOTYPE_QA_MANIFEST);assert.equal(url.searchParams.get('audit'), '1');
    for (const key of url.searchParams.keys()) assert.ok(['manifest', 'audit', 'doc'].includes(key), 'Only exact private fixture routes');
    const identity = url.searchParams.has('doc') ? `document:${url.searchParams.get('doc')}` : new URL(PROTOTYPE_QA_MANIFEST, url).href;
    return page.evaluate(({ key, name }) => [localStorage, sessionStorage].map(storage => {
      try { return JSON.parse(storage.getItem(key)); } catch { return null; }
    }).filter(value => value?.fileName === name).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null,
    { key: `figma-viewer:local-scene:${identity}`, name: PROTOTYPE_QA_NAME });
  };
  const records = async () => materializeEditorDevModeReactQaRecords(fixture, await saved());
  const settle = async () => {
    await page.waitForFunction(() => {
      if (document.body.classList.contains('viewer-loading-error')) throw Error(document.getElementById('viewer-loading-error')?.textContent);
      const viewport = document.getElementById('viewport');
      return document.body.classList.contains('viewer-ready') && window.FigmaViewerRuntime
        && viewport?.getAttribute('aria-busy') !== 'true' && !viewport?.classList.contains('is-page-switch-settling');
    }, null, { timeout: 30000 });
    await page.evaluate(async () => { await document.fonts.ready;await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
  };
  const eventually = async (read, accept, label) => {
    const deadline = Date.now() + 15000;let value;
    do { value = await read();if (accept(value)) return value;await page.waitForTimeout(50); } while (Date.now() < deadline);
    assert.fail(`${label}: ${JSON.stringify(value).slice(0, 12000)}`);
  };
  const capture = async (name, extra = {}) => {
    phase = name;await settle();
    outcomes.push({ name, ...extra, records: await records(), rawScene: await saved(), state: await state(),
      dom: await page.evaluate(() => {
        const selectors = ['#inspector-body', '#sidebar-panel', '.dev-mode-panel', '.dev-ready-tree', '.dev-ready-empty', '#inspector-tabs', '[data-dev-plugin-search]'];
        const surfaces = selectors.flatMap(selector => [...document.querySelectorAll(selector)].map(element => {
          const rect = element.getBoundingClientRect(), style = getComputedStyle(element);
          return { selector, html: element.outerHTML, rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
            style: { display: style.display, position: style.position, fontFamily: style.fontFamily, fontSize: style.fontSize,
              lineHeight: style.lineHeight, color: style.color, backgroundColor: style.backgroundColor, overflow: style.overflow } };
        }));
        const active = document.activeElement;
        const hint = document.getElementById('quick-tool-hint');
        if (!hint) throw new Error('Canonical Quick toolbar hint is mounted');
        return { bodyClass: document.body.className, focus: active?.outerHTML || null,
          selection: active instanceof HTMLInputElement ? { start: active.selectionStart, end: active.selectionEnd, value: active.value } : null,
          surfaces, hints: [hint.textContent],
          engines: [...document.querySelectorAll('[data-engine-runtime]')].map(element => ({ id: element.id, runtime: element.dataset.engineRuntime })) };
      }), providers: await page.evaluate(() => window.__devQaProviderEvidence) });
    await emitArtifact('dev-mode-outcomes.json', JSON.stringify({ phase, failure, expectReact, qualifications, outcomes, clipboardOutcomes, downloads }, null, 2) + '\n');
    await shot(name);
  };
  const unchanged = async (name, action) => {
    phase = name;const before = await records(), beforeCursor = cursor(await saved());await action();await settle();
    assert.deepEqual(await records(), before, `${name}: complete records unchanged`);
    assert.deepEqual(cursor(await saved()), beforeCursor, `${name}: complete native history unchanged`);
    await capture(name);
  };
  const mode = async value => {
    if ((await state()).activeToolbarMode !== value) await page.locator(`[data-toolbar-mode-option="${value}"]`).locator('..').click();
    await settle();assert.equal((await state()).activeToolbarMode, value);
  };
  const tab = async value => {
    const target = page.getByRole('tab', { name: value === 'plugins' ? 'Plugins' : 'Inspect', exact: true });
    await target.click();await settle();assert.equal(await target.getAttribute('aria-selected'), 'true');
    if (expectReact) assert.equal(await panel.getAttribute('data-dev-react-owner'), value);
  };
  const select = async (id, additive = false) => {
    const current = await state();
    if (current.activeToolbarMode === 'handoff' && !id.startsWith('layer-local:')) {
      await page.locator(`#sidebar-panel .dev-ready-row[data-node-id="${id}"]`).click({ modifiers: additive ? [modifier] : [] });
    } else {
      const node = id.startsWith('layer-local:') ? fixture.figmigEditorState.localObjects.find(item => item.id === id.slice(12)) : fixture.nodes.find(item => item.id === id);
      const ancestors = [];let parentId = node?.parentId;
      while (fixture.nodes.some(item => item.id === parentId)) { ancestors.unshift(parentId);parentId = fixture.nodes.find(item => item.id === parentId).parentId; }
      for (const ancestor of ancestors) {
        const row = page.locator(`#sidebar-panel .layer-row[data-node-id="${ancestor}"]`);
        if (await row.getAttribute('aria-expanded') !== 'true' && await row.locator('[data-toggle-id]').count()) await row.locator('[data-toggle-id]').click();
      }
      await page.locator(`#sidebar-panel .layer-row[data-node-id="${id}"] .layer-name`).click({ modifiers: additive ? [modifier] : [] });
    }
    await settle();const selected = await state();
    if (id.startsWith('layer-local:')) assert.equal(selected.activeLocalObjectId, id.slice(12));
    else assert.equal(selected.selectedId, id);
  };
  const selectPage = async id => {
    const previousMode=(await state()).activeToolbarMode;
    // Dev intentionally hides Pages. Use the actual Design toolbar/Page
    // controls and return through the same real Dev route after navigation.
    if(previousMode==='handoff')await mode('design');
    await page.locator(`button[data-page-id="${id}"]`).click();await settle();assert.equal((await state()).pageId,id);
    if(previousMode==='handoff')await mode('handoff');
    assert.equal((await state()).pageId,id);assert.equal((await state()).activeToolbarMode,previousMode);
  };
  const empty = async () => {
    await mode('design');await page.locator('.viewer-canvas-focus-target[role="application"]').focus();
    for (let count = 0; count < 4 && (await state()).selectedId !== (await state()).pageId; count++) { await page.keyboard.press('Escape');await settle(); }
    assert.equal((await state()).selectedId, (await state()).pageId);await mode('handoff');await tab('inspect');
  };
  const code = () => panel.locator('.dev-mode-code-block-section pre code');
  const ui = async () => ({ language: await panel.locator('[data-dev-language]').inputValue(), unit: await panel.locator('[data-dev-unit]').inputValue() });
  const source = id => fixture.nodes.find(node => node.id === id);
  const openCanvasReadyMenu = async id => {
    await select(id);await page.locator('.viewer-canvas-focus-target[role="application"]').focus();
    await page.keyboard.press('Shift+2');await settle();
    // Ready is native canvas chrome, with no DOM button or production debug
    // port. Observe canonical world geometry through the public runtime, then
    // click the painted badge using the retained native 16px/.5px/-22.5px
    // metrics (also used by the installed Context Menu browser contract).
    const badge = await page.evaluate(id => {
      const runtime = window.FigmaViewerRuntime, state = runtime.getStateSnapshot();
      if (state.selectedId !== id || state.activeTool !== 'move' || state.activeMoveTool !== 'move') return null;
      const world = runtime.getCollaborationNodeRect(id), stage = runtime.getCanvasClientRect();
      if (!world || !stage || stage.width <= 0 || stage.height <= 0) return null;
      const topRight = runtime.clientPointFromWorld(world.x + world.width, world.y);
      const x = (topRight.clientX ?? topRight.x) - stage.left, y = (topRight.clientY ?? topRight.y) - stage.top;
      const clamp = (value, max) => Math.max(4, Math.min(value, Math.max(max, 4)));
      const rect = { x: stage.left + Math.round(clamp(x + .5 - 16, stage.width - 20)) + .5,
        y: stage.top + Math.round(clamp(y - 22.5, stage.height - 20)) + .5, width: 16, height: 16 };
      return { id, world, stage, topRight, rect, point: { x: rect.x + 8, y: rect.y + 8 } };
    }, id);
    assert.ok(badge, 'Actual selected frame supplies public native geometry');
    assert.ok(Number.isFinite(badge.point.x) && Number.isFinite(badge.point.y));
    assert.ok(badge.rect.x >= badge.stage.left && badge.rect.y >= badge.stage.top
      && badge.rect.x + badge.rect.width <= badge.stage.right && badge.rect.y + badge.rect.height <= badge.stage.bottom,
    'Native Ready badge click stays inside the actual canvas');
    await page.mouse.click(badge.point.x, badge.point.y);
    const menu = page.locator('#context-menu.context-menu--ready-dev-mode');await menu.waitFor();
    assert.deepEqual(await menu.locator('[data-context-action]').evaluateAll(items => items.map(item => ({ action: item.dataset.contextAction, id: item.dataset.contextId }))),
      ['open-ready-dev-mode', 'copy-ready-dev-mode-link', 'remove-ready-dev-mode-status'].map(action => ({ action, id })));
    assert.equal(await menu.locator('[role="separator"]').count(), 1);
    return badge;
  };
  const codeView = async value => { await panel.locator(`[data-dev-code-view="${value}"]`).click();await settle(); };
  const copy = async (name, action, expected) => {
    const beforeCount = await page.evaluate(() => window.__devQaProviderEvidence.clipboard.length);
    await action();
    await page.waitForFunction(before => window.__devQaProviderEvidence.clipboard.length === before + 1
      && window.__devQaProviderEvidence.clipboard.at(-1)?.state === 'completion-delivered', beforeCount);
    const actual = await eventually(() => page.evaluate(() => navigator.clipboard.readText()), value => value === expected, `${name}: exact external clipboard bytes`);
    const evidence = await page.evaluate(() => window.__devQaProviderEvidence);
    assert.equal(evidence.clipboard.length, beforeCount + 1, `${name}: one real writeText call`);
    clipboardOutcomes.push({ name, text: actual, evidence });await emitArtifact(`${name}.txt`, actual);
  };
  const onDownload = download => observedDownloads.push(download);page.on('download', onDownload);
  const download = async (name, action, extension, pngExpected = { width: 80, height: 48, center: [66, 110, 176, 255] }) => {
    const pending = page.waitForEvent('download');await action();const native = await pending;
    assert.equal(await native.failure(), null);const bytes = await readFile(await native.path()), filename = native.suggestedFilename();
    assert.ok(filename.toLowerCase().endsWith(`.${extension}`), `Native ${extension} filename`);assert.ok(bytes.length > 0);
    await emitArtifact(`${name}.${extension}`, bytes);
    const entry = { name, filename, bytes: bytes.length, sha256: sha(bytes), artifact: `${name}.${extension}` };
    if (extension === 'png') {
      entry.png = await page.evaluate(async encoded => {
        const image = await createImageBitmap(new Blob([Uint8Array.from(atob(encoded), char => char.charCodeAt(0))], { type: 'image/png' }));
        const canvas = new OffscreenCanvas(image.width, image.height), context = canvas.getContext('2d');context.drawImage(image, 0, 0);
        const result = { width: image.width, height: image.height, center: [...context.getImageData(Math.floor(image.width / 2), Math.floor(image.height / 2), 1, 1).data] };
        image.close();return result;
      }, bytes.toString('base64'));
      assert.deepEqual(entry.png, pngExpected);
    } else if (extension === 'svg') {
      entry.svg = bytes.toString('utf8');assert.match(entry.svg, /<svg\b/);assert.match(entry.svg, /viewBox="0 0 80 48"/);
    } else {
      entry.entries = zipEntries(bytes);assert.equal(entry.entries.length, 2);
      assert.deepEqual(entry.entries.map(item => item.name).sort(), ['Dev_Bundle_bitmap.png', 'Dev_Bundle_vector.svg']);
      for (const item of entry.entries) await emitArtifact(`${name}-${item.name}`, Buffer.from(item.base64, 'base64'));
    }
    downloads.push(entry);return entry;
  };
  const asset = index => panel.locator(`[data-dev-download-asset="${index}"]`);
  const restore = async () => page.evaluate(() => { window.__devQaCodec?.restore();delete window.__devQaCodec;window.__devQaProviders?.restore(); }).catch(() => {});
  try {
    assert.equal(fixture.meta.dev_migration_fixture, DEV_QA_MARKER);await settle();
    await page.locator('#inspector-zoom-trigger').click();await page.locator('[data-zoom-menu-action="zoom-50"]').click();await settle();
    baselineRecords = await records();baselineCursor = cursor(await saved());
    await unchanged('dev-entry-empty', async () => {
      await empty();assert.equal(await panel.locator('.dev-mode-empty-state').count(), 0); // panel itself owns empty state
      assert.equal(await panel.evaluate(element => element.classList.contains('dev-mode-empty-state')), true);
      assert.equal(await panel.locator('strong').innerText(), fixture.pages[0].name);
      assert.equal(await panel.locator('[data-dev-copy-code]').count(), 0);await tab('plugins');
      assert.equal(await panel.locator('[data-dev-plugin-run]').count(), 4);await tab('inspect');
    });checks.push('Entry, Page empty Inspect, Plugins catalog and acknowledged frame tabs');

    await select(ids.layout);await tab('inspect');
    await unchanged('dev-selected-layout', async () => {
      assert.equal(await panel.locator('.dev-mode-selection-title strong').innerText(), source(ids.layout).name);
      assert.equal(await code().textContent(), devModeCodeText(source(ids.layout), 'css', 'px'));
      assert.deepEqual(await panel.locator('.dev-mode-box-model-content strong').allTextContents(), ['160.56', '48.13']);
      assert.equal(await panel.locator('.dev-mode-box-model-content span').innerText(), '×');
      assert.deepEqual(await panel.locator('.dev-mode-box-model-side').allTextContents(), ['12.125', '16.25', '10.625', '14.75']);
      assert.match(await panel.locator('.dev-mode-box-model-foot').innerText(), /Border 1.13[\s\S]*Gap 8.13/);
    });checks.push('Fractional box geometry, native padding/border/gap and escaped layer name');

    await unchanged('dev-six-languages', async () => {
      assert.deepEqual(await panel.locator('[data-dev-language] option').evaluateAll(options => options.map(option => ({ value: option.value, label: option.textContent }))),
        [['css','CSS · Web'],['swiftui','SwiftUI · iOS'],['uikit','UIKit · iOS'],['compose','Compose · Android'],['xml','XML · Android'],['json','JSON · Data']].map(([value,label]) => ({value,label})));
      for (const [language, units] of pairs) {
        await panel.locator('[data-dev-language]').selectOption(language);await settle();
        assert.deepEqual(await panel.locator('[data-dev-unit] option').evaluateAll(options => options.map(option => option.value)), units);
        assert.equal(await panel.locator('[data-dev-unit]').inputValue(), units[0]);
        for (const unit of units) {
          await panel.locator('[data-dev-unit]').selectOption(unit);await settle();
          assert.equal(await code().textContent(), devModeCodeText(source(ids.layout), language, unit));
          await capture(`dev-code-${language}-${unit}`, { expectedCode: devModeCodeText(source(ids.layout), language, unit) });
        }
      }
      await panel.locator('[data-dev-language]').selectOption('css');await settle();
    });checks.push('All six languages and thirteen native language/unit pairs with complete code text');

    await unchanged('dev-list-properties-copy', async () => {
      await codeView('list');const declarations = devModeCssDeclarations(source(ids.layout));
      assert.deepEqual(await panel.locator('.dev-mode-property-row').evaluateAll(rows => rows.map(row => ({ property: row.querySelector('span')?.textContent, value: row.querySelector('button')?.textContent }))),
        declarations.map(({ property, value }) => ({ property, value })));
      const buttons = panel.locator('[data-dev-copy-property]');
      for (let index = 0; index < declarations.length; index++) await copy(`dev-property-${index}`, () => buttons.nth(index).click(), declarations[index].value);
      assert.equal(await panel.locator('[data-dev-code-view="list"]').getAttribute('aria-selected'), 'true');
      await codeView('code');await copy('dev-code-copy', () => panel.locator('[data-dev-copy-code]').click(), devModeCodeText(source(ids.layout), 'css', 'px'));
    });checks.push('Complete grouped declaration ordering, every property copy and Code copy bytes');

    await unchanged('dev-typography', async () => {
      await select(ids.text);await codeView('list');assert.equal(await panel.locator('.dev-mode-code-section h3').filter({ hasText: 'Typography' }).count(), 1);
      assert.deepEqual(await panel.locator('.dev-mode-property-row').evaluateAll(rows => rows.map(row => [row.querySelector('span')?.textContent, row.querySelector('button')?.textContent])),
        devModeCssDeclarations(source(ids.text)).map(row => [row.property, row.value]));
      await codeView('code');assert.equal(await code().textContent(), devModeCodeText(source(ids.text), 'css', 'px'));
    });checks.push('Native Arial italic Typography group and code escaping');

    await unchanged('dev-colors-copy', async () => {
      await select(ids.layout);const colors = devModeSelectionColors(source(ids.layout));
      assert.deepEqual(await panel.locator('.dev-mode-color-row').evaluateAll(rows => rows.map(row => ({ css: row.querySelector('strong')?.textContent, source: row.querySelectorAll('span')[1]?.textContent }))), colors.map(({ css, source }) => ({css, source})));
      for (let index = 0; index < colors.length; index++) await copy(`dev-color-${index}`, () => panel.locator('.dev-mode-color-row').nth(index).click(), colors[index].css);
      await copy('dev-colors-copy-all', () => panel.locator('[data-dev-copy-colors-inline]').click(), colors.map(color => color.css).join('\n'));
      await select(ids.noColors);assert.equal(await panel.locator('.dev-mode-color-row').count(), 0);
      assert.match(await panel.locator('.dev-mode-color-list').innerText(), /No inspectable colors/);
    });checks.push('Ordered effective paint alpha, gradient/effect colors, deduplication and no-colors branch');

    await unchanged('dev-code-connect-all', async () => {
      for (const id of [ids.react, ids.swift, ids.compose]) {
        await select(id);const mapping = normalizeDevModeCodeConnect(source(id)), snippet = devModeCodeConnectSnippet(source(id));
        assert.equal(await panel.locator('.dev-mode-code-connect-component strong').innerText(), mapping.componentName);
        assert.equal(await panel.locator('.dev-mode-code-connect-component div span').innerText(), mapping.filePath || mapping.sourceUrl || mapping.importPath || 'Mapped code component');
        assert.equal(await panel.locator('.dev-mode-code-connect pre code').textContent(), snippet);
        const button = panel.locator('[data-dev-copy-code-connect]');
        if (expectReact) { await button.focus();await copy(`dev-code-connect-copy-${id}`, () => button.press('Enter'), snippet); }
        else { const before = await page.evaluate(() => window.__devQaProviderEvidence.clipboard.length);await button.click();await settle();
          assert.equal(await page.evaluate(() => window.__devQaProviderEvidence.clipboard.length), before, 'Frozen baseline rendered Copy has no active command handler'); }
        await capture(`dev-code-connect-${id}`, { snippet, intentionalRepair: expectReact });
      }
      await select(ids.plain);assert.equal(await panel.locator('.dev-mode-code-connect').count(), 0);
    });checks.push('Three native Code Connect mapping families/defaults/source labels; explicit inert baseline Copy versus captured repair');

    await unchanged('dev-assets-metadata', async () => {
      for (const id of [ids.image, 'qa-video', ids.vector, ids.plain, ids.png, ids.svg, ids.zip]) {
        await select(id);assert.deepEqual(await panel.locator('.dev-mode-asset-row').evaluateAll(rows => rows.map(row => ({ name: row.querySelector('strong')?.textContent, detail: row.querySelector('small')?.textContent }))),
          devModeAssets(source(id)).map(({name,detail}) => ({name,detail})));await capture(`dev-assets-${id}`);
      }
    });checks.push('Resolved IMAGE, VIDEO, vector/render fallbacks and native export-preset metadata/order');
    await unchanged('dev-real-downloads', async () => {
      await select(ids.png);const png = await download('dev-png-download', () => asset(0).click(), 'png');assert.equal(png.filename, 'Dev_PNG.png');
      await select(ids.svg);const svg = await download('dev-svg-download', () => asset(0).click(), 'svg');assert.equal(svg.filename, 'Dev_SVG.svg');
      await select(ids.zip);await download('dev-bundle-first-row', () => asset(0).click(), 'zip');
      await download('dev-bundle-second-row', () => asset(1).click(), 'zip');
    });checks.push('Real PNG pixels/geometry, complete SVG and both selection-wide ZIP asset rows/CRC/entry bytes');

    await unchanged('dev-plugins-search', async () => {
      await select(ids.layout);await tab('plugins');assert.deepEqual(await panel.locator('[data-dev-plugin-run]').evaluateAll(buttons => buttons.map(button => button.dataset.devPluginRun)),
        ['figma-to-code','variables-to-css','design-lint','anima']);
      await search().fill('  LiNt  ');assert.equal(await panel.locator('[data-dev-plugin-run]').count(), 1);
      assert.equal(await panel.locator('[data-dev-plugin-run]').getAttribute('data-dev-plugin-run'), 'design-lint');
      await search().fill('no matching private plugin');assert.equal(await panel.locator('[data-dev-plugin-run]').count(), 0);
      await search().fill('');assert.equal(await panel.locator('[data-dev-plugin-run]').count(), 4);
      await search().fill('des');await search().evaluate(element => { element.setSelectionRange(1, 2);window.__devQaSearch = element; });
      await page.keyboard.insertText('e');assert.equal(await search().inputValue(), 'des');
      assert.deepEqual(await search().evaluate(element => ({ start: element.selectionStart, end: element.selectionEnd })), { start: 2, end: 2 });
      if (expectReact) assert.equal(await search().evaluate(element => element === window.__devQaSearch), true, 'React retains exact search input during its own publication');
      await search().fill('');
    });checks.push('Four native plugins, trimmed/case/no-match/clear search and same-scope input/caret publication');

    await unchanged('dev-four-local-generators', async () => {
      for (const id of ['figma-to-code','variables-to-css','design-lint','anima']) {
        const expected = calculateDevModePluginResult(id, source(ids.layout), {language:'css',unit:'px'}, 0);
        await panel.locator(`[data-dev-plugin-run="${id}"]`).click();await settle();
        assert.equal(await panel.locator('.dev-mode-plugin-result header strong').innerText(), expected.title);
        assert.deepEqual(await panel.locator('.dev-mode-plugin-result li').allTextContents(), [...expected.lines]);
        await copy(`dev-plugin-copy-${id}`, () => panel.locator('[data-dev-plugin-copy-result]').click(), expected.copyText);
        await capture(`dev-plugin-${id}`, { expected: {title:expected.title,lines:expected.lines,copyText:expected.copyText} });
      }
    });checks.push('All four actual local native calculators and exact complete Copy result text, without plugin/provider execution');

    await unchanged('dev-plugin-result-source-lifecycle', async () => {
      await select(ids.plain);assert.equal(await panel.locator('.dev-mode-plugin-result').count(), 0);
      await select(ids.layout);
      assert.equal(await panel.locator('.dev-mode-plugin-result').count(), expectReact ? 0 : 1, 'Explicit result lifetime tightening versus ID-based baseline');
      await mode('design');assert.equal(await panel.count(), 0);await mode('handoff');await tab('plugins');
      if (expectReact) assert.equal(await panel.locator('.dev-mode-plugin-result').count(), 0);
    });checks.push('Actual selection ABA and route exit result visibility with explicit baseline classification');

    await unchanged('dev-no-target-plugin', async () => {
      await empty();await tab('plugins');const button = panel.locator('[data-dev-plugin-run="design-lint"]');
      if (expectReact) assert.equal(await button.isDisabled(), true);else await button.click();
      assert.equal(await panel.locator('.dev-mode-plugin-result').count(), 0);
    });checks.push('No-target Plugins do not invent canonical target/result/history');

    if (expectReact) {
      await unchanged('dev-search-pan-zoom-retention', async () => {
        await select(ids.layout);await tab('plugins');await search().fill('Design');await search().focus();
        await search().evaluate(element => { window.__devQaSearch = element;element.setSelectionRange(1, 4); });
        const beforeCamera = (await state()).viewport, viewport = await page.locator('#viewport').boundingBox();assert.ok(viewport);
        const rect = {x:viewport.x+viewport.width/2,y:viewport.y+viewport.height/2};
        await page.mouse.move(rect.x + 30, rect.y + 12);await page.mouse.down({button:'middle'});
        try { await page.mouse.move(rect.x + 75, rect.y + 35, {steps:5}); } finally { await page.mouse.up({button:'middle'}); }await settle();
        const afterPan = (await state()).viewport;assert.ok(afterPan.panX !== beforeCamera.panX || afterPan.panY !== beforeCamera.panY);
        await page.keyboard.down('Control');try { await page.mouse.wheel(0, -90); } finally { await page.keyboard.up('Control'); }await settle();
        assert.notEqual((await state()).viewport.scale, afterPan.scale);
        const original = page.viewportSize();await page.setViewportSize({width:original.width+20,height:original.height+20});await settle();
        await page.setViewportSize(original);await settle();
        assert.equal(await search().evaluate(element => element === window.__devQaSearch && document.activeElement === element
          && element.value === 'Design' && element.selectionStart === 1 && element.selectionEnd === 4), true);
        await search().fill('');
      });checks.push('Actual native pan/zoom/viewport publications preserve exact React search DOM/caret/value');

      await unchanged('dev-declared-composition-foreign-retirement', async () => {
        await search().focus();const held = await search().elementHandle();assert.ok(held);
        await search().dispatchEvent('compositionstart', {data:''});await search().fill('lint');
        await search().dispatchEvent('keydown', {key:'Enter',code:'Enter',keyCode:229,isComposing:true});
        await search().dispatchEvent('compositionend', {data:'lint'});assert.equal(await panel.locator('[data-dev-plugin-run]').count(),1);
        await select(ids.plain);await mode('design');await mode('handoff');await tab('plugins');const afterForeign = await search().inputValue();
        await held.evaluate(element => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(element,'Late foreign query');
          element.dispatchEvent(new InputEvent('input',{bubbles:true}));element.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'Late foreign query'})); });
        await settle();assert.equal(await search().inputValue(), afterForeign, 'Detached retired input cannot publish to current scope');await held.dispose();await search().fill('');
      });checks.push('Declared composition plus actual foreign selection/route retirement deny detached old-input publication');
    }

    await unchanged('dev-handoff-fallback-link', async () => {
      await select(ids.layout);await tab('inspect');const pending = page.evaluate(() => { window.__devQaProviders.clipboardHold = true; });await pending;
      await panel.locator('[data-dev-copy-node-link]').click();
      await page.waitForFunction(() => window.__devQaProviders.pendingClipboard.length === 1);
      const value = await page.evaluate(() => navigator.clipboard.readText()), link = new URL(value), current = new URL(page.url());
      assert.equal(link.origin,current.origin);assert.equal(link.pathname,'/design/');assert.equal(link.searchParams.get('doc'),null);
      const hash = new URLSearchParams(link.hash.slice(1));assert.equal(hash.get('page'),'qa-page');assert.equal(hash.get('selection'),ids.layout);assert.equal(hash.get('mode'),'handoff');
      clipboardOutcomes.push({name:'dev-layer-link',text:value});await emitArtifact('dev-layer-link.txt',value);
      await page.evaluate(() => { window.__devQaProviders.clipboardHold=false;window.__devQaProviders.pendingClipboard.splice(0).forEach(pending=>pending.release()); });await settle();
    });checks.push('Real private-origin manifest handoff fallback link with exact Page/selection/mode and no server version');

    if (expectReact) {
      await unchanged('dev-late-completed-clipboard', async () => {
        await select(ids.layout);await page.evaluate(() => { window.__devQaProviders.clipboardHold=true; });
        const beforeWrites = await page.evaluate(() => window.__devQaProviderEvidence.clipboard.length);
        await panel.locator('[data-dev-copy-code]').click();await page.waitForFunction(() => window.__devQaProviders.pendingClipboard.length===1);
        assert.equal(await page.evaluate(() => navigator.clipboard.readText()),devModeCodeText(source(ids.layout),'css','px'));
        await mode('design');await select(ids.plain);await select(ids.layout);
        const beforeRelease = await page.evaluate(() => { const hint=document.getElementById('quick-tool-hint');return {focus:document.activeElement?.outerHTML,hintExists:!!hint,hint:hint?.textContent}; });
        assert.equal(beforeRelease.hintExists,true,'Canonical Quick toolbar hint exists before held clipboard completion');
        await page.evaluate(() => { window.__devQaProviders.clipboardHold=false;window.__devQaProviders.pendingClipboard.splice(0).forEach(pending=>pending.release()); });await settle();
        const afterRelease = await page.evaluate(() => { const hint=document.getElementById('quick-tool-hint');return {focus:document.activeElement?.outerHTML,hintExists:!!hint,hint:hint?.textContent}; });
        assert.equal(afterRelease.hintExists,true,'Canonical Quick toolbar hint exists after held clipboard completion');
        assert.deepEqual(afterRelease,beforeRelease);
        assert.equal(await page.evaluate(() => window.__devQaProviderEvidence.clipboard.length),beforeWrites+1);await mode('handoff');await tab('inspect');
      });checks.push('Already completed real clipboard bytes survive; late retired completion has no new-scope hint/focus/publication');
    }
    await unchanged('dev-declared-clipboard-failure', async () => {
      await select(ids.layout);await tab('inspect');const oldText = await page.evaluate(() => navigator.clipboard.readText());
      await page.evaluate(() => { window.__devQaProviders.clipboardReject=true;window.__devQaProviders.fallbackReject=true; });
      try { await panel.locator('[data-dev-copy-code]').click();await settle();
        assert.equal(await page.evaluate(() => navigator.clipboard.readText()),oldText);
        assert.equal(await page.locator('body > textarea[readonly][style*="-9999px"]').count(),0,'Actual fallback temporary textarea cleaned');
        assert.equal(await page.evaluate(() => window.__devQaProviderEvidence.fallback.at(-1)?.syntheticRejection),true);
      } finally { await page.evaluate(() => { window.__devQaProviders.clipboardReject=false;window.__devQaProviders.fallbackReject=false; }); }
    });checks.push('Explicit synthetic writeText/fallback denial leaves native records/history and external text unchanged');

    if (expectReact) {
      await unchanged('dev-real-codec-retirement', async () => {
        await select(ids.png);
        await page.evaluate(() => {
          const original = HTMLCanvasElement.prototype.toBlob;
          const provider = {pending:[],enabled:true,restore(){this.enabled=false;for(const pending of this.pending.splice(0))pending.release();HTMLCanvasElement.prototype.toBlob=original;}};
          HTMLCanvasElement.prototype.toBlob = function(callback,type,quality){const hold=provider.enabled&&this.width===80&&this.height===48&&type==='image/png';
            return original.call(this,blob=>{if(hold)provider.pending.push({release:()=>callback(blob)});else callback(blob);},type,quality);};window.__devQaCodec=provider;
        });
        try {
          const before = observedDownloads.length;await asset(0).click();await page.waitForFunction(()=>window.__devQaCodec.pending.length===1);
          await mode('design');await select(ids.svg);await select(ids.png);await selectPage('qa-other-page');
          await page.evaluate(()=>window.__devQaCodec.pending.shift().release());await settle();await page.waitForTimeout(120);assert.equal(observedDownloads.length,before);
          await selectPage('qa-page');await select(ids.png);await mode('handoff');await tab('inspect');await asset(0).click();await page.waitForFunction(()=>window.__devQaCodec.pending.length===1);
          await mode('design');await select(ids.svg);await mode('handoff');await tab('inspect');await download('dev-newer-svg-after-held-png',()=>asset(0).click(),'svg');const afterNew=observedDownloads.length;
          await mode('design');await page.evaluate(()=>window.__devQaCodec.pending.shift().release());await settle();await page.waitForTimeout(120);
          assert.equal(observedDownloads.length,afterNew);await mode('handoff');await tab('inspect');
        } finally { await page.evaluate(()=>{window.__devQaCodec.restore();delete window.__devQaCodec;}); }
      });checks.push('Real held PNG callbacks retire on selection/Page/route; newer native SVG remains accepted');
    }

    await unchanged('dev-local-inspection-and-mixed-primary', async () => {
      await mode('design');await select(`layer-local:${ids.local}`);await mode('handoff');await tab('inspect');
      assert.equal(await panel.locator('.dev-mode-selection-title strong').innerText(),'Local Dev rectangle');
      await panel.locator('[data-dev-language]').selectOption('json');await settle();const localJson=JSON.parse(await code().textContent());
      assert.equal(localJson.id,ids.local);assert.equal(localJson.name,'Local Dev rectangle');
      assert.equal(localJson.properties.Layout.width,'80px');assert.equal(localJson.properties.Layout.height,'48px');await capture('dev-local-rectangle-json',{localJson});
      await mode('design');await select(`layer-local:${ids.localText}`);await mode('handoff');await tab('inspect');
      assert.equal(await panel.locator('.dev-mode-selection-title strong').innerText(),'Local Dev text');
      await panel.locator('[data-dev-language]').selectOption('css');await settle();assert.match(await code().textContent(),/font-family: "Arial"/);
      await mode('design');await select(ids.png);await select(`layer-local:${ids.local}`,true);await mode('handoff');await tab('inspect');
      assert.equal(await panel.locator('.dev-mode-selection-title strong').innerText(),'Local Dev rectangle');
    });checks.push('Actual normalized local rectangle/Text and mixed-primary Dev inspection without authored record writes');

    await unchanged('dev-locked-inspection', async () => {
      for(const id of ['qa-locked','qa-locked-child']){
        await select(id);assert.equal(await panel.locator('[data-dev-copy-code]').isDisabled(),false);
        const text=await code().textContent();await copy(`dev-locked-copy-${id}`,()=>panel.locator('[data-dev-copy-code]').click(),text);
      }
      await download('dev-effectively-locked-child-download',()=>asset(0).click(),'png',{width:80,height:50,center:[66,110,176,255]});
    });checks.push('Locked frame and inherited locked child remain inspectable/copyable/exportable without authoring capability');

    await unchanged('dev-ready-tree-commands', async () => {
      assert.equal(await page.locator('.dev-ready-row[data-node-id="qa-frame-a"] [data-status="ready"]').count(),1);
      assert.equal(await page.locator('.dev-ready-row[data-node-id="qa-frame-b"] [data-status="completed"]').count(),1);
      if(expectReact)assert.equal(await page.locator('.dev-ready-tree').getAttribute('data-dev-react-owner'),'ready');
      await select('qa-frame-a');await select(ids.layout);await select(ids.plain,true);
      assert.ok((await state()).selectedLayerTreeIds.includes(ids.layout));assert.ok((await state()).selectedLayerTreeIds.includes(ids.plain));
      await select(ids.layout);const rowIds=await page.locator('.dev-ready-row[data-node-id]').evaluateAll(rows=>rows.map(row=>row.dataset.nodeId));
      await page.locator(`.dev-ready-row[data-node-id="${ids.plain}"]`).click({modifiers:['Shift']});await settle();
      const start=rowIds.indexOf(ids.layout),end=rowIds.indexOf(ids.plain);
      assert.deepEqual([...(await state()).selectedLayerTreeIds].sort(),rowIds.slice(Math.min(start,end),Math.max(start,end)+1).sort(),'Actual Ready Shift range follows complete visible DFS order');
      const keyboard=page.locator('.dev-ready-row[data-node-id="qa-frame-b"]');await keyboard.focus();await keyboard.press('Enter');await settle();assert.equal((await state()).selectedId,'qa-frame-b');
      await page.locator('.dev-ready-row[data-node-id="qa-frame-a"]').click({button:'right'});
      const rowMenu=page.locator('#context-menu');await rowMenu.locator('[data-context-action="copy-layer"]').waitFor();
      assert.equal(await rowMenu.locator('[data-context-action="copy-layer"]').getAttribute('data-context-id'),'qa-frame-a');
      assert.equal(await rowMenu.locator('[data-context-action="open-ready-dev-mode"], [data-context-action="remove-ready-dev-mode-status"]').count(),0);
      assert.equal((await rowMenu.getAttribute('class')).includes('context-menu--ready-dev-mode'),false);
      await capture('dev-ready-row-context-menu');await page.keyboard.press('Escape');
      const badge=await openCanvasReadyMenu('qa-frame-a');await capture('dev-ready-context-menu',{badge});
      await page.locator('[data-context-action="open-ready-dev-mode"]').click();await settle();
      assert.equal((await state()).activeToolbarMode,'handoff');assert.equal((await state()).selectedId,'qa-frame-a');
      assert.equal(await page.getByRole('tab',{name:'Inspect',exact:true}).getAttribute('aria-selected'),'true');
      await capture('dev-ready-open-in-dev-mode');await selectPage('qa-other-page');
      assert.equal(await page.locator('.dev-ready-empty strong').innerText(),'Nothing is ready yet');await selectPage('qa-page');await select(ids.layout);
    });checks.push('Ready/Completed DFS rows, actual normal/additive/Shift-range/keyboard selection, ordinary native row menu, painted Ready badge Open in Dev Mode and no-ready Page');

    phase='dev-ready-native-remove-undo-redo';
    const removalBadge=await openCanvasReadyMenu('qa-frame-a');
    const beforeReady=await records(), beforeReadyCursor=cursor(await saved());
    await page.locator('[data-context-action="remove-ready-dev-mode-status"]').click();await settle();
    const afterReady=await eventually(records,value=>value.documents.find(node=>node.id==='qa-frame-a').devModeReady===false,'Actual native Ready removal');
    const stripped=collection=>collection.map(node=>Object.fromEntries(Object.entries(node).filter(([key])=>!DEV_MODE_READY_HISTORY_KEYS.includes(key))));
    assert.deepEqual(stripped(afterReady.documents),stripped(beforeReady.documents));assert.deepEqual(afterReady.pages,beforeReady.pages);assert.deepEqual(afterReady.locals,beforeReady.locals);
    const afterReadyCursor=cursor(await saved());
    assert.equal(afterReadyCursor.undo.length,beforeReadyCursor.undo.length+1);await capture('dev-ready-native-remove',{badge:removalBadge});
    assert.equal((await state()).activeToolbarMode,'handoff');await page.locator('.viewer-canvas-focus-target[role="application"]').focus();
    await page.keyboard.press(`${modifier}+z`);await settle();
    assert.deepEqual(await records(),afterReady,'Actual Dev Mode Undo denial retains complete native records');
    assert.deepEqual(cursor(await saved()),afterReadyCursor,'Actual Dev Mode Undo denial retains complete history cursor');
    assert.equal(await page.locator('#quick-tool-hint').count(),1,'Canonical Quick toolbar hint exists for native shortcut denial');
    await eventually(()=>page.locator('#quick-tool-hint').textContent(),text=>text==='Dev Mode is read-only.','Actual native read-only shortcut hint');
    await capture('dev-ready-handoff-undo-denied');
    const history=async(redo,expected,undoCount,redoCount)=>{
      const previousMode=(await state()).activeToolbarMode;
      if(previousMode==='handoff')await mode('design');
      await page.locator('.viewer-canvas-focus-target[role="application"]').focus();await page.keyboard.press(`${modifier}+${redo?'Shift+':''}z`);await settle();
      assert.deepEqual(await records(),expected,'Actual Design history terminal restores complete native records');
      const current=cursor(await saved());assert.equal(current.undo.length,undoCount);assert.equal(current.redo.length,redoCount);
      if(previousMode==='handoff')await mode('handoff');
      assert.equal((await state()).activeToolbarMode,previousMode);assert.deepEqual(await records(),expected);
    };
    await history(false,beforeReady,beforeReadyCursor.undo.length,afterReadyCursor.redo.length+1);await capture('dev-ready-native-undo');
    await history(true,afterReady,afterReadyCursor.undo.length,afterReadyCursor.redo.length);await capture('dev-ready-native-redo');
    await history(false,beforeReady,beforeReadyCursor.undo.length,afterReadyCursor.redo.length+1);
    checks.push('Retained native Ready Remove status changes only Ready fields with one full-record transaction; Dev Undo denial and actual Design Undo/Redo retain native policy');

    await unchanged('dev-boundary-regressions',async()=>{
      await mode('design');assert.equal(await panel.count(),0);await select(ids.plain);await page.locator('[data-inspector-tab="prototype"]').click();await settle();
      assert.equal(await page.locator('.design-panel.prototype-panel').count(),1);await mode('motion');assert.equal(await page.locator('#motion-timeline').isVisible(),true);
      await mode('handoff');await tab('inspect');assert.equal(await panel.count(),1);
    });checks.push('Dev→Design/Prototype/Motion→Dev keeps installed shared owners and no ghost Dev UI');
    const beforeReload=await records(), cursorReload=cursor(await saved());await page.reload();await settle();await mode('handoff');await select(ids.layout);await tab('inspect');
    assert.deepEqual(await records(),beforeReload);assert.deepEqual(cursor(await saved()),cursorReload);await capture('dev-cold-reload');
    checks.push('Cold reload retains complete canonical records/locals/Pages/history after read-only Dev UI and Ready Undo');
    assert.deepEqual(await records(),baselineRecords);assert.equal(cursor(await saved()).undo.length,baselineCursor.undo.length);

    phase='dev-readonly-loader';await page.addInitScript({content:`(${installPrototypeReactQaReadonlyServices.toString()})();(${installDevModeReadonlyExportFailureTransport.toString()})();`});
    const viewer=new URL(page.url());viewer.searchParams.set('doc',PROTOTYPE_QA_VIEW_DOCUMENT);viewer.hash='page=qa-page';await page.goto(viewer.href);await settle();
    assert.equal(await page.evaluate(()=>window.FigmaViewerSessionAccess?.role),'viewer');assert.equal(await page.evaluate(()=>window.FigmaViewerSessionAccess?.canEdit),false);
    await unchanged('dev-viewer-role-inspect-plugins-copy',async()=>{
      await mode('handoff');await select(ids.layout);await tab('inspect');const text=await code().textContent();
      await copy('dev-viewer-code',()=>panel.locator('[data-dev-copy-code]').click(),text);await tab('plugins');
      await panel.locator('[data-dev-plugin-run="design-lint"]').click();await settle();assert.equal(await panel.locator('.dev-mode-plugin-result header strong').innerText(),'Design Lint');
      await tab('inspect');await mode('design');await select(ids.png);await mode('handoff');await tab('inspect');
      assert.equal(await asset(0).isDisabled(),false);
      await download('dev-viewer-native-png',()=>asset(0).click(),'png');assert.equal(await page.evaluate(()=>window.FigmaViewerSessionAccess?.canEdit),false);
    });checks.push('Ordinary native viewer loader permits Dev copy/plugins/native browser export under declared service 503, and leaves readonly role unchanged');
    const transport=await page.evaluate(()=>window.__prototypeAtomicQaReadonlyTransport);assert.deepEqual(transport?.unexpected,[]);await emitArtifact('dev-readonly-transport.json',JSON.stringify(transport,null,2));
    const exportTransport=await page.evaluate(()=>window.__devQaReadonlyExportTransport);assert.deepEqual(exportTransport?.unexpected,[]);await emitArtifact('dev-readonly-export-transport.json',JSON.stringify(exportTransport,null,2));
  }catch(error){failure=String(error?.stack||error);throw error;}
  finally{
    await restore();page.off('download',onDownload);
    await emitArtifact('dev-mode-outcomes.json',JSON.stringify({phase,failure,expectReact,qualifications,outcomes,clipboardOutcomes,downloads,observedDownloadCount:observedDownloads.length},null,2)+'\n');
  }
}
