import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const appSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');

test('production audit entry cannot access the browser or run synthetic mutations', async () => {
  const start = appSource.indexOf('async function runEmbeddedPerformanceAudit(');
  const end = appSource.indexOf('\n    if (typeof __FIGMIG_PRODUCTION__', start);
  assert.ok(start >= 0 && end > start);
  const audit = new Function('__FIGMIG_PRODUCTION__', `${appSource.slice(start, end)}; return runEmbeddedPerformanceAudit;`)(true);
  // No browser or profile dependencies are supplied: the production entry
  // must return before even reading them, regardless of requested options.
  assert.equal(await audit({ interactions: ['drag-move'], iterations: 100 }), null);
});

test('performance samples cannot persist or broadcast synthetic edits', () => {
  assert.match(
    appSource,
    /function persistLocalScene\(\) \{\s*if \(performanceProfileMutationDepth > 0\) \{\s*return;/,
  );
  assert.match(
    appSource,
    /function runIsolatedPerformanceProfileMutation\(callback\)[\s\S]*?withRealtimeNodeMirrorSuppressed\(\(\) => \(\s*withLocalHistorySuppressed\(callback\)/,
  );
  assert.match(
    appSource,
    /runIsolatedPerformanceProfileMutation\(\(\) => \(\s*runProfileInteractionMutation\(label, selected\)/,
  );
  assert.match(
    appSource,
    /runIsolatedPerformanceProfileMutation\(\(\) => \{\s*restoreProfileInteractionState\(profileState\);/,
  );
});

test('selection-only samples never restore one node snapshot into another id', () => {
  const mutationStart = appSource.indexOf('function runProfileInteractionMutation(kind, selected)');
  const mutationEnd = appSource.indexOf('\n    function restoreProfileInteractionState', mutationStart);
  const mutationOwner = appSource.slice(mutationStart, mutationEnd);
  assert.ok(mutationStart >= 0 && mutationEnd > mutationStart);
  assert.match(
    mutationOwner,
    /const mutatesSelectedNode = \[\s*'fill-color-scrub',[\s\S]*?'drag-move',[\s\S]*?'realtime-node-update',\s*\]\.includes\(kind\);/,
  );
  assert.doesNotMatch(
    mutationOwner.match(/const mutatesSelectedNode = \[[\s\S]*?\]\.includes\(kind\);/)?.[0] || '',
    /selection-change|selection-hover|camera-pan|zoom-pan|trackpad-zoom-burst/,
  );
});

test('collaboration audit exercises the receiver publication path without network writes', () => {
  const mutationStart = appSource.indexOf('function runProfileInteractionMutation(kind, selected)');
  const mutationEnd = appSource.indexOf('\n    function restoreProfileInteractionState', mutationStart);
  const mutationOwner = appSource.slice(mutationStart, mutationEnd);
  assert.ok(mutationStart >= 0 && mutationEnd > mutationStart);
  assert.match(
    mutationOwner,
    /kind === 'realtime-node-update'[\s\S]*applyRealtimeNodeEntry\(selected\.id, nextNode\)[\s\S]*publishRealtimeNodeIngress\(\s*previousNodesById,\s*touchedNodeIds,\s*collectionsNeedRebuild/,
  );
  assert.match(
    appSource,
    /case 'realtime-node-update':\s*return 'collaboration-ingress';/,
  );
});

test('realtime canonical publication defers the heavy raster handoff behind its exact preview', () => {
  const scheduleStart = appSource.indexOf('function scheduleRealtimeIngressCanonicalRefresh(pageId, contentRevision, options = {})');
  const scheduleEnd = appSource.indexOf('\n    function realtimeIngressSoftDeriveIds', scheduleStart);
  const scheduleOwner = appSource.slice(scheduleStart, scheduleEnd);
  assert.ok(scheduleStart >= 0 && scheduleEnd > scheduleStart);
  assert.match(
    scheduleOwner,
    /realtimeIngressPreviewState[\s\S]*contentRevision[\s\S]*deferSceneDocumentRasterRefresh/,
  );
  assert.match(
    appSource,
    /if \(options\.deferSceneDocumentRasterRefresh !== true\) \{\s*drawSceneDocumentLayer\(\{\s*allowRasterRefresh: !deferSceneRefresh,/,
  );
  assert.match(
    appSource,
    /reason: 'realtime-canonical-deferred-raster'/,
  );
  assert.match(
    scheduleOwner,
    /if \(options\.refreshSidebar === true\) \{[\s\S]*renderSidebarPanel\(\)/,
  );
  assert.match(
    appSource,
    /refreshSidebar: !collectionsNeedRebuild && realtimeIngressChangesNeedSidebarRefresh\(changes\)/,
  );
  assert.match(
    appSource,
    /function realtimeIngressPreviewCanReleaseAfterDocumentDraw\(\)[\s\S]*sceneDocumentRasterDrawnMatchesSnapshot\(\)[\s\S]*lastDrawnAt >= preview\.startedAt/,
  );
});

test('sample restore cancels delayed gesture and paint work before resync', () => {
  const restoreStart = appSource.indexOf('function restoreProfileInteractionState(profileState)');
  const restoreEnd = appSource.indexOf('\n    function renderImageToolbarEditOverlay', restoreStart);
  const restoreOwner = appSource.slice(restoreStart, restoreEnd);
  assert.ok(restoreStart >= 0 && restoreEnd > restoreStart);
  assert.match(restoreOwner, /clearPaintMutationRefresh\(\);\s*cancelCanvasRenderSchedulingForPageSwitch\(\);/);
  assert.match(restoreOwner, /cancelPendingViewportWheelZoom\(\);/);
});

test('the audit can measure continuous interactions without artificial restore work', () => {
  const suiteStart = appSource.indexOf('async function profileInteractionSuite(options = {})');
  const suiteEnd = appSource.indexOf('\n    function percentileProfileValue', suiteStart);
  const suiteOwner = appSource.slice(suiteStart, suiteEnd);
  assert.ok(suiteStart >= 0 && suiteEnd > suiteStart);
  assert.match(suiteOwner, /const restore = options\.restore !== false;/);
  assert.match(suiteOwner, /profileInteractionRun\(interaction, \{ restore \}\)/);
  assert.match(appSource, /figmigPerfRestore/);
});

test('text audits measure the explicitly selected text before using a page fallback', () => {
  const textProfileStart = appSource.indexOf('function profileNodeIsTextCandidate(node)');
  const textProfileEnd = appSource.indexOf('\n    function nodeProfilePaintIndex', textProfileStart);
  const textProfileOwner = appSource.slice(textProfileStart, textProfileEnd);
  assert.ok(textProfileStart >= 0 && textProfileEnd > textProfileStart);
  assert.match(
    textProfileOwner,
    /function textProfileNode\(\) \{\s*const selected = selectedNode\(\);\s*if \(profileNodeIsTextCandidate\(selected\)\) \{\s*return selected;/,
  );
  assert.match(
    textProfileOwner,
    /return firstProfileCandidate\(profileNodeIsTextCandidate\);/,
  );
});

test('camera audits can observe debounced settle work without contaminating input latency', () => {
  assert.match(appSource, /figmigPerfStartDelay/);
  assert.match(appSource, /figmigPerfSettleWait/);
  assert.match(
    appSource,
    /waitForDocumentRevealReady[\s\S]*?if \(options\.startDelayMs > 0\) \{[\s\S]*?window\.setTimeout\(resolve, options\.startDelayMs\)[\s\S]*?const suite = await profileInteractionSuite\(options\);[\s\S]*?if \(options\.settleWaitMs > 0\) \{[\s\S]*?window\.setTimeout\(resolve, options\.settleWaitMs\)/,
  );
});

test('performance output attributes post-reveal long tasks to bounded render cycles', () => {
  assert.match(appSource, /const sceneRenderAuditHistory = \[\];/);
  assert.match(appSource, /sceneRenderAuditHistory\.length > 64/);
  assert.match(
    appSource,
    /renderCycles: sceneRenderAuditHistory\.filter\(\(entry\) => \([\s\S]*?Number\(entry\?\.returnedAt\) >= startedAt/,
  );
});
