export async function captureEditorShell({ page, shot, checks }) {
  await page.keyboard.press('Escape');
  await page.locator('#help-widget-button').click();
  await page.locator('#help-widget-menu').waitFor({ state: 'visible' });
  await shot('shell-help');
  await page.locator('#help-widget-button').click();
  await page.locator('#inspector-profile-trigger').click();
  await page.locator('#inspector-profile-menu').waitFor({ state: 'visible' });
  await shot('shell-profile');
  await page.locator('#inspector-profile-trigger').click();
  await page.locator('#sidebar-menu-trigger:visible, #sidebar-left-rail-main-menu-trigger:visible').first().click();
  await page.locator('#sidebar-main-menu').waitFor({ state: 'visible' });
  await shot('shell-main');
  await page.locator('[data-sidebar-main-menu-action="view"]').hover();
  await page.locator('#sidebar-main-submenu').waitFor({ state: 'visible' });
  await shot('shell-main-view');
  await page.keyboard.press('Escape');
  checks.push('current Help, multiplayer and application menus captured before replacement');
}
