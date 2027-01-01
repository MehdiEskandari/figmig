import assert from 'node:assert/strict';

export async function checkHelpShell({ page, checks, shot }) {
  const trigger = page.locator('#help-widget-button'), menu = page.locator('#help-widget-menu');
  const items = menu.locator('[data-help-widget-link], [data-help-widget-action]');
  const drawer = page.locator('#keyboard-shortcuts-panel');
  const focused = locator => locator.evaluate(element => element === document.activeElement);
  const open = async () => { if (await menu.isHidden()) await trigger.click(); await menu.waitFor({ state: 'visible' }); };
  const waitForFocus = selector => page.waitForFunction(selector => document.querySelector(selector) === document.activeElement, selector);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#editor-help-menu-root [data-editor-help-menu="react"]').count(), 1);
  assert.equal(await trigger.isEnabled(), true);
  await open(); await shot('shell-help');
  assert.equal(await trigger.getAttribute('aria-expanded'), 'true');
  assert.equal(await trigger.getAttribute('aria-controls'), 'help-widget-menu-list');
  assert.equal(await trigger.getAttribute('data-tooltip-submenu-open'), 'true');
  assert.equal(await items.count(), 12);
  assert.equal(await menu.locator('[role="separator"]').count(), 3);
  assert.equal(await focused(trigger), true, 'pointer opening retains trigger focus');
  await trigger.click(); await menu.waitFor({ state: 'hidden' });
  assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
  assert.equal(await trigger.getAttribute('aria-controls'), null);
  assert.equal(await trigger.getAttribute('data-tooltip-submenu-open'), 'false');
  checks.push('Help React shell retains twelve actions, three separators and synchronized trigger/tooltip ARIA');

  await trigger.focus(); await page.keyboard.press('ArrowDown');
  await waitForFocus('#help-widget-menu [data-help-widget-link]');
  assert.equal(await focused(items.first()), true);
  await page.keyboard.press('ArrowUp'); assert.equal(await focused(items.last()), true);
  await page.keyboard.press('ArrowDown'); assert.equal(await focused(items.first()), true);
  await page.keyboard.press('End'); assert.equal(await focused(items.last()), true);
  await page.keyboard.press('Home'); assert.equal(await focused(items.first()), true);
  await page.keyboard.press('Escape'); await menu.waitFor({ state: 'hidden' });
  assert.equal(await focused(trigger), true);
  await page.keyboard.press('ArrowUp'); assert.equal(await focused(items.last()), true);
  await page.keyboard.press('Escape');
  checks.push('Help Arrow keys, Home/End and wrapping skip separators; Escape restores the React trigger');

  for (const key of ['Enter', ' ']) {
    await trigger.focus(); await page.keyboard.press(key);
    await menu.waitFor({ state: 'visible' }); assert.equal(await focused(items.first()), true);
    await page.keyboard.press('Escape'); await menu.waitFor({ state: 'hidden' });
  }
  await trigger.focus(); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Tab');
  await menu.waitFor({ state: 'hidden' });
  await open(); await page.locator('#viewport').click({ position: { x: 350, y: 200 } });
  await menu.waitFor({ state: 'hidden' });
  checks.push('Enter/Space open Help once without canvas shortcuts; Tab and outside clicks dismiss it');

  await open();
  const links = await menu.locator('[data-help-widget-link]').evaluateAll(nodes => nodes.map(node => ({
    text: node.textContent.trim(), href: node.getAttribute('href'), target: node.getAttribute('target'), rel: node.getAttribute('rel'), role: node.getAttribute('role'),
  })));
  const guide = '/design/assets/help.html';
  assert.deepEqual(links, [
    ['Figmig editor guide', guide],
    ['Opening files', guide + '#open'],
    ['Missing fonts', guide + '#fonts'],
    ['Component properties', guide + '#components'],
    ['Agent setup', guide + '#agents'],
    ['Sharing and access', guide + '#sharing'],
    ['Workspace settings', guide + '#workspace'],
  ].map(([text, href]) => ({ text, href, rel: 'noopener noreferrer', target: '_blank', role: 'menuitem' })));
  const response = await page.request.get(new URL(guide, page.url()).href);
  assert.equal(response.status(), 200);
  const html = await response.text();
  for (const { href } of links.slice(1)) assert.ok(html.includes('id="' + href.split('#')[1] + '"'));
  assert.equal(await menu.locator('[data-help-widget-action="keyboard-shortcuts"]').getAttribute('aria-keyshortcuts'), 'Control+Shift+?');
  checks.push('all seven Help links preserve exact destinations, external-tab safety attributes and menu roles');

  await menu.locator('[data-help-widget-action="keyboard-shortcuts"]').click();
  await drawer.waitFor({ state: 'visible' }); await menu.waitFor({ state: 'hidden' });
  await waitForFocus('[data-keyboard-shortcuts-tab="essential"]');
  assert.equal(await page.locator('[data-keyboard-shortcuts-tab="essential"]').getAttribute('aria-selected'), 'true');
  assert.equal(await page.locator('#keyboard-shortcuts-content').innerText().then(text => text.trim().length > 0), true);
  await shot('shell-help-shortcuts');
  await page.keyboard.press('Escape'); await drawer.waitFor({ state: 'hidden' });
  assert.equal(await focused(trigger), true);
  checks.push('Help opens the real shortcuts drawer on Essential with engine-owned tab focus and returns focus on Escape');

  for (const key of ['Enter', 'Space']) {
    await open();
    const action = menu.locator('[data-help-widget-action="keyboard-shortcuts"]');
    await action.focus();
    await action.evaluate(element => {
      const audit = { clicks: 0, drawerOpens: 0, bubbledKeys: [] };
      const clicked = () => { audit.clicks++; };
      const keydown = event => { if (event.target.closest?.('#help-widget-root')) audit.bubbledKeys.push(event.key); };
      const observer = new MutationObserver(records => { audit.drawerOpens += records.length; });
      observer.observe(document.getElementById('keyboard-shortcuts-panel'), { attributes: true, attributeFilter: ['hidden'] });
      element.addEventListener('click', clicked);
      document.addEventListener('keydown', keydown);
      window.__figmigHelpKeyboardAudit = {
        read: () => audit,
        dispose() { observer.disconnect(); element.removeEventListener('click', clicked); document.removeEventListener('keydown', keydown); },
      };
    });
    try {
      await trigger.focus();
      for (const lateral of ['ArrowLeft', 'ArrowRight', 'Delete']) await page.keyboard.press(lateral);
      assert.equal(await focused(trigger), true, 'an open Help trigger also owns unhandled keys');
      await action.focus();
      for (const lateral of ['ArrowLeft', 'ArrowRight', 'Delete']) await page.keyboard.press(lateral);
      assert.equal(await focused(action), true, 'unhandled menu keys keep menu focus');
      assert.equal(await menu.isVisible(), true);
      await page.keyboard.down(key);
      try {
        assert.equal(await page.locator('#viewport').evaluate(element => element.classList.contains('is-space-pan')), false,
          'holding a Help action key must not activate canvas pan');
      } finally { await page.keyboard.up(key); }
      await drawer.waitFor({ state: 'visible' }); await menu.waitFor({ state: 'hidden' });
      await waitForFocus('[data-keyboard-shortcuts-tab="essential"]');
      assert.deepEqual(await page.evaluate(() => window.__figmigHelpKeyboardAudit.read()), { clicks: 1, drawerOpens: 1, bubbledKeys: [] },
        `${key} must activate the real action once without bubbling canvas keys`);
    } finally {
      await page.evaluate(() => { window.__figmigHelpKeyboardAudit?.dispose(); delete window.__figmigHelpKeyboardAudit; });
    }
    await page.keyboard.press('Escape'); await drawer.waitFor({ state: 'hidden' }); assert.equal(await focused(trigger), true);
  }
  checks.push('Enter and Space activate a focused Help action exactly once; lateral/Delete keys stay scoped and Space never enters canvas pan');

  await open(); await menu.locator('[data-help-widget-action="change-keyboard-layout"]').click();
  await drawer.waitFor({ state: 'visible' }); await menu.waitFor({ state: 'hidden' });
  const picker = page.locator('#keyboard-shortcuts-layout-picker'), listbox = page.locator('#keyboard-shortcuts-layout-listbox');
  await waitForFocus('#keyboard-shortcuts-layout-picker');
  assert.equal(await page.locator('[data-keyboard-shortcuts-tab="layout"]').getAttribute('aria-selected'), 'true');
  await shot('shell-help-layout');
  await page.keyboard.press('ArrowDown'); await listbox.waitFor({ state: 'visible' });
  const original = await listbox.locator('[aria-selected="true"]').getAttribute('data-keyboard-shortcuts-layout-option');
  assert.ok(original);
  assert.equal(await listbox.locator('[aria-selected="true"]').evaluate(element => element === document.activeElement), true);
  await page.keyboard.press('ArrowDown');
  const next = await page.evaluate(() => document.activeElement?.getAttribute('data-keyboard-shortcuts-layout-option'));
  assert.ok(next && next !== original, 'the drawer owns real keyboard layout choices');
  await page.keyboard.press('Enter'); await listbox.waitFor({ state: 'hidden' });
  await waitForFocus('#keyboard-shortcuts-layout-picker');
  assert.equal(await page.evaluate(() => localStorage.getItem('figma-viewer:keyboard-shortcuts-layout')), next);
  await picker.click(); await listbox.waitFor({ state: 'visible' });
  const originalOption = listbox.locator(`[data-keyboard-shortcuts-layout-option="${original}"]`);
  await originalOption.click(); await listbox.waitFor({ state: 'hidden' });
  await waitForFocus('#keyboard-shortcuts-layout-picker');
  assert.equal(await page.evaluate(() => localStorage.getItem('figma-viewer:keyboard-shortcuts-layout')), original);
  checks.push('Help layout action focuses the native picker; keyboard selection persists and restores the original layout');

  await picker.click(); await listbox.waitFor({ state: 'visible' });
  await page.keyboard.press('Escape'); await listbox.waitFor({ state: 'hidden' });
  assert.equal(await drawer.isVisible(), true); await waitForFocus('#keyboard-shortcuts-layout-picker');
  await page.keyboard.press('Escape'); await drawer.waitFor({ state: 'hidden' });
  assert.equal(await focused(trigger), true);
  checks.push('native layout-list Escape closes its own popup before a second Escape closes the drawer');

  await page.locator('#inspector-zoom-trigger').click();
  await page.locator('#inspector-zoom-menu').waitFor({ state: 'visible' });
  await open(); assert.equal(await page.locator('#inspector-zoom-menu').isHidden(), true);
  await page.locator('#inspector-present-trigger').click();
  await page.locator('#inspector-prototype-menu').waitFor({ state: 'visible' });
  assert.equal(await menu.isHidden(), true);
  await open(); assert.equal(await page.locator('#inspector-prototype-menu').isHidden(), true);
  await page.keyboard.press('Escape'); await menu.waitFor({ state: 'hidden' });
  checks.push('Help, View and Prototype keep one visible menu through the existing engine dismissal boundary');
}
