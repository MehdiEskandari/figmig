const { spawnSync } = require('node:child_process');
const path = require('node:path');

const repoRoot = path.resolve(__dirname, '..');
const tests = [
  'apps/board_app/auth-storage-security.test.mjs',
  'apps/files_app/file-context-workflow.test.mjs',
  'apps/files_app/files-search-workflow.test.mjs',
  'apps/files_app/profile-notification-parity.test.mjs',
  'apps/files_app/project-navigation-workflow.test.mjs',
  'apps/share_viewer_app/share-token-security.test.mjs',
  'scripts/image_ref_extraction.test.cjs',
  'scripts/native-safari-browser.test.js',
  'scripts/parse_canvas_aspect_ratio.test.cjs',
  'scripts/parse_canvas_grid_child_fields.test.cjs',
  'scripts/parse_canvas_layout_grids.test.cjs',
  'scripts/parse_canvas_push_directions.test.cjs',
  'scripts/prototype-playback-offline-availability.test.cjs',
  'scripts/viewer_performance_audit.test.js',
];

if (tests.length !== 14) {
  throw new Error(`expected 14 beta surface gap files, received ${tests.length}`);
}

const result = spawnSync(process.execPath, ['--test', ...tests], {
  cwd: repoRoot,
  stdio: 'inherit',
});

if (result.error) {
  throw result.error;
}
process.exit(result.status ?? 1);
