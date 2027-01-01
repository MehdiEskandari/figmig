import assert from 'node:assert/strict';

export async function checkUrlImport({ page, checks, shot }) {
  const originalUrl = page.url(), origin = new URL(originalUrl).origin;
  const jobId = '0123456789abcdef0123456789abcdef';
  const jobManifestPath = `/jobs/${jobId}/manifest.json`;
  const viewerPath = `/design/?manifest=${encodeURIComponent(jobManifestPath)}`;
  const fixtureManifest = await (await page.request.get(`${origin}/fixture.json`)).json();
  const requests = [], responses = []; let releasePending = null;
  const pattern = `${origin}/api/import-url`, manifestPattern = `${origin}${jobManifestPath}`;
  const browserManifestPattern = `${origin}/jobs/${jobId}/manifest.browser.json`;
  const importHandler = async route => {
    requests.push({ method: route.request().method(), body: route.request().postDataJSON() });
    const response = responses.shift() || { status: 500, json: { error: 'Unexpected fixture import request' } };
    if (response.hold) await new Promise(resolve => { releasePending = resolve; });
    await route.fulfill({ status: response.status || 201, json: response.json }).catch(error => {
      // Closing the modal intentionally aborts its fetch before this delayed
      // local reply. The store's non-cancellable/body-parse races are unit-tested.
      if (!response.hold) throw error;
    });
  };
  const manifestHandler = route => route.fulfill({ status: 200, json: fixtureManifest });
  const browserManifestHandler = route => route.fulfill({ status: 404, json: {} });
  await page.route(pattern, importHandler); await page.route(manifestPattern, manifestHandler); await page.route(browserManifestPattern, browserManifestHandler);
  const trigger = page.locator('#url-import-trigger'), dialog = page.locator('[data-url-import-shell]');
  const input = page.locator('[data-url-import-input]'), status = page.locator('#url-import-status');
  const proceed = page.locator('[data-url-import-form] [type="submit"]'), cancel = page.locator('[data-url-import-action="cancel"]'), close = page.locator('[data-url-import-action="close"]');
  const open = async () => { await trigger.evaluate(button => button.click()); await dialog.waitFor({ state: 'visible' }); };
  try {
    assert.equal(await page.locator('[data-editor-url-import="react"]').count(), 1);
    assert.equal(await trigger.isVisible(), false, 'the legacy toolbar entry remains hidden; this fixture claims dialog lifecycle only');
    await page.locator('#inspector-present-trigger').focus();
    await open(); await shot('url-import-dialog');
    assert.equal(await input.inputValue(), 'https://soft98.ir/');
    assert.equal(await input.evaluate(element => document.activeElement === element), true);
    assert.equal(await input.evaluate(element => element.selectionEnd - element.selectionStart), 'https://soft98.ir/'.length);
    assert.equal(await page.locator('.app').evaluate(element => element.inert), true);
    await proceed.focus(); await page.keyboard.press('Tab'); assert.equal(await close.evaluate(element => document.activeElement === element), true);
    await page.keyboard.press('Shift+Tab'); assert.equal(await proceed.evaluate(element => document.activeElement === element), true);
    await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'hidden' });
    assert.equal(await page.locator('.app').evaluate(element => element.inert), false);
    assert.equal(await page.locator('#inspector-present-trigger').evaluate(element => document.activeElement === element), true);
    checks.push('URL import dialog opens through its existing hidden trigger, selects its draft, isolates the editor, traps Tab and restores prior focus on Escape');

    await open(); await input.fill('https://'); await input.press('Enter');
    assert.equal(await status.innerText(), 'Enter a valid http(s) URL.'); assert.equal(await input.getAttribute('aria-invalid'), 'true'); assert.equal(requests.length, 0);
    await input.fill('https://example.test/page'); assert.equal(await status.innerText(), '');
    responses.push({ status: 503, json: { error: '<img src=x onerror=alert(1)> temporarily unavailable' } });
    await input.press('Enter');
    await page.waitForFunction(() => document.getElementById('url-import-status')?.textContent.includes('temporarily unavailable'));
    assert.equal(await dialog.locator('img').count(), 0); assert.equal(await input.isEnabled(), true);
    assert.deepEqual(requests, [{ method: 'POST', body: { url: 'https://example.test/page' } }]);
    checks.push('URL validation prevents incomplete requests; real local POST errors remain safe text and leave the draft editable for retry');

    responses.push({ json: { viewerUrl: 'https://external.invalid/design/?manifest=bad' } });
    await proceed.click(); await page.waitForFunction(() => document.getElementById('url-import-status')?.textContent.includes('invalid viewer address'));
    assert.equal(page.url(), originalUrl); assert.equal(await proceed.isEnabled(), true);
    assert.equal(requests.length, 2);
    checks.push('successful HTTP responses with an unsafe viewer destination stay in the form and never navigate');

    responses.push({ hold: true, json: { viewerUrl: `${origin}${viewerPath}`, jobId } });
    await proceed.click(); await page.waitForFunction(() => document.querySelector('[data-url-import-input]')?.disabled === true);
    assert.equal(await proceed.isDisabled(), true); assert.equal(await cancel.isEnabled(), true);
    // Wait until the local transport receives the request before cancelling it.
    const pendingDeadline = Date.now() + 5000;
    while (!releasePending && Date.now() < pendingDeadline) await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(releasePending, 'the delayed local import request was received');
    await cancel.click(); await dialog.waitFor({ state: 'hidden' });
    await open(); assert.equal(await input.inputValue(), 'https://example.test/page'); assert.equal(await status.innerText(), '');
    releasePending(); releasePending = null;
    await page.waitForTimeout(100);
    assert.equal(page.url(), originalUrl); assert.equal(await dialog.isVisible(), true); assert.equal(await status.innerText(), '');
    checks.push('Cancel stays available during import, aborts the request, and reopening remains isolated from its late local response');

    await page.locator('.url-import-modal-overlay').click({ position: { x: 8, y: 8 } }); await dialog.waitFor({ state: 'hidden' });
    assert.equal(await page.locator('.app').evaluate(element => element.inert), false);
    await open(); responses.push({ json: { viewerUrl: `${origin}${viewerPath}`, jobId } });
    await proceed.click();
    await page.waitForURL(`${origin}${viewerPath}`); await page.locator('#viewer-loading-skeleton').waitFor({ state: 'hidden', timeout: 45000 });
    assert.equal(await page.locator('[data-editor-url-import="react"]').count(), 1);
    assert.equal(await page.locator('[data-url-import-shell]').count(), 0);
    assert.equal(requests.length, 4);
    checks.push('overlay dismissal restores the editor and a validated converter job response loads the real design route successfully');
  } finally {
    releasePending?.();
    await page.unroute(pattern, importHandler); await page.unroute(manifestPattern, manifestHandler); await page.unroute(browserManifestPattern, browserManifestHandler);
    if (page.url() !== originalUrl) {
      await page.goto(originalUrl); await page.locator('#viewer-loading-skeleton').waitFor({ state: 'hidden', timeout: 45000 });
    } else await page.evaluate(() => window.FigmigEditorUI?.closeUrlImport());
  }
}
