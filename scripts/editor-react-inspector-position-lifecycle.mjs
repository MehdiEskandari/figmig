import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';

/** Mounted React acceptance. All writes enter through real inputs/pointers or
 * browser hash navigation; native records and persisted history are read only. */
export async function checkInspectorPositionLifecycle({page, checks, root, field, select, expand, settle, state, scene, nodes, eventually, roundTrip, capture}) {
  await select('position-a');
  const beforeDraft = await nodes(), host = await page.locator('#editor-inspector-position-root').elementHandle();
  const input = await field('x').elementHandle(); assert.ok(host && input);
  await field('x').fill('61.'); await settle();
  assert.equal(await field('x').inputValue(), '61.');
  assert.equal(await input.evaluate(element => element.isConnected && element === document.activeElement), true, 'Native live geometry publication keeps the actual focused input');
  assert.equal(await host.evaluate(element => element === document.getElementById('editor-inspector-position-root')), true);
  await field('x').press('Escape'); await settle();
  await eventually(nodes, value => isDeepStrictEqual(value, beforeDraft), 'Stable input Escape restores complete records');
  checks.push('Mounted Position retains the same host and focused input during live geometry publication and cancels to exact native records');

  await roundTrip('position-a', async () => {
    await field('x').focus(); await field('x').press('Shift+ArrowUp'); await field('x').press('Enter');
  }, (after, before) => after.x === before.x + 10, 'position-keyboard-step');
  await select('position-a');
  await roundTrip('position-a', async () => {
    const handle = root.locator('.design-position-field--x .design-position-field-prefix');
    const bounds = await handle.boundingBox(); assert.ok(bounds);
    const x = bounds.x + bounds.width / 2, y = bounds.y + bounds.height / 2;
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 24, y, {steps: 8}); await page.mouse.up();
  }, (after, before) => after.x !== before.x, 'position-scrub-commit');
  checks.push('Shift+ArrowUp and a completed real pointer scrub each publish one native history action with exact full-record Undo/Redo');

  await select('position-a');
  const beforeNoop = await nodes(), undoCount = (await scene())?.historyState?.undo?.length ?? 0;
  const currentX = await field('x').inputValue(); await field('x').fill(currentX); await field('x').press('Enter'); await settle();
  assert.deepEqual(await nodes(), beforeNoop);
  assert.equal((await scene())?.historyState?.undo?.length ?? 0, undoCount, 'Unchanged scalar cannot create a phantom Undo entry');
  checks.push('Committing an unchanged Position value preserves both native records and the actual persisted history cursor');

  await select('position-absolute');
  const trigger = root.getByRole('combobox', {name: 'Horizontal constraints', exact: true});
  await trigger.focus(); await trigger.press('ArrowDown');
  const menu = page.getByRole('menu', {name: 'Horizontal constraints', exact: true}); await menu.waitFor();
  const beforeKeys = await nodes(), selection = await state();
  for (const key of ['Delete', 'r', 'ArrowLeft', 'ArrowRight']) {
    await page.keyboard.press(key); await settle();
    assert.deepEqual(await nodes(), beforeKeys, `Constraints owns ${key} without document edits`);
    const after = await state(); assert.equal(after.selectedId, selection.selectedId); assert.equal(after.activeTool, selection.activeTool);
  }
  await page.keyboard.press('End');
  assert.equal(await menu.getByRole('menuitemradio', {name: 'Scale', exact: true}).evaluate(element => element === document.activeElement), true);
  await page.keyboard.press('Escape'); await menu.waitFor({state: 'hidden'});
  assert.equal(await trigger.evaluate(element => element === document.activeElement), true);
  checks.push('The real portaled constraints menu owns editor Delete, tool and arrow keys, supports End, and returns focus on Escape');

  await select('position-a');
  const beforePage = await nodes(); await field('x').fill('88.'); await settle();
  await page.evaluate(() => {location.hash = 'page=position-other-page';});
  await page.waitForFunction(() => window.FigmaViewerRuntime.getStateSnapshot().pageId === 'position-other-page'); await settle();
  await eventually(nodes, value => isDeepStrictEqual(value, beforePage), 'Hash page retirement cancels before the native source changes');
  assert.equal(await host.evaluate(element => element.isConnected), true, 'Unavailable Position parks its permanent host');
  await page.locator('[data-page-id="page-1"]').click(); await settle(); await expand('position-frame'); await select('position-a');
  assert.equal(await host.evaluate(element => element === document.getElementById('editor-inspector-position-root')), true);
  assert.equal(await root.count(), 1);
  await capture('position-page-retirement');
  checks.push('Actual hash navigation retires an active numeric preview before page replacement and returns the same permanent React host');
  await input.dispose(); await host.dispose();
}
