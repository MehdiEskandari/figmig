import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.resolve(here, '..', 'viewer-app.js'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.resolve(
  here,
  '..',
  '..',
  'converter_app',
  'jobs',
  'c31caf952c934ce0b30ef79a06014da0',
  'manifest.json',
), 'utf8'));
const nodes = new Map(manifest.nodes.map((node) => [node.id, node]));

function functionSource(name, nextName) {
  const start = viewerSource.indexOf(`    function ${name}(`);
  const end = viewerSource.indexOf(`    function ${nextName}(`, start + 1);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${nextName} must follow ${name}`);
  return viewerSource.slice(start, end);
}

test('iOS Templates instance resolves its in-file main component across pages', () => {
  const instance = nodes.get('36:6687');
  const master = nodes.get(instance?.symbolId);

  assert.equal(instance?.name, '_Component Type');
  assert.equal(instance?.type, 'INSTANCE');
  assert.equal(instance?.pageId, '1002:6666');
  assert.equal(master?.id, '10:2320');
  assert.equal(master?.type, 'SYMBOL');
  assert.equal(master?.pageId, '0:1');
  assert.notEqual(master?.pageId, instance?.pageId);
});

test('Inspector and official shortcut share one cross-page navigation owner', () => {
  const section = functionSource('designInstanceSectionMarkup', 'designInstancePropertiesSectionMarkup');
  const command = functionSource('goToMainComponentSelectionCommand', 'stripMaterializedInstanceRuntimeFields');
  const runner = functionSource('runEditorShortcutCommand', 'shortcutCommandForKeydown');
  const shortcut = functionSource('shortcutCommandForKeydown', 'runLayerNavigationShortcutCommand');
  const clickOwner = viewerSource.slice(
    viewerSource.indexOf("const componentAction = event.target.closest("),
    viewerSource.indexOf("const booleanAction = event.target.closest("),
  );

  assert.match(
    section,
    /title="Go to main component" aria-label="Go to main component" data-design-action="go-to-main-component"/,
  );
  assert.match(command, /selectedPrimaryDocumentCommandId\(\)/);
  assert.match(command, /isComponentInstanceNode\(instance\)/);
  assert.match(command, /focusDocumentSelection\(masterId,\s*\{\s*scroll: true,\s*center: true/);
  assert.doesNotMatch(command, /pushLocalHistorySnapshot|persistLocalScene|mirrorNodeMutation/);
  assert.match(runner, /case 'component\.go-to-main':\s*return goToMainComponentSelectionCommand\(\)/);
  assert.match(shortcut, /viewerShortcutIsMacPlatform\(\)[\s\S]*event\.ctrlKey[\s\S]*event\.metaKey[\s\S]*!event\.shiftKey/);
  assert.match(shortcut, /!viewerShortcutIsMacPlatform\(\)[\s\S]*event\.ctrlKey[\s\S]*!event\.metaKey[\s\S]*event\.shiftKey/);
  assert.match(shortcut, /return 'component\.go-to-main'/);
  assert.match(clickOwner, /action === 'go-to-main-component'[\s\S]*goToMainComponentSelectionCommand\(\)/);
});
