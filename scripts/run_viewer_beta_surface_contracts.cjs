const { spawnSync } = require('node:child_process');
const path = require('node:path');

const repoRoot = path.resolve(__dirname, '..');
const tests = [
  'apps/viewer_app/viewer-app/assets-components-selection-sync.test.mjs',
  'apps/viewer_app/viewer-app/auto-layout-parent-selection-context.fixture.test.mjs',
  'apps/viewer_app/viewer-app/canvas-accessibility-utils.test.mjs',
  'apps/viewer_app/viewer-app/canvas-application-accessibility.test.mjs',
  'apps/viewer_app/viewer-app/canvas-context-menu-utils.test.mjs',
  'apps/viewer_app/viewer-app/canvas-preferences-utils.test.mjs',
  'apps/viewer_app/viewer-app/canvas-resize-boundary-jump.fixture.test.mjs',
  'apps/viewer_app/viewer-app/canvas-snapping-utils.test.mjs',
  'apps/viewer_app/viewer-app/clipboard-payload.test.mjs',
  'apps/viewer_app/viewer-app/delete-selection-lifecycle.fixture.test.mjs',
  'apps/viewer_app/viewer-app/frame-ready-dev-controls.test.mjs',
  'apps/viewer_app/viewer-app/group-selection-history.fixture.test.mjs',
  'apps/viewer_app/viewer-app/group-selection-utils.test.mjs',
  'apps/viewer_app/viewer-app/hover-selection-utils.test.mjs',
  'apps/viewer_app/viewer-app/inspector-multi-selection-realtime.fixture.test.mjs',
  'apps/viewer_app/viewer-app/ios-drill-in-selection-lifecycle.fixture.test.mjs',
  'apps/viewer_app/viewer-app/ios-keyboard-selection-traversal.fixture.test.mjs',
  'apps/viewer_app/viewer-app/ios-overlapping-selection-modifier.fixture.test.mjs',
  'apps/viewer_app/viewer-app/ios16-canvas-drag-modifier-lifecycle.fixture.test.mjs',
  'apps/viewer_app/viewer-app/ios16-canvas-render-scheduling-continuity.fixture.test.mjs',
  'apps/viewer_app/viewer-app/ios16-canvas-resize-sizing.fixture.test.mjs',
  'apps/viewer_app/viewer-app/ios16-marquee-selection-hierarchy.fixture.test.mjs',
  'apps/viewer_app/viewer-app/ios16-multi-selection-affine.fixture.test.mjs',
  'apps/viewer_app/viewer-app/ios16-quick-toolbar-selection-lifecycle.fixture.test.mjs',
  'apps/viewer_app/viewer-app/ios16-ruler-guide-lifecycle.fixture.test.mjs',
  'apps/viewer_app/viewer-app/ios16-selection-chrome-lifecycle.fixture.test.mjs',
  'apps/viewer_app/viewer-app/ios16-selection-handle-cursor-session.fixture.test.mjs',
  'apps/viewer_app/viewer-app/layer-selection-contract.test.mjs',
  'apps/viewer_app/viewer-app/mixed-inspector-selection-utils.test.mjs',
  'apps/viewer_app/viewer-app/mixed-selection-frame-header.test.mjs',
  'apps/viewer_app/viewer-app/multi-selection-align-distribute-lifecycle.fixture.test.mjs',
  'apps/viewer_app/viewer-app/page-camera-state.test.mjs',
  'apps/viewer_app/viewer-app/page-collapse-parity.test.mjs',
  'apps/viewer_app/viewer-app/page-divider-parity.test.mjs',
  'apps/viewer_app/viewer-app/page-first-visit-loading-contract.test.mjs',
  'apps/viewer_app/viewer-app/page-first-visit-readiness.test.mjs',
  'apps/viewer_app/viewer-app/page-inspector-parity.test.mjs',
  'apps/viewer_app/viewer-app/page-panel-utils.test.mjs',
  'apps/viewer_app/viewer-app/page-rename-order-visibility-contract.test.mjs',
  'apps/viewer_app/viewer-app/page-reorder-lifecycle-contract.test.mjs',
  'apps/viewer_app/viewer-app/page-reorder.test.mjs',
  'apps/viewer_app/viewer-app/page-resource-readiness.test.mjs',
  'apps/viewer_app/viewer-app/page-selection-history-parity.test.mjs',
  'apps/viewer_app/viewer-app/prototype-canvas-chrome.test.mjs',
  'apps/viewer_app/viewer-app/prototype-flow-preview-load.test.mjs',
  'apps/viewer_app/viewer-app/prototype-page-settings-recovery-contract.test.mjs',
  'apps/viewer_app/viewer-app/prototype-playback-reload-contract.test.mjs',
  'apps/viewer_app/viewer-app/prototype-start-selection-page-scope.fixture.test.mjs',
  'apps/viewer_app/viewer-app/selection-peer-chrome-utils.test.mjs',
  'apps/viewer_app/viewer-app/style-update-from-selection-lifecycle-contract.test.mjs',
  'apps/viewer_app/viewer-app/ungroup-selection-history.fixture.test.mjs',
  'apps/viewer_app/viewer-app/videos-viewport-continuity-contract.test.mjs',
  'apps/viewer_app/viewer-app/viewer-loader-bootstrap-readiness.test.mjs',
  'apps/viewer_app/viewer-app/viewer-loader-loading-audit.test.mjs',
  'apps/viewer_app/viewer-app/viewer-location-selection-utils.test.mjs',
];

const result = spawnSync(process.execPath, ['scripts/run-design-tests.mjs', ...tests], {
  cwd: repoRoot,
  stdio: 'inherit',
});

if (result.error) {
  throw result.error;
}
process.exit(result.status ?? 1);
