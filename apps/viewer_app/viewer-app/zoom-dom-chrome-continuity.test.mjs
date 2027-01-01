import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

function sourceBetween(start, end) {
  const startIndex = viewerSource.indexOf(start);
  const endIndex = viewerSource.indexOf(end, startIndex + start.length);
  assert.notEqual(startIndex, -1, `missing source start: ${start}`);
  assert.notEqual(endIndex, -1, `missing source end: ${end}`);
  return viewerSource.slice(startIndex, endIndex);
}

test('rapid zoom updates DOM selection chrome inverse scale in the camera commit', () => {
  const helperSource = sourceBetween(
    'let interactiveDomChromeScaleFrame = null;',
    'function updateSceneTransform(options = {})',
  );
  const cameraSource = sourceBetween(
    'function updateSceneTransform(options = {})',
    'function commitSceneCameraTransformStats(',
  );
  const helperCall = cameraSource.indexOf('syncInteractiveDomChromeScale();');
  const rootTransform = cameraSource.indexOf('root.style.transform =');

  assert.ok(helperCall >= 0, 'camera commit must sync DOM chrome scale');
  assert.ok(rootTransform > helperCall, 'DOM chrome scale and scene transform must publish together');

  const frameProperties = new Map();
  const labelProperties = [new Map(), new Map()];
  const selectionFrame = {
    style: {
      setProperty(name, value) {
        frameProperties.set(name, value);
      },
    },
    querySelectorAll(selector) {
      assert.equal(selector, '.local-frame-label, .local-frame-size-pill');
      return labelProperties.map((properties) => ({
        style: {
          setProperty(name, value) {
            properties.set(name, value);
          },
        },
      }));
    },
  };
  const document = {
    getElementById(id) {
      assert.equal(id, 'document-selection-frame');
      return selectionFrame;
    },
  };
  const runtime = Function(
    'document',
    'localChromeInverseScale',
    `"use strict"; ${helperSource}; return { syncInteractiveDomChromeScale };`,
  )(document, () => 0.407819);

  assert.equal(runtime.syncInteractiveDomChromeScale(), true);
  assert.equal(frameProperties.get('--local-chrome-inverse-scale'), '0.407819');
  assert.deepEqual(
    labelProperties.map((properties) => properties.get('--local-label-inverse-scale')),
    ['0.407819', '0.407819'],
  );

  const frameWriteCount = frameProperties.size;
  assert.equal(runtime.syncInteractiveDomChromeScale(), false);
  assert.equal(frameProperties.size, frameWriteCount, 'pan-only commits must not rewrite unchanged scale');
});

test('rapid full-raster zoom stays compositor-only until navigation settles', () => {
  const cameraSource = sourceBetween(
    'function updateSceneTransform(options = {})',
    'function commitSceneCameraTransformStats(',
  );
  const transformOnlyStart = cameraSource.indexOf('if (transformOnlyZoom) {');
  const transformOnlyEnd = cameraSource.indexOf("commitSceneCameraTransformStats(transformStats, 'transform-only-zoom'", transformOnlyStart);
  assert.ok(transformOnlyStart >= 0 && transformOnlyEnd > transformOnlyStart);
  const transformOnlySource = cameraSource.slice(transformOnlyStart, transformOnlyEnd);
  const rasterBranchStart = transformOnlySource.indexOf('sceneDocumentRasterState.image &&');
  const rasterBranchEnd = transformOnlySource.indexOf('} else if (!compositeSceneDocumentLayerFromDrawnViewport', rasterBranchStart);
  assert.ok(rasterBranchStart >= 0 && rasterBranchEnd > rasterBranchStart);
  const rasterBranch = transformOnlySource.slice(rasterBranchStart, rasterBranchEnd);

  assert.match(rasterBranch, /compositeSceneDocumentLayerFromDrawnViewport\(\{ allowPartialCoverage: true \}\)/);
  assert.match(rasterBranch, /scheduleSceneDocumentCompositeTransform\(\{ allowPartialCoverage: true \}\)/);
  assert.doesNotMatch(rasterBranch, /drawSceneDocumentLayer\(/);
  assert.doesNotMatch(rasterBranch, /maxCompositeScaleDrift/);
});

test('interactive camera audit publishes a tiny commit and defers the full diagnostic snapshot', () => {
  const cameraCommit = sourceBetween(
    'function commitSceneCameraTransformStats(',
    'function cancelScheduledSceneCameraPerformanceAuditSnapshot()',
  );
  const auditScheduler = sourceBetween(
    'function scheduleSceneCameraPerformanceAuditSnapshot(',
    'function publishScenePerformanceAuditSnapshot()',
  );

  assert.match(cameraCommit, /publishSceneCameraPerformanceAuditCommit\(\);/);
  assert.match(
    cameraCommit,
    /transformStats\.deferSceneRefresh === true \|\| transformStats\.interactiveZoom === true[\s\S]*scheduleSceneCameraPerformanceAuditSnapshot\(\);[\s\S]*return;/,
  );
  assert.match(auditScheduler, /window\.setTimeout\(/);
  assert.match(auditScheduler, /window\.requestIdleCallback\(publish/);
  assert.match(auditScheduler, /timeout: 750/);
});
