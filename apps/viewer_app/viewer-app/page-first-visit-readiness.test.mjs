import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createPageFirstVisitReadiness,
  pageFirstVisitMinimumVisibleDelay,
  pageFirstVisitVisualReady,
} from './page-first-visit-readiness.js';

test('first-visit cover keeps a short visible floor without delaying completed floors', () => {
  assert.equal(pageFirstVisitMinimumVisibleDelay({
    startedAt: 1000,
    now: 1000,
    minimumVisibleMs: 180,
  }), 180);
  assert.equal(pageFirstVisitMinimumVisibleDelay({
    startedAt: 1000,
    now: 1124.2,
    minimumVisibleMs: 180,
  }), 56);
  assert.equal(pageFirstVisitMinimumVisibleDelay({
    startedAt: 1000,
    now: 1180,
    minimumVisibleMs: 180,
  }), 0);
  assert.equal(pageFirstVisitMinimumVisibleDelay({
    startedAt: 0,
    now: 1180,
    minimumVisibleMs: 180,
  }), 0);
});

test('only the active Videos page can publish a presented GPU frame as visually ready', () => {
  assert.equal(pageFirstVisitVisualReady({
    pageId: '32:1261',
    activePageId: '32:1261',
    gpuFramePresented: true,
  }), true);
  assert.equal(pageFirstVisitVisualReady({
    pageId: '32:1261',
    activePageId: '32:1260',
    gpuFramePresented: true,
  }), false);
  assert.equal(pageFirstVisitVisualReady({
    pageId: '32:1261',
    activePageId: '32:1261',
  }), false);
});

test('a painted first frame waits for its requested page resources before reveal', () => {
  assert.equal(pageFirstVisitVisualReady({
    pageId: '62:3206',
    activePageId: '62:3206',
    rasterCanvasPainted: true,
    resourcesReady: false,
  }), false);
  assert.equal(pageFirstVisitVisualReady({
    pageId: '62:3206',
    activePageId: '62:3206',
    rasterCanvasPainted: true,
    resourcesReady: true,
  }), true);
});

test('a page shows the skeleton once and revisits are immediate after visual readiness', () => {
  const readiness = createPageFirstVisitReadiness();

  const firstVisit = readiness.begin('page-a');
  assert.equal(firstVisit.showSkeleton, true);
  assert.equal(readiness.isReady('page-a'), false);

  assert.deepEqual(
    readiness.markReady('page-a'),
    { changed: true, releasedPending: true },
  );
  assert.equal(readiness.isReady('page-a'), true);

  const revisit = readiness.begin('page-a');
  assert.equal(revisit.showSkeleton, false);
  assert.equal(readiness.snapshot().pending, null);
});

test('rapid A to B to A switches reject stale completion and reuse only proven readiness', () => {
  const readiness = createPageFirstVisitReadiness();
  const firstPageA = readiness.begin('page-a');
  const pageB = readiness.begin('page-b');

  assert.equal(readiness.finish(firstPageA.token, firstPageA.pageId, { ready: true }), false);
  assert.deepEqual(readiness.snapshot().pending, {
    token: pageB.token,
    pageId: 'page-b',
  });
  assert.equal(readiness.isReady('page-a'), false);

  const secondPageA = readiness.begin('page-a');
  assert.equal(secondPageA.showSkeleton, true);
  assert.equal(readiness.finish(pageB.token, pageB.pageId, { ready: true }), false);
  assert.deepEqual(readiness.snapshot().pending, {
    token: secondPageA.token,
    pageId: 'page-a',
  });
  assert.equal(readiness.isReady('page-b'), false);

  assert.equal(readiness.finish(secondPageA.token, secondPageA.pageId, { ready: true }), true);
  assert.equal(readiness.isReady('page-a'), true);
});

test('rapid return to an already-ready page is immediate and cancels the pending first visit', () => {
  const readiness = createPageFirstVisitReadiness(['page-a']);
  const pageB = readiness.begin('page-b');
  assert.equal(pageB.showSkeleton, true);

  const pageARevisit = readiness.begin('page-a');
  assert.equal(pageARevisit.showSkeleton, false);
  assert.equal(readiness.snapshot().pending, null);
  assert.equal(readiness.finish(pageB.token, pageB.pageId, { ready: true }), false);
  assert.equal(readiness.isReady('page-a'), true);
  assert.equal(readiness.isReady('page-b'), false);
});

test('a stale canvas publication cannot cache an inactive Videos page as visited', () => {
  const landingPageId = '32:1260';
  const frameInteractionsPageId = '32:1261';
  const readiness = createPageFirstVisitReadiness();

  readiness.begin(frameInteractionsPageId);
  readiness.begin(landingPageId);

  assert.deepEqual(
    readiness.markReady(frameInteractionsPageId, { activePageId: landingPageId }),
    { changed: false, releasedPending: false },
  );
  assert.equal(readiness.isReady(frameInteractionsPageId), false);

  const realFirstVisit = readiness.begin(frameInteractionsPageId);
  assert.equal(realFirstVisit.showSkeleton, true);
  assert.deepEqual(readiness.snapshot().pending, {
    token: realFirstVisit.token,
    pageId: frameInteractionsPageId,
  });
});

test('timeout and render errors clear the current wait without caching a false success', () => {
  const readiness = createPageFirstVisitReadiness();
  const timedOut = readiness.begin('page-timeout');

  assert.equal(readiness.finish(timedOut.token, timedOut.pageId, { ready: false }), true);
  assert.equal(readiness.isReady('page-timeout'), false);
  assert.equal(readiness.begin('page-timeout').showSkeleton, true);
});

test('ordinary cache invalidation is opt-in while deleted pages are pruned', () => {
  const readiness = createPageFirstVisitReadiness(['page-a', 'page-b']);

  assert.equal(readiness.isReady('page-a'), true);
  assert.equal(readiness.invalidate('page-a'), true);
  assert.equal(readiness.isReady('page-a'), false);

  const pending = readiness.begin('page-c');
  assert.equal(pending.showSkeleton, true);
  assert.deepEqual(
    readiness.prune(['page-b']),
    { changed: true, releasedPending: true },
  );
  assert.equal(readiness.snapshot().pending, null);
  assert.deepEqual(readiness.snapshot().readyPageIds, ['page-b']);
});

test('reload creates a fresh document-session readiness owner', () => {
  const beforeReload = createPageFirstVisitReadiness();
  beforeReload.markReady('page-a');
  assert.equal(beforeReload.begin('page-a').showSkeleton, false);

  const afterReload = createPageFirstVisitReadiness();
  assert.equal(afterReload.begin('page-a').showSkeleton, true);
});
