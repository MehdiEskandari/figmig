import assert from 'node:assert/strict';
import { assertAssetsFixture, captureAssets } from './editor-react-assets-capture.mjs';

// Native baseline and the replacement run the same real command workflows.
// Native baseline capture calls captureAssets directly; this acceptance gate
// must fail if the replacement root is absent.
export async function checkAssets({ page, checks, shot, expectReact = true }) {
  await assertAssetsFixture(page);
  if (expectReact) {
    await page.locator('[data-sidebar-mode="assets"]:visible').first().click();
    assert.equal(await page.locator('[data-editor-assets="react"]').count(), 1);
  }
  await captureAssets({ page, checks, shot, expectReact });
}

// Additional browser evidence beyond the local source/release workflow gate.
// Store/native contracts cover several boundaries below; do not represent that
// coverage as live browser, multiplayer, or performance qualification.
export const ASSETS_PENDING_BROWSER_CASES = Object.freeze([
  'An open details/drag/async focus session retires on actor, document, branch and source deletion/replacement',
  'Concurrent realtime/history mutations refresh visible component metadata without rebuilding closed registries',
  'Keyboard Alt insert, invalid or vanished drag sources, and dragend fallback commit at most once',
  'Large catalogs retain the 100-result cap and bounded search/publication cost in browser',
]);
