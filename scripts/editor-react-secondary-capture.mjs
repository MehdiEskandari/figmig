export async function captureEditorSecondary({ page, shot, checks }) {
  await page.keyboard.press('Escape');
  await page.locator('#sidebar-title-menu-trigger').click();
  await page.locator('#sidebar-project-menu').waitFor(); await shot('project-menu');
  await page.locator('[data-sidebar-project-menu-submenu="add-to-sidebar"]').hover();
  await page.locator('#sidebar-project-submenu-add-to-sidebar').waitFor(); await shot('project-starred');
  await page.locator('[data-sidebar-project-menu-submenu="file-color-profile"]').hover();
  await page.locator('#sidebar-project-submenu-file-color-profile').waitFor(); await shot('project-color');
  await page.keyboard.press('Escape');
  await page.locator('#help-widget-button').click();
  await page.locator('[data-help-widget-action="keyboard-shortcuts"]').click();
  await page.locator('#keyboard-shortcuts-panel').waitFor(); await shot('shortcuts-essential');
  const tabs = await page.locator('[data-keyboard-shortcuts-tab]').evaluateAll(nodes => nodes.map(node => node.dataset.keyboardShortcutsTab));
  for (const [index, tab] of tabs.entries()) {
    if (index) await page.keyboard.press('ArrowRight');
    await shot(`shortcuts-${tab}`);
  }
  await page.locator('[data-keyboard-shortcuts-tab="layout"]').focus();
  await page.locator('#keyboard-shortcuts-layout-picker').click();
  await page.locator('#keyboard-shortcuts-layout-listbox').waitFor(); await shot('shortcuts-layout-options');
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  // The existing URL-import trigger is hidden in the current rail layout.
  // Invoke its real handler only to capture the unchanged dialog baseline.
  await page.locator('#url-import-trigger').evaluate(element => element.click());
  await page.locator('[data-url-import-shell]').waitFor(); await shot('url-import');
  await page.keyboard.press('Escape');
  checks.push(`secondary baseline: project menu, its two submenus, ${tabs.length} shortcut tabs/layout options and URL dialog (hidden legacy trigger)`);
}
