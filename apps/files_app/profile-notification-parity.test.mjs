import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');
const plan = read('modules/modals/plan.js');
const avatar = read('modules/ui/avatar.js');
const stars = read('modules/docs/stars.js');
const handlers = read('modules/bootstrap/files-bootstrap-bundle.js');
const css = read('files.css');

test('profile settings expose Figma public tabs without internal Activity UI', () => {
  const tabs = read('src/features/settings/panel-policy.ts').split('export type SettingsTab')[0];
  assert.match(tabs, /Account/);
  assert.match(tabs, /Community/);
  assert.match(tabs, /Notifications/);
  assert.match(tabs, /Security/);
  assert.doesNotMatch(tabs, /Activity/);
  assert.match(stars, /const COMMUNITY_ENABLED = true/);
});

test('account and profile-menu copy tracks the live public surface', () => {
  for (const copy of [
    'Change email',
    'Upgrade Figmig plan',
    'Upgrade plan for unlimited design files in teams.',
    'Your uploaded fonts',
    'Allow apps on device…',
    'Enable libraries',
  ]) assert.ok(read('src/components/organisms/AccountSettingsPanel.tsx').includes(copy), `missing account copy: ${copy}`);
  assert.match(read('src/components/organisms/AccountMenu.tsx'), /account-popover-item-label\">Change theme/);
  assert.doesNotMatch(plan, /Request a seat upgrade/);
  assert.doesNotMatch(plan, /function renderAccountSettingsPanel|profileModalMarkup|renderLinkedAccountsSection|renderActivitySettingsPanel/);
});

test('notification views keep Requests available and split pending from done', () => {
  const menu = read('src/components/organisms/NotificationsMenu.tsx');
  const feed = read('src/components/organisms/NotificationFeed.tsx');
  assert.match(menu, /id: 'requests', label: 'Requests'/);
  assert.match(feed, /label: 'Pending', items: pending/);
  assert.match(feed, /label: 'Done', items: done/);
  assert.match(menu, /model.sources.length > 2/);
  assert.match(feed, /You don't have any notifications\./);
  assert.match(css, /grid-template-rows: 49px 42px/);
  assert.match(css, /\.notifications-item-row \{[\s\S]*?min-height: 60px/);
  assert.match(css, /\.notifications-item\.has-actions \.notifications-item-row/);
});

test('nested settings dialogs are wired with validation and reset paths', () => {
  for (const kind of ['community', 'password', 'two-factor', 'token']) {
    assert.match(plan, new RegExp(`openSettingsSubdialog\\(\\"${kind}\\"\\)`));
  }
  assert.match(read('src/features/settings/form-policy.ts'), /file_dev_resources:write/);
  assert.match(read('src/components/organisms/SettingsForm.tsx'), /data-settings-subdialog-submit/);
  assert.match(read('src/components/molecules/TokenScopes.tsx'), /data-settings-token-scope/);
  assert.doesNotMatch(plan + handlers, /settingsSubdialogState|emailChangeState|passwordChangeState|renderSettingsSubdialogShell/);
  assert.match(plan, /notificationPrefsState\.prefs\[pref\] \?\? true/);
  assert.doesNotMatch(handlers, /data-settings-tab|data-settings-toggle|data-settings-choice|data-totp-confirm-form/);
});

test('measured Figma shell geometry remains encoded in CSS', () => {
  assert.match(css, /\.files-floating-menu\[data-floating-kind="profile"\][\s\S]*?width: 224px/);
  assert.match(css, /height: min\(80vh, calc\(100vh - 48px\)\)/);
  assert.match(css, /\.files-settings-subdialog--community[\s\S]*?min-height: 517px/);
  assert.match(css, /\.files-settings-subdialog--password[\s\S]*?min-height: 276px/);
  assert.match(css, /\.files-settings-subdialog--two-factor[\s\S]*?min-height: 168px/);
  assert.match(css, /\.files-settings-subdialog--token[\s\S]*?height: min\(684px/);
});
