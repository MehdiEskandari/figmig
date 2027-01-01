import assert from 'node:assert/strict';
import { assertInspectorFrameFixture, captureInspectorFrame } from './editor-react-inspector-frame-capture.mjs';

export async function checkInspectorFrame({ page, checks, shot, expectReact = true }) {
  await assertInspectorFrameFixture(page);
  if (expectReact) assert.equal(await page.locator('[data-editor-inspector-frame="react"]').count(), 1);
  await captureInspectorFrame({ page, checks, shot, expectReact });
}

export const INSPECTOR_FRAME_PENDING_BROWSER_CASES = Object.freeze([
  'Every native Inspector section, field transaction and section disclosure remains a separate migration; this helper proves only frame ownership and route composition',
  'Trusted OS/browser pointercancel and window blur during resize; actual Escape rollback is covered, while old pointercancel commit behavior remains source-qualified until such a trusted event is captured',
  'Live document/actor replacement mid-gesture and async Comments service retirement; isolated store tests prove fencing but are not browser or live-provider acceptance',
  'Player Comments composer draft cancellation, actual comment posting and remote threads are owned by the separate Comments acceptance helper',
  'Viewport-bound resize minimum/maximum across mobile layouts beyond the compact desktop scroll and actual handle keyboard bounds cases',
]);
