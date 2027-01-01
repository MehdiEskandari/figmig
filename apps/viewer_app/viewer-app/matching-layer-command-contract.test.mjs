import { renderRouteHeader } from './react-chrome-test-support.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.resolve(here, '..', 'viewer-app.js'), 'utf8');
const mixedTextSource = fs.readFileSync(path.resolve(here, 'mixed-text-inspector.js'), 'utf8');

function functionSource(name) {
  const start = viewerSource.indexOf(`function ${name}`);
  const end = viewerSource.indexOf('\n    function ', start + 24);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${name} boundary must exist`);
  return viewerSource.slice(start, end);
}

test('every inspector Select matching layers control reaches one shared action', () => {
  const routes = [
    ['text'], ['connector'], ['vector'], ['local-vector'], ['local-primitive'], ['mixed-text'],
    ['freeform-frame', { variantOwned: () => true }], ['auto-layout-frame', { frameFeatures: () => ({ nested: true }) }],
    ['primitive', { video: () => true, cropActive: () => false }],
  ];
  for (const [route, ports] of routes) {
    const html = renderRouteHeader(route, ports);
    const buttons = html.match(/<button[^>]+title="Select matching layers"[^>]*>/g) ?? [];
    assert.equal(buttons.length, 1, route);
    assert.match(buttons[0], /aria-label="Select matching layers"[^>]+data-design-action="select-matching-layers"/);
  }
  assert.match(viewerSource, /action === 'select-matching-layers'\) return selectMatchingLayersCommand\(\)/);
  assert.match(mixedTextSource, /title="Select matching layers"[^>]+data-design-action="select-matching-layers"/);
});

test('matching selection uses the shared owner-qualified selection pipeline', () => {
  const command = functionSource('selectMatchingLayersCommand');
  const shortcut = functionSource('shortcutCommandForKeydown');
  const runner = functionSource('runEditorShortcutCommand');

  assert.match(command, /matchingDocumentLayerIds\(selected\.id/);
  assert.match(command, /nodeEffectivelyVisible\(node\)/);
  assert.match(command, /setDocumentCommandSelection\(matchingIds/);
  assert.match(command, /scroll: false/);
  assert.match(command, /center: false/);
  assert.match(command, /fullCanvas: false/);
  assert.match(command, /forceInspector: true/);
  assert.match(shortcut, /primary && event\.altKey && !event\.shiftKey && key === 'a'\) return 'selection\.select-matching'/);
  assert.ok(
    shortcut.indexOf("return 'selection.select-matching'") < shortcut.indexOf("return 'selection.select-all'"),
  );
  assert.match(runner, /case 'selection\.select-matching':\s*return selectMatchingLayersCommand\(\)/);
  assert.match(viewerSource, /event\.target\.closest\('\[data-design-action="select-matching-layers"\]'\)[\s\S]*?selectMatchingLayersCommand\(\)/);
});
