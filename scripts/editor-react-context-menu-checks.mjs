import assert from 'node:assert/strict';
import { assertContextMenuFixture, captureContextMenu } from './editor-react-context-menu-capture.mjs';

// Baseline runs captureContextMenu directly against frozen native production.
// Acceptance runs exactly those commands plus strict replacement keyboard cases.
export async function checkContextMenu({ page, checks, shot, expectReact = true }) {
  await assertContextMenuFixture(page);
  if (expectReact) assert.equal(await page.locator('[data-editor-context-menu="react"]').count(), 1);
  await captureContextMenu({ page, checks, shot, expectReact });
}

// Not performed by this private manifest runner. Tests of scope fences are not
// substitutes for real actor/document/branch or asynchronous browser evidence.
export const CONTEXT_MENU_PENDING_BROWSER_CASES = Object.freeze([
  'Open or pending asynchronous menu action retires on actor, document, branch and source deletion/replacement',
  'Selection/source eligibility changes through realtime while a root or nested menu is open',
  'Delayed image/export/server response and cross-document clipboard retirement beyond the verified held text-copy/new-menu cases',
  'Read-only and history-version surfaces preserve all native mutation capability restrictions',
  'Operating-system clipboard permission/read/write behavior beyond the isolated fixture text service',
  'Clipboard PNG/SVG export and paste-to-replace exercise actual permission and native history owners',
  'Browser page zoom and device pixel ratios beyond the verified viewport resize, Home/End reveal and parent-wheel scroll',
]);
