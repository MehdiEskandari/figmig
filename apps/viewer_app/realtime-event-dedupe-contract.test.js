'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = __dirname;
const loader = fs.readFileSync(path.join(root, 'viewer-loader.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

function sliceBetween(startNeedle, endNeedle) {
  const start = loader.indexOf(startNeedle);
  const end = loader.indexOf(endNeedle, start + startNeedle.length);
  assert.notEqual(start, -1, `missing ${startNeedle}`);
  assert.notEqual(end, -1, `missing ${endNeedle}`);
  return loader.slice(start, end);
}

test('dedupe runtime loads before the realtime viewer bootstrap', () => {
  const dedupeScript = html.indexOf('<script src="./realtime-event-dedupe.js"></script>');
  const viewerLoader = html.search(/<script src="\.\/viewer-loader\.js(?:\?[^"]*)?"><\/script>/);
  assert.ok(dedupeScript >= 0);
  assert.ok(viewerLoader > dedupeScript);
  assert.match(loader, /new RealtimeEventDeduper\(\)/);
});

test('comment, member, and document consumers share one duplicate gate', () => {
  const comment = sliceBetween('onCommentEvent: (bytes) => {', 'onMemberEvent: (bytes, frameWorkspaceId) => {');
  const member = sliceBetween('onMemberEvent: (bytes, frameWorkspaceId) => {', 'onMigrate: () => {');
  const doc = sliceBetween('onDocEvent: (bytes) => {', '\n      });\n      currentSync = sync;');

  for (const consumer of [comment, member, doc]) {
    assert.match(consumer, /shouldProcessRealtimeEvent\(payload\)/);
  }
  assert.equal((loader.match(/const realtimeEventDeduper =/g) || []).length, 1);
  assert.match(loader, /duplicateRealtimeEventsDroppedTotal \+= 1/);
});

test('event scope is validated before duplicate state or side effects', () => {
  const comment = sliceBetween('onCommentEvent: (bytes) => {', 'onMemberEvent: (bytes, frameWorkspaceId) => {');
  const member = sliceBetween('onMemberEvent: (bytes, frameWorkspaceId) => {', 'onMigrate: () => {');
  const doc = sliceBetween('onDocEvent: (bytes) => {', '\n      });\n      currentSync = sync;');

  assert.ok(comment.indexOf("payload?.document_id") < comment.indexOf('shouldProcessRealtimeEvent(payload)'));
  assert.ok(member.indexOf('payloadWorkspaceId !== expectedWorkspaceId') < member.indexOf('shouldProcessRealtimeEvent(payload)'));
  assert.ok(doc.indexOf('payloadDocId !== String(doc.id)') < doc.indexOf('shouldProcessRealtimeEvent(payload)'));
  assert.ok(doc.indexOf('shouldProcessRealtimeEvent(payload)') < doc.indexOf("new CustomEvent('figma:doc-event'"));
  assert.ok(member.indexOf('shouldProcessRealtimeEvent(payload)') < member.indexOf('failClosedPermissionRefresh'));
});
