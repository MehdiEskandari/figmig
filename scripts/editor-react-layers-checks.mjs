import assert from 'node:assert/strict';
import { assertLayersFixture, captureLayers } from './editor-react-layers-capture.mjs';

// Native baseline and React replacement run the same real commands. Set the
// expected owner only after the corresponding Layers root has been integrated.
// This helper intentionally makes no live-Figma, realtime or GPU parity claim.
export async function checkLayers({ page, checks, shot, expectReact = true }) {
  await assertLayersFixture(page);
  if (expectReact) assert.equal(await page.locator('[data-editor-layers="react"]').count(), 1);
  await captureLayers({ page, checks, shot, expectReact });
}

// These are future acceptance cases, NOT checks executed by the helper above.
// Each needs its own proven fixture/observation before joining checkLayers.
export const LAYERS_PENDING_BROWSER_CASES = Object.freeze([
  'Canvas selection reveals an offscreen collapsed descendant without full-tree repaint',
  'Rename blur reentrancy commits once; pending rename retires across actor/document/branch replacement',
  'Browser outdent and valid dragend-only fallback (store/native resolver already have focused coverage)',
  'Selection and hierarchy receive realtime/history ingress while React owns rows',
  'Large expanded tree retains bounded selection/hover publication cost and responsiveness',
  'Settled image comparison verifies ordinary union chrome versus component peer chrome',
  'Retained Draw, Components, Assets and Dev Ready consumers remain operational',
]);
