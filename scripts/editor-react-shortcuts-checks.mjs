import assert from 'node:assert/strict';

export async function checkKeyboardShortcuts({ page, checks, shot }) {
  const panel = page.locator('#keyboard-shortcuts-panel'), tabs = page.locator('#keyboard-shortcuts-tabs');
  const help = page.locator('#help-widget-button');
  const open = async () => {
    if (await panel.isVisible()) return;
    await help.click(); await page.locator('[data-help-widget-action="keyboard-shortcuts"]').click();
    await panel.waitFor({ state: 'visible' });
  };
  const focused = locator => locator.evaluate(element => element === document.activeElement);
  await open();
  assert.equal(await page.locator('[data-editor-keyboard-shortcuts="react"]').count(), 1);
  assert.equal(await page.evaluate(() => document.body.classList.contains('keyboard-shortcuts-open')), true);
  const tabStrip = await tabs.elementHandle();
  const inventory = [['essential', 3], ['tools', 13], ['view', 12], ['zoom', 12], ['text', 13], ['shape', 12], ['selection', 14], ['cursor', 7], ['edit', 12], ['transform', 9], ['arrange', 12], ['components', 7], ['layout', 0]];
  assert.equal(await tabs.locator('[role="tab"]').count(), inventory.length);
  await tabs.locator('[data-keyboard-shortcuts-tab="essential"]').focus();
  for (let index = 0; index < inventory.length; index++) {
    const [id, count] = inventory[index];
    if (index) await page.keyboard.press('ArrowRight');
    const tab = tabs.locator(`[data-keyboard-shortcuts-tab="${id}"]`);
    assert.equal(await tab.getAttribute('aria-selected'), 'true');
    assert.equal(await tab.getAttribute('tabindex'), '0'); assert.equal(await focused(tab), true);
    assert.equal(await panel.locator('[data-keyboard-shortcut-row-id]').count(), count);
    assert.equal(await tabStrip.evaluate(element => element.isConnected && element === document.getElementById('keyboard-shortcuts-tabs')), true);
  }
  checks.push('React shortcuts retain all thirteen tabs and126rows with a stable tab strip and coherent arrow-key focus');

  await page.keyboard.press('ArrowRight'); assert.equal(await tabs.locator('[data-keyboard-shortcuts-tab="essential"]').getAttribute('aria-selected'), 'true');
  await page.keyboard.press('End'); assert.equal(await tabs.locator('[data-keyboard-shortcuts-tab="layout"]').getAttribute('aria-selected'), 'true');
  await page.keyboard.press('Home'); assert.equal(await tabs.locator('[data-keyboard-shortcuts-tab="essential"]').getAttribute('aria-selected'), 'true');
  await tabs.locator('[data-keyboard-shortcuts-tab="tools"]').click();
  assert.equal(await panel.locator('.keyboard-shortcuts-icon-cell svg').count(), 13);
  assert.equal(await focused(tabs.locator('[data-keyboard-shortcuts-tab="tools"]')), true);
  checks.push('tab wrap/Home/End and actual Tools-tab pointer clicks work with all thirteen typed SVG tool icons');

  // Set a known camera using its real control; the drawer stays nonmodal.
  await page.locator('#inspector-zoom-trigger').click();
  await page.locator('#inspector-zoom-input').fill('100'); await page.locator('#inspector-zoom-input').press('Enter');
  await page.waitForFunction(() => document.getElementById('zoom-value')?.textContent === '100%');
  await tabs.locator('[data-keyboard-shortcuts-tab="zoom"]').click();
  const zoomIn = panel.locator('[data-keyboard-shortcut-row-id="zoom:zoom-in:0:1"]');
  const rowNode = await zoomIn.elementHandle();
  await page.keyboard.press('Meta+Equal');
  await page.waitForFunction(() => document.querySelector('[data-keyboard-shortcut-row-id="zoom:zoom-in:0:1"]')?.classList.contains('keyboard-shortcuts-row--feedback-first'));
  const camera = Number.parseFloat(await page.locator('#inspector-zoom-trigger').innerText());
  assert.ok(camera >= 114 && camera <= 116, `one engine zoom command should produce115%,received${camera}%`);
  assert.equal(await zoomIn.locator('.keyboard-shortcuts-key--feedback-first').count(), 2);
  await page.waitForFunction(() => document.querySelector('[data-keyboard-shortcut-row-id="zoom:zoom-in:0:1"]')?.classList.contains('keyboard-shortcuts-row--learned'));
  assert.equal(await rowNode.evaluate(element => element.isConnected && element === document.querySelector('[data-keyboard-shortcut-row-id="zoom:zoom-in:0:1"]')), true);
  assert.equal(await tabStrip.evaluate(element => element.isConnected), true);
  await shot('shortcuts-zoom-learned');
  checks.push('actual zoom dispatch runs once; first-use feedback becomes learned without remounting the row or tab strip');

  await page.keyboard.press('Meta+Equal');
  await page.waitForFunction(() => document.querySelectorAll('[data-keyboard-shortcut-row-id="zoom:zoom-in:0:1"] .keyboard-shortcuts-key--feedback-repeat').length === 2);
  assert.equal(await zoomIn.evaluate(element => element.classList.contains('keyboard-shortcuts-row--learned')), true);
  await tabs.locator('[data-keyboard-shortcuts-tab="view"]').click();
  await tabs.locator('[data-keyboard-shortcuts-tab="zoom"]').click();
  assert.equal(await zoomIn.locator('[class*="keyboard-shortcuts-key--feedback-"]').count(), 0);
  assert.equal(await zoomIn.evaluate(element => element.classList.contains('keyboard-shortcuts-row--learned')), true);
  checks.push('repeat animation keeps learned progress; changing tabs retires old feedback while preserving that progress');

  await tabs.locator('[data-keyboard-shortcuts-tab="layout"]').click();
  const picker = page.locator('#keyboard-shortcuts-layout-picker'); await picker.click();
  const listbox = page.locator('#keyboard-shortcuts-layout-listbox'); await listbox.waitFor({ state: 'visible' });
  assert.equal(await listbox.locator('[role="option"]').count(), 18);
  const selected = await listbox.locator('[aria-selected="true"]').getAttribute('data-keyboard-shortcuts-layout-option');
  await page.keyboard.press('Home'); await page.keyboard.press('ArrowUp');
  assert.equal(await focused(listbox.locator('[role="option"]').last()), true);
  assert.equal(await listbox.locator('[aria-selected="true"]').getAttribute('data-keyboard-shortcuts-layout-option'), selected);
  await page.keyboard.press('Escape'); await listbox.waitFor({ state: 'hidden' }); assert.equal(await focused(picker), true);
  assert.equal(await panel.locator('.keyboard-shortcuts-layout__row').count(), 5);
  await shot('shortcuts-layout');
  checks.push('eighteen layout choices keep selection independent from roving focus; Escape returns to the picker and five measured keyboard rows remain intact');

  await page.locator('#keyboard-shortcuts-close').click(); await panel.waitFor({ state: 'hidden' });
  assert.equal(await focused(help), true); assert.equal(await page.evaluate(() => document.body.classList.contains('keyboard-shortcuts-open')), false);
  await open(); await tabs.locator('[data-keyboard-shortcuts-tab="zoom"]').click();
  assert.equal(await panel.locator('.keyboard-shortcuts-row--learned').count(), 0);
  assert.equal(await tabs.locator('.keyboard-shortcuts-panel__tab--completed').count(), 0);
  await page.keyboard.press('Escape'); await panel.waitFor({ state: 'hidden' }); assert.equal(await focused(help), true);
  checks.push('closing the drawer restores Help focus and retires practice progress before the next session');

  await page.locator('.layer-row[data-node-id="frame-a"]').click();
  const position = () => Promise.all(['X-position', 'Y-position'].map(label => page.locator(`input[aria-label="${label}"]`).inputValue()));
  const selectedPosition = await position();
  for (const focusTarget of ['.viewer-canvas-focus-target[role="application"]', '.layer-row[data-node-id="frame-a"]']) {
    await open(); await page.locator(focusTarget).focus();
    assert.equal(await focused(page.locator(focusTarget)), true);
    await page.keyboard.press('Escape'); await panel.waitFor({ state: 'hidden' });
    assert.equal(await page.locator('.layer-row[data-node-id="frame-a"]').getAttribute('aria-selected'), 'true');
    assert.deepEqual(await position(), selectedPosition);
    assert.equal(await focused(help), true);
  }
  await open(); await page.locator('#inspector-zoom-trigger').click(); await page.locator('#inspector-zoom-menu').waitFor({ state: 'visible' });
  await page.keyboard.press('Escape'); await page.locator('#inspector-zoom-menu').waitFor({ state: 'hidden' });
  assert.equal(await panel.isVisible(), true, 'Escape from a peer menu must not also dismiss the shortcuts drawer');
  await page.locator('.viewer-canvas-focus-target[role="application"]').focus();
  await page.keyboard.press('Escape'); await panel.waitFor({ state: 'hidden' });
  assert.equal(await page.locator('.layer-row[data-node-id="frame-a"]').getAttribute('aria-selected'), 'true');
  assert.deepEqual(await position(), selectedPosition);
  checks.push('Escape from selected canvas or Layers closes shortcuts before selection.clear; a visible View menu keeps its own Escape priority');
}
