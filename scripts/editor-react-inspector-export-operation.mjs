import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { createInspectorFrameFixture } from './editor-react-inspector-frame-capture.mjs';

const NAME = 'Inspector Export operation fixture', MARKER = 'editor-inspector-export-operation-v1';
const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
export function createInspectorExportOperationFixture() {
  const fixture = createInspectorFrameFixture();
  fixture.sourceFile = NAME;fixture.meta = { file_name: NAME, migration_fixture: MARKER };
  fixture.figmigEditorState = { fileName: NAME };
  fixture.nodes.find(node => node.id === 'inspector-rectangle').exportSettings = [{ format: 'PNG', constraint: '2x',
    constraintMode: 'scale', constraintValue: 2, suffix: '@2x', colorProfile: 'sRGB', imageResampling: 'Detailed',
    ignoreOverlappingLayers: true, includeBoundingBox: false, privateFixtureMetadata: { retained: true } }];
  fixture.nodes.find(node => node.id === 'inspector-sibling').exportSettings = [{ format: 'SVG', constraintMode: 'scale', constraintValue: 1 }];
  fixture.pages[0].exportSettings = [{ format: 'SVG', constraintMode: 'scale', constraintValue: 1 }];
  return fixture;
}

/** The sole provider override holds the browser's real completed PNG codec
 * callback. It never alters a record, selection, command, export bytes or
 * renderer. Every action below goes through the installed user interface. */
export async function checkInspectorExportOperation({ page, checks, shot, emitArtifact }) {
  assert.equal(process.env.FIGMIG_EDITOR_FOCUS_CHECK, 'inspector-export-operation');
  const url = new URL(page.url());
  assert.equal(url.protocol, 'http:');assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname));
  assert.equal(url.pathname, '/design/');assert.deepEqual(url.searchParams.getAll('manifest'), ['/fixture.json']);
  assert.equal(url.searchParams.get('audit'), '1');
  for (const key of url.searchParams.keys()) assert.ok(['manifest', 'audit', 'restore-local-scene'].includes(key));
  const response = await page.request.get(new URL('/fixture.json', url).href);assert.ok(response.ok());
  const fixture = await response.json();assert.equal(fixture.meta.file_name, NAME);assert.equal(fixture.meta.migration_fixture, MARKER);
  const downloads = [], evidence = [];let phase = 'bootstrap', failure = null;
  const onDownload = download => downloads.push(download);page.on('download', onDownload);
  const settle = async () => {
    await page.waitForFunction(() => document.body.classList.contains('viewer-ready')
      && !document.getElementById('viewport')?.classList.contains('is-page-switch-settling'));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  };
  const state = () => page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot());
  const select = async (id, additive = false) => {
    await page.locator(`#sidebar-panel .layer-row[data-node-id="${id}"] .layer-name`).click({ modifiers: additive ? [modifier] : [] });
    await settle();assert.equal((await state()).selectedLayerTreeIds.includes(id), true);
  };
  const journal = () => page.evaluate(name => Object.keys(localStorage).filter(key => key.startsWith('figma-viewer:local-scene:'))
    .map(key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } })
    .filter(value => value?.fileName === name).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null, NAME);
  const recordEvidence = async label => {
    const saved = await journal();evidence.push({ label, document: saved?.documentState || null, pages: saved?.pageState?.pages || null,
      undo: saved?.historyState?.undo?.length || 0, redo: saved?.historyState?.redo?.length || 0 });
  };
  const runButton = () => page.locator('#inspector-body [data-design-export-run="true"]');
  const downloaded = async (name, action) => {
    const pending = page.waitForEvent('download');await action();const result = await pending;
    assert.equal(await result.failure(), null);const bytes = await readFile(await result.path());
    await emitArtifact(name, bytes);return { bytes, filename: result.suggestedFilename() };
  };
  const pngEvidence = async bytes => page.evaluate(async encoded => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(atob(encoded), c => c.charCodeAt(0))], { type: 'image/png' }));
    const canvas = new OffscreenCanvas(image.width, image.height), ctx = canvas.getContext('2d');ctx.drawImage(image, 0, 0);
    const result = { width: image.width, height: image.height, center: [...ctx.getImageData(Math.floor(image.width / 2), Math.floor(image.height / 2), 1, 1).data] };
    image.close();return result;
  }, bytes.toString('base64'));
  const holdCount = count => page.waitForFunction(value => window.__privateExportCodec?.pending.length === value, count);
  const release = index => page.evaluate(index => {
    const provider = window.__privateExportCodec, entry = provider?.pending[index];
    if (!entry || entry.released) throw Error('Missing or already released private codec callback');
    entry.released = true;entry.deliver();
  }, index);
  try {
    if (!await page.locator('#sidebar-panel .layer-row[data-node-id="inspector-rectangle"]').count()) {
      await page.locator('#sidebar-panel [data-toggle-id="frame-a"]').click();await settle();
    }
    await select('inspector-rectangle');await recordEvidence('before');await shot('export-operation-initial');
    const current = await downloaded('export-current-png.png', () => runButton().click());
    assert.equal(current.filename, 'Stable_geometry_2x.png');
    assert.deepEqual(await pngEvidence(current.bytes), { width: 270, height: 180, center: [66, 110, 176, 255] });
    checks.push('Actual mounted PNG export preserves the authored 2x geometry, safe filename and blue document pixels');

    phase = 'install-private-codec';
    await page.evaluate(({ marker, name }) => {
      const url = new URL(location.href);
      if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.pathname !== '/design/'
        || url.searchParams.get('manifest') !== '/fixture.json' || url.searchParams.get('audit') !== '1'
        || document.getElementById('sidebar-file-name')?.textContent?.trim() !== name) throw Error('Wrong private export fixture');
      const original = HTMLCanvasElement.prototype.toBlob;
      const provider = { marker, pending: [], enabled: true, restore() {
        this.enabled = false;for (const entry of this.pending) if (!entry.released) { entry.released = true;entry.deliver(); }
        HTMLCanvasElement.prototype.toBlob = original;
      } };
      HTMLCanvasElement.prototype.toBlob = function(callback, type, quality) {
        const hold = provider.enabled && this.width === 270 && this.height === 180 && type === 'image/png';
        return original.call(this, blob => {
          if (hold) provider.pending.push({ released: false, deliver: () => callback(blob) });else callback(blob);
        }, type, quality);
      };
      window.__privateExportCodec = provider;
    }, { marker: MARKER, name: NAME });

    phase = 'selection-aba';const beforeRetired = downloads.length;
    await runButton().click();await holdCount(1);await shot('export-operation-held');
    await select('inspector-sibling');await select('inspector-rectangle');await release(0);await settle();
    await page.waitForTimeout(100);assert.equal(downloads.length, beforeRetired);
    await shot('export-operation-retired-aba');
    checks.push('A held real PNG callback cannot download after an actual Layers selection ABA');

    phase = 'retry';
    const retried = await downloaded('export-retry-png.png', async () => {
      await runButton().click();await holdCount(2);await release(1);
    });
    assert.deepEqual(await pngEvidence(retried.bytes), { width: 270, height: 180, center: [66, 110, 176, 255] });
    await shot('export-operation-retry');
    checks.push('The same selected layer can export again with exact real PNG pixels after its retired request');

    phase = 'late-result-after-new-download';await runButton().click();await holdCount(3);
    await select('inspector-sibling');
    const svg = await downloaded('export-current-sibling.svg', () => runButton().click());
    assert.match(svg.bytes.toString('utf8'), /<svg\b/);assert.match(svg.bytes.toString('utf8'), /60/);
    const afterNew = downloads.length;await release(2);await settle();await page.waitForTimeout(100);
    assert.equal(downloads.length, afterNew);await shot('export-operation-newer-result');
    checks.push('A retired PNG result cannot add a download or interrupt a newer SVG request');
    await page.evaluate(() => { window.__privateExportCodec.enabled = false; });

    phase = 'multi';await select('inspector-rectangle');await select('inspector-sibling', true);
    assert.equal(await page.locator('#inspector-body .design-export-mixed').innerText(), 'Click + to replace mixed export settings');
    const zip = await downloaded('export-current-selection.zip', () => runButton().click());
    const inspected = spawnSync('python3', ['-c', 'import zipfile,io,sys,json; z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())); assert z.testzip() is None; print(json.dumps([{ "name":i.filename,"size":i.file_size } for i in z.infolist()]))'],
      { input: zip.bytes, encoding: 'utf8' });
    assert.equal(inspected.status, 0, inspected.stderr);const files = JSON.parse(inspected.stdout);
    assert.equal(files.length, 2);assert.deepEqual(files.map(file => file.name).sort(), ['Second_selection.svg', 'Stable_geometry_2x.png']);
    assert.ok(files.every(file => file.size > 0));await emitArtifact('export-current-selection-files.json', JSON.stringify(files, null, 2) + '\n');
    await shot('export-operation-mixed-selection');
    checks.push('Mixed selection exports every authored PNG/SVG preset into one independently decoded ZIP with valid CRCs');

    phase = 'page';url.hash = 'page=page-1';await page.goto(url.href);await settle();
    const pageSection = page.locator('#inspector-body [data-design-page-section="export"]');
    await pageSection.waitFor({ state: 'visible' });
    const pageSvg = await downloaded('export-current-page.svg', () => pageSection.locator('[data-design-export-run="true"]').click());
    assert.match(pageSvg.bytes.toString('utf8'), /<svg\b/);assert.ok(pageSvg.bytes.length > svg.bytes.length);
    await shot('export-operation-page');await recordEvidence('after');
    assert.deepEqual(evidence.map(entry => [entry.undo, entry.redo]), [[0, 0], [0, 0]]);
    assert.deepEqual(evidence[1].document?.updatedNodes || [], evidence[0].document?.updatedNodes || []);
    assert.deepEqual(evidence[1].document?.addedNodes || [], []);assert.deepEqual(evidence[1].document?.removedNodeIds || [], []);
    checks.push('Actual Page SVG export works and all checked exports leave document/history journals unchanged');
  } catch (error) {
    failure = { phase, message: error.message };throw error;
  } finally {
    await page.evaluate(() => { window.__privateExportCodec?.restore();delete window.__privateExportCodec; }).catch(() => {});
    page.off('download', onDownload);
    await emitArtifact('export-operation-evidence.json', JSON.stringify({ failure, downloads: downloads.length, evidence }, null, 2) + '\n');
  }
}
