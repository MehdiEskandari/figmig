import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(
  new URL('./modules/infra/user-events-transport.js', import.meta.url),
  'utf8',
);

function transport(locationHref = 'http://127.0.0.1:8123/files/') {
  const window = { location: { href: locationHref } };
  vm.runInNewContext(source, { window, URL, globalThis: window });
  return window.FigmaUserEventsTransport;
}

test('direct-service development routes API 8080 to realtime 8081', () => {
  const url = new URL(transport().resolveWebSocketUrl({
    ticket: 'opaque ticket',
    apiBase: 'http://127.0.0.1:8080',
    locationHref: 'http://127.0.0.1:8123/files/',
  }));
  assert.equal(url.origin, 'ws://127.0.0.1:8081');
  assert.equal(url.pathname, '/ws/user-events');
  assert.equal(url.searchParams.get('ticket'), 'opaque ticket');
  assert.equal(url.searchParams.has('token'), false);
});

test('production same-origin proxy retains secure page origin', () => {
  const url = new URL(transport('https://beta.figmig.test/files/').resolveWebSocketUrl({
    ticket: 'one-use',
    apiBase: 'https://beta.figmig.test',
    locationHref: 'https://beta.figmig.test/files/',
  }));
  assert.equal(url.origin, 'wss://beta.figmig.test');
  assert.equal(url.pathname, '/ws/user-events');
});

test('explicit realtime base wins without rewriting its port', () => {
  const url = new URL(transport().resolveWebSocketUrl({
    ticket: 'one-use',
    realtimeBase: 'ws://realtime.internal.test:9088/socket',
    apiBase: 'http://api.internal.test:8080',
    locationHref: 'http://app.internal.test/files/',
  }));
  assert.equal(url.origin, 'ws://realtime.internal.test:9088');
  assert.equal(url.pathname, '/ws/user-events');
});

test('explicit secure realtime base cannot be downgraded', () => {
  const url = new URL(transport().resolveWebSocketUrl({
    ticket: 'one-use',
    realtimeBase: 'wss://realtime.beta.figmig.test:9443/socket',
    apiBase: 'http://api.internal.test:8080',
    locationHref: 'https://beta.figmig.test/files/',
  }));
  assert.equal(url.origin, 'wss://realtime.beta.figmig.test:9443');
  assert.equal(url.pathname, '/ws/user-events');
});
