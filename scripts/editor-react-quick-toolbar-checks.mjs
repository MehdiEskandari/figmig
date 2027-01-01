import assert from 'node:assert/strict';
import { assertQuickToolbarFixture, captureQuickToolbar } from './editor-react-quick-toolbar-capture.mjs';

export async function checkQuickToolbar({ page, checks, shot, expectReact = true }) {
  await assertQuickToolbarFixture(page);
  if (expectReact) assert.equal(await page.locator('#quick-toolbar').getAttribute('data-editor-quick-toolbar'), 'react');
  await captureQuickToolbar({ page, checks, shot, expectReact });
}

// These are deliberately outside the helper's proof, not implied by unit tests
// or by rendering an enabled button. Native baseline outcomes remain separate.
export const QUICK_TOOLBAR_PENDING_BROWSER_CASES = Object.freeze([
  'Drawing/text/path creation beyond the actual native Rectangle geometry/history/persistence case; all 17 toolbar group choices are covered as selections',
  'Draw color flyout interaction and actual brush/pencil stroke creation beyond toolbar preset/size propagation',
  'Real vector anchor/width-profile geometry mutations beyond native mode/subtool entry',
  'Image Crop source replacement during a live pointer session; ratio/Fit/trusted pointercancel/reload passed both full source/release gates',
  'Prompt operations beyond the local grayscale case; grayscale/Remove Background passed both full source/release gates',
  'Actual video decoding/playback/import; the fixture only supplies a genuine VIDEO paint and its private poster',
  'Actor/document/source retirement beyond the accepted chooser PNG upload/placement/reload and held upload across Page A→B→A; those captured cases passed both full source/release gates',
  'Late asynchronous image/Flatten/rasterize/copy completion cannot mutate or focus a replaced document or source',
  'Real OS clipboard, remote upload permissions/storage and provider behavior; the fixture uses private clipboard and exact in-memory canonical PNG services only',
  'Small viewport, browser zoom and nested crop-menu overflow/anchoring',
]);
