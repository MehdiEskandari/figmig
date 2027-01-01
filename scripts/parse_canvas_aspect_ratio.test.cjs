const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const parser = path.join(root, 'parse_canvas.cjs');
const iosCanvas = path.join(
  root,
  'apps',
  'converter_app',
  'jobs',
  'c31caf952c934ce0b30ef79a06014d9e',
  'input',
  'canvas.fig',
);

test('iOS authored aspect-ratio locks survive raw fig decoding', { skip: !fs.existsSync(iosCanvas) && 'Optional local design not imported' }, () => {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'figmig-aspect-ratio-'));
  const summaryPath = path.join(workDir, 'summary.json');

  try {
    execFileSync(process.execPath, [parser, iosCanvas, summaryPath], {
      cwd: root,
      stdio: 'pipe',
    });
    const summary = JSON.parse(fs.readFileSync(summaryPath, 'utf8'));
    const nodes = new Map(summary.nodes.map((node) => [node.id, node]));

    const weatherVariant = nodes.get('1324:17939');
    assert.ok(weatherVariant, 'expected the iOS Lockscreen Weather variant');
    assert.equal(weatherVariant.name, 'Type=Weather');
    assert.equal(weatherVariant.width, 56);
    assert.equal(weatherVariant.height, 56);
    assert.equal(weatherVariant.proportionsConstrained, true);
    assert.equal(weatherVariant.constrainProportions, true);

    const currentTemperature = nodes.get('1324:17974');
    assert.ok(currentTemperature, 'expected the nested current-temperature text');
    assert.equal(currentTemperature.proportionsConstrained, undefined);
    assert.equal(currentTemperature.constrainProportions, undefined);
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});
