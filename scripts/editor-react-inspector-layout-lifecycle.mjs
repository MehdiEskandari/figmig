import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';

/** Mounted acceptance only. Native records/history are read, never injected. */
export async function checkInspectorLayoutLifecycle({ page, checks, root, select, expand,
  settle, records, scene, restoreRecords, roundTrip, capture }) {
  const carrier = property => root.locator(`[data-inspector-layout-field="${property}"]`);
  const editor = property => carrier(property).locator('input.design-inline-editor');
  const open = async property => {
    if (!await editor(property).isVisible()) await carrier(property).locator('.design-input strong').click();
    else await editor(property).click();
    return editor(property);
  };
  await select('layout-a');
  const host = await page.locator('#editor-inspector-layout-root').elementHandle();
  assert.ok(host);
  try {
    const beforeDraft = await records(), width = await open('width'), input = await width.elementHandle();
    assert.ok(input);
    try {
      const beforeDraftBox = await page.locator('#document-selection-frame').boundingBox();
      assert.ok(beforeDraftBox);
      await width.fill('101.'); await settle();
      assert.equal(await width.inputValue(), '101.');
      assert.deepEqual(await page.locator('#document-selection-frame').boundingBox(), beforeDraftBox,
        'An incomplete typed width stays a draft and cannot move canvas bounds before Enter or blur');
      assert.equal(await input.evaluate(element => element.isConnected && element === document.activeElement), true,
        'Live reflow publication retains the actual focused Layout input');
      assert.equal(await host.evaluate(element => element === document.getElementById('editor-inspector-layout-root')), true);
      await width.press('Escape'); await settle();
      await restoreRecords(beforeDraft, 'Width Escape restores complete document/local records');
    } finally { await input.dispose(); }
    checks.push('Mounted Layout preserves its host, active input, incomplete numeric draft and canvas bounds; Escape restores all records');

    await roundTrip('layout-keyboard-width', async () => {
      const width = await open('width');
      await width.press('Shift+ArrowUp'); await width.press('Enter');
    }, (after, before) => after.documents.get('layout-a')?.width === before.documents.get('layout-a')?.width + 10);
    await roundTrip('layout-scrub-width', async () => {
      const handle = carrier('width').locator('[data-inspector-layout-scrub]');
      const rect = await handle.boundingBox(); assert.ok(rect);
      const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
      await page.mouse.move(x, y); await page.mouse.down();
      await page.mouse.move(x + 24, y, { steps: 8 }); await page.mouse.up();
    }, (after, before) => after.documents.get('layout-a')?.width !== before.documents.get('layout-a')?.width);
    checks.push('Layout Shift+ArrowUp and a real pointer scrub each produce one complete native Undo/Redo step');

    const beforeNoop = await records(), undoCount = (await scene())?.historyState?.undo?.length ?? 0;
    const sameWidth = await open('width'), value = await sameWidth.inputValue();
    await sameWidth.fill(value); await sameWidth.press('Enter'); await settle();
    assert.ok(isDeepStrictEqual(await records(), beforeNoop));
    assert.equal((await scene())?.historyState?.undo?.length ?? 0, undoCount,
      'Committing an unchanged Layout value cannot add a phantom history step');
    checks.push('Unchanged Layout numeric commit preserves complete records and the persisted native Undo cursor');

    const beforePage = await records(); await (await open('width')).fill('138.'); await settle();
    await page.evaluate(() => { location.hash = 'page=layout-other-page'; });
    await page.waitForFunction(() => window.FigmaViewerRuntime.getStateSnapshot().pageId === 'layout-other-page');
    await settle(); await restoreRecords(beforePage, 'Page replacement cancels active Layout preview before retiring its source');
    assert.equal(await host.evaluate(element => element.isConnected), true, 'Unavailable Layout retains its parked host');
    await page.locator('[data-page-id="page-1"]').click(); await settle();
    await expand('layout-frame'); await select('layout-a');
    assert.equal(await host.evaluate(element => element === document.getElementById('editor-inspector-layout-root')), true);
    assert.equal(await root.count(), 1);
    await capture('layout-page-retirement');
    checks.push('Actual hash page navigation cancels a held Layout edit and returns the same permanent React host');
  } finally { await host.dispose(); }
}
