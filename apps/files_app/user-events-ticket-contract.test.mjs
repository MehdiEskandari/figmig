import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
const [plan,adapter,api]=await Promise.all(['./modules/modals/plan.js','./src/legacy/notifications-adapter.ts','./src/features/notifications/api.ts'].map(path=>readFile(new URL(path,import.meta.url),'utf8')));
test('classic user-events owner is retired and the transport seam passes only minted tickets',()=>{
  assert.doesNotMatch(plan,/const userEventsWs\b|function openUserEventsWs\b|const notificationsUnreadPoll\b|notificationsState\s*=/);
  assert.match(plan,/resolveWebSocketUrl\(\{ ticket,/);assert.match(adapter,/ticketUrl: ticket => host\.ticketUrl\(ticket\)/);
  assert.match(api,/\/v1\/realtime\/user-events-ticket.*method: 'POST'/);assert.doesNotMatch(api,/access_token|\?token=/);
});
