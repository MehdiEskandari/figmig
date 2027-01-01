import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const manifest = JSON.parse(await readFile(
  new URL('../../converter_app/jobs/c31caf952c934ce0b30ef79a06014d9e/manifest.json', import.meta.url),
  'utf8',
));
const nodeById = new Map(manifest.nodes.map((node) => [String(node.id), node]));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');

function functionSource(name) {
  const start = viewerSource.indexOf(`function ${name}`);
  const end = viewerSource.indexOf('\n    function ', start + name.length + 9);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${name} boundary must exist`);
  return viewerSource.slice(start, end);
}

test('Table Views current variants expose only their authored variant axes', () => {
  const tableViewSet = nodeById.get('38:2317');
  const tableViewLight = nodeById.get('151:5289');
  const detailedSet = nodeById.get('1033:8152');
  const detailedLightDefault = nodeById.get('1033:8170');

  assert.deepEqual(
    tableViewSet.componentPropDefs.map((definition) => [definition.name, definition.type]),
    [
      ['✏️ Title', 'TEXT'],
      ['✏️ Desc.', 'TEXT'],
      ['Title', 'BOOL'],
      ['Desc.', 'BOOL'],
      ['✏️ Right Title', 'TEXT'],
      ['Right Title', 'BOOL'],
      ['Dark Mode', 'VARIANT'],
    ],
  );
  assert.ok(tableViewLight.componentPropDefs.every((definition) => (
    definition.parentPropDefId && !definition.name && !definition.type
  )));
  assert.deepEqual(
    detailedSet.componentPropDefs
      .filter((definition) => definition.type === 'VARIANT')
      .map((definition) => definition.name),
    ['Dark Mode', 'Size'],
  );
  assert.ok(detailedLightDefault.componentPropDefs.every((definition) => (
    definition.parentPropDefId && !definition.name && !definition.type
  )));

  const definitionOwner = functionSource('designComponentPropDefs');
  assert.match(definitionOwner, /const orderedDefinitions = orderedComponentPropertyDefinitions/);
  assert.match(
    definitionOwner,
    /return isVariantNode\(node\)[\s\S]*?orderedDefinitions\.filter[\s\S]*?componentPropFieldType\(definition, definition\?\.defaultValue\) === 'VARIANT'/,
  );
});
