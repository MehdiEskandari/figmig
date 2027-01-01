import { captureSharing } from './editor-react-sharing-capture.mjs';

export async function checkSharing({ page, checks, shot, expectReact = true }) {
  await captureSharing({ page, checks, shot, expectReact });
}

// These remain explicit acceptance gaps until independently executed. A fake
// transport proves UI dispatch/lifetimes, not backend authorization or realtime.
export const SHARING_PENDING_BROWSER_CASES = Object.freeze([
  'Actor/document/permission ABA and old optimistic rollback versus a newer mutation',
  'Partial multi-token revoke failure and canonical recovery',
  'Held location/comment commit across page or document replacement',
  'Public feature-off, permission-refresh retirement, workspace denial and 403 movement UI',
  'Native comment-prompt and prototype Move tabs have no current user ingress; only isolated component/store coverage',
]);
