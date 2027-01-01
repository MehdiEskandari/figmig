import { assertAgentsFixture, captureAgents } from './editor-react-agents-capture.mjs';

export async function checkAgents({ page, checks, shot, expectReact = true }) {
  await assertAgentsFixture(page);
  await captureAgents({ page, checks, shot, expectReact });
}

// Explicit evidence gaps: these are not implied by the shared native baseline
// or by focused store/adapter tests. Source and production cutover evidence,
// including the qualified native visual comparison, is documented in
// See the Agents workspace feature and its adjacent contract tests.
export const AGENTS_PENDING_BROWSER_CASES = Object.freeze([
  'Held prompt across actor/document/branch replacement cannot apply native actions or persist into the new scope (actual page retirement is covered)',
  'Late fake speech events after route/scope replacement cannot change the new draft (New chat retirement is covered)',
  'Make source replacement/deletion and page change retire the prior project and focus intent',
  'Instant mode multi-repair-limit behavior beyond the captured one-repair and interleaved-user native browser transactions',
]);
