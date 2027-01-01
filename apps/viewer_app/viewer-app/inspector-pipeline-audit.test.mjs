import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.resolve(dirname, '..', 'viewer-app.js'), 'utf8');

test('viewer publishes one inspector pipeline snapshot with core and live-mutation counters', () => {
  assert.match(viewerSource, /inspectorPipeline:\s*inspectorPipelineAuditSnapshot\(\)/);
  assert.match(viewerSource, /dataset\.inspectorPipelineAudit = JSON\.stringify\(inspectorPipelineAuditSnapshot\(\)\)/);
  assert.match(viewerSource, /inspectorCorePipelineAuditSnapshot = \(\) => inspectorModules\.core\.getPipelineAuditSnapshot\(\)/);
  assert.match(viewerSource, /function inspectorPipelineAuditSnapshot[\s\S]*inspectorCorePipelineAuditSnapshot\?\.\(\)[\s\S]*renderRequests: coreAudit\.renderRequests \+ suppressedRenderRequests[\s\S]*suppressedRenders: coreAudit\.suppressedRenders \+ suppressedRenderRequests[\s\S]*documentContentRevision/);
  assert.match(viewerSource, /suppressedRenderRequests: 0/);
  assert.match(viewerSource, /shouldSuppressInspectorBodyRenderDuringLiveMutation\(\)[\s\S]*suppressedRenderRequests \+= 1;/);
  for (const counter of [
    'liveRefreshSchedules',
    'liveRefreshCoalesced',
    'liveRefreshFrames',
    'derivedInvalidationSkips',
    'previewBegins',
    'previewEnds',
    'reconcileSchedules',
    'reconcileCommits',
    'reconcileLastMs',
    'scrollRestores',
    'focusRestores',
  ]) {
    assert.match(viewerSource, new RegExp(`\\b${counter}: 0\\b`));
  }
});

test('live mutation counters stay attached to their scheduling and lifecycle owners', () => {
  assert.match(viewerSource, /function scheduleLiveMutationRefreshFrame[\s\S]*liveRefreshSchedules \+= 1;[\s\S]*paintMutationRefreshFrameOwner === 'live-mutation'[\s\S]*liveRefreshCoalesced \+= 1;[\s\S]*requestAnimationFrame\(\(\) => \{[\s\S]*liveRefreshFrames \+= 1;/);
  assert.match(viewerSource, /derivedCachesAlreadyInvalidated !== true[\s\S]*clearDerivedNodeCaches[\s\S]*else \{\s*inspectorPipelineAudit\.derivedInvalidationSkips \+= 1;/);
  assert.match(viewerSource, /if \(!preservePreview\) \{\s*inspectorPipelineAudit\.previewBegins \+= 1;/);
  assert.match(viewerSource, /function endInspectorMutationPreview[\s\S]*if \(state\.inspectorMutationPreview\) \{\s*inspectorPipelineAudit\.previewEnds \+= 1;/);
  assert.match(viewerSource, /function scheduleInspectorMutationPreviewReconcile[\s\S]*reconcileSchedules \+= 1;[\s\S]*const reconcileStartedAt = performance\.now\(\)[\s\S]*reconcileCommits \+= 1;[\s\S]*reconcileLastMs = Math\.max/);
  assert.match(viewerSource, /function restoreInspectorReconcileContinuity[\s\S]*scrollRestores \+= 1;[\s\S]*focusRestores \+= 1;/);
  assert.match(viewerSource, /preserveCurrentCanvasOnPendingRaster: preserveRaster && options\.preserveCurrentCanvasOnPendingRaster !== false/);
  assert.match(viewerSource, /preserveCurrentCanvasOnPendingRaster: action !== 'flip-node'/);
});

test('performance audit exposes native line-family geometry, endpoints, and generated ink', () => {
  assert.match(viewerSource, /nativeToolKind: auditSelectedNode\.nativeToolKind \|\| ''/);
  assert.match(viewerSource, /geometry:\s*\{[\s\S]*?rotation: Number\(auditSelectedNode\.rotation\) \|\| 0/);
  assert.match(viewerSource, /localLineEndX: Number\(auditSelectedNode\.localLineEndX\) \|\| 0/);
  assert.match(viewerSource, /strokeStartCap: auditSelectedNode\.strokeStartCap \|\| auditSelectedNode\.strokeCap \|\| 'NONE'/);
  assert.match(viewerSource, /strokeEndCap: auditSelectedNode\.strokeEndCap \|\| auditSelectedNode\.strokeCap \|\| 'NONE'/);
  assert.match(viewerSource, /strokeVectorPathCount: Array\.isArray\(auditSelectedNode\.strokeVectorPaths\)/);
});
