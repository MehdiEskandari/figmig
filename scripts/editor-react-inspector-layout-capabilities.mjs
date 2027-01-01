import assert from 'node:assert/strict';
import {
  assertInspectorLayoutExtendedFixture,
  INSPECTOR_LAYOUT_EXTENDED_MARKER,
} from './editor-react-inspector-layout-extended.mjs';

export const INSPECTOR_LAYOUT_CAPABILITIES_MARKER = 'editor-inspector-layout-capabilities-v1';
export const INSPECTOR_LAYOUT_CAPABILITIES_PAGE = 'layout-capabilities-page';
export const INSPECTOR_LAYOUT_CAPABILITIES_LOCAL_TEXT = 'layout-capabilities-local-text';
export const INSPECTOR_LAYOUT_CAPABILITIES_UNCAPTURED = Object.freeze([
  'Component-set list spacing with unequal gaps, nested variant contents or rotated variants',
  'Instance overrides, remote component libraries, variant replacement and component publication',
  'Local text inside Auto Layout, text-on-path and mixed document/local text selections',
  'Structural Auto Layout wrapping of Groups or Instances and locked/read-only permutations',
]);
const PAGE = INSPECTOR_LAYOUT_CAPABILITIES_PAGE;
const LOCAL_TEXT = INSPECTOR_LAYOUT_CAPABILITIES_LOCAL_TEXT;
const solid = color => [{ type: 'SOLID', color, opacity: 1, visible: true }];
const transform = (x, y) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y });

/** Append only to the already-extended private fixture. Prior document/local
 * records and variable definitions remain unchanged, including their ordering. */
export function extendInspectorLayoutCapabilitiesFixture(base) {
  assert.equal(base?.sourceFile, 'Inspector Layout migration fixture');
  assert.equal(base.meta?.migration_fixture, 'editor-inspector-layout-v1');
  assert.equal(base.meta?.inspector_layout_extended, INSPECTOR_LAYOUT_EXTENDED_MARKER);
  assert.equal(base.pages.length, 3, 'Append capabilities once, after the three-page extended fixture');
  assert.ok(!base.pages.some(page => page.id === PAGE));
  assert.ok(Array.isArray(base.figmigEditorState?.localObjects));
  const fixture = structuredClone(base), nodes = [];
  const add = (id, parentId, type, x, y, width, height, extra = {}) => {
    const parent = nodes.find(node => node.id === parentId);
    const ax = (parent?.x || 0) + x, ay = (parent?.y || 0) + y;
    nodes.push({
      id, name: id, parentId, pageId: PAGE, type, kind: type,
      visible: true, opacity: 1, rotation: 0, x: ax, y: ay, width, height,
      localWidth: width, localHeight: height,
      localTransform: transform(x, y), absoluteTransform: transform(ax, ay),
      sort_index: nodes.filter(node => node.parentId === parentId).length,
      fills: solid('#68A0C8'), ...extra,
    });
  };
  // Decoded families are FRAME/kind COMPONENT_SET and registry members are
  // SYMBOL, as in the existing audited Assets fixture. Do not invent a
  // COMPONENT-only registry entry merely to obtain a purple icon.
  add('layout-capabilities-set', PAGE, 'FRAME', 30, 30, 260, 210, {
    kind: 'COMPONENT_SET', fills: [], clipsContent: false,
    componentPropDefs: [{ id: 'layout-capabilities:state', name: 'State', type: 'VARIANT',
      defaultValue: { type: 'TEXT', text: 'A' } }],
  });
  for (const [name, x, y, color] of [
    ['a', 20, 20, '#688DC8'], ['b', 120, 20, '#C88D68'],
    ['c', 20, 110, '#68C88D'], ['d', 120, 110, '#AB68C8'],
  ]) {
    add(`layout-capabilities-variant-${name}`, 'layout-capabilities-set', 'SYMBOL', x, y, 80, 60, {
      kind: 'VARIANT', name: `State=${name.toUpperCase()}`, fills: solid(color),
      variantProps: [{ defId: 'layout-capabilities:state', value: name.toUpperCase() }],
    });
  }
  add('layout-capabilities-group', PAGE, 'GROUP', 350, 30, 240, 120, { fills: [] });
  add('layout-capabilities-group-a', 'layout-capabilities-group', 'RECTANGLE', 0, 0, 80, 120);
  add('layout-capabilities-group-b', 'layout-capabilities-group', 'RECTANGLE', 160, 40, 80, 80,
    { fills: solid('#C88D68') });
  add('layout-capabilities-component', PAGE, 'SYMBOL', 30, 300, 200, 100, { clipsContent: false });
  add('layout-capabilities-component-mark', 'layout-capabilities-component', 'RECTANGLE', 20, 20, 40, 40,
    { fills: solid('#FFFFFF'), constraints: { horizontal: 'MIN', vertical: 'MIN' } });
  add('layout-capabilities-instance', PAGE, 'INSTANCE', 300, 300, 200, 100,
    { symbolId: 'layout-capabilities-component', clipsContent: false });
  for (const node of nodes) node.childCount = nodes.filter(child => child.parentId === node.id).length;
  fixture.nodes.push(...nodes);
  fixture.pages.push({ id: PAGE, name: 'Layout capabilities', sort_index: 3,
    nodeCount: nodes.length, topLevelIds: nodes.filter(node => node.parentId === PAGE).map(node => node.id),
    bounds: { x: 0, y: 0, w: 720, h: 700 } });
  fixture.figmigEditorState.localObjects.push({
    id: LOCAL_TEXT, pageId: PAGE, parentId: null, kind: 'text', type: 'TEXT',
    label: 'Local Layout capability text', text: 'Local Layout text',
    x: 30, y: 480, width: 260, height: 72, rotation: 0, visible: true, locked: false, opacity: 1,
    fontFamily: 'Arial', fontStyle: 'Regular', fontWeight: 400, fontSize: 16,
    lineHeight: 24, lineHeightPx: 24, lineHeightUnit: 'PIXELS',
    letterSpacing: 0, letterSpacingUnit: 'PIXELS',
    textAlignHorizontal: 'LEFT', textAlignVertical: 'TOP', textCase: 'ORIGINAL', textAutoResize: 'NONE',
    fills: solid('#EEEEEE'),
  });
  fixture.meta.inspector_layout_capabilities = INSPECTOR_LAYOUT_CAPABILITIES_MARKER;
  return fixture;
}

export async function assertInspectorLayoutCapabilitiesFixture(page) {
  assert.equal(process.env.FIGMIG_EDITOR_INSPECTOR_LAYOUT_CAPABILITIES, '1',
    'Enable the fourth private Layout page explicitly');
  const fixture = await assertInspectorLayoutExtendedFixture(page);
  assert.equal(fixture.meta.inspector_layout_capabilities, INSPECTOR_LAYOUT_CAPABILITIES_MARKER);
  assert.equal(fixture.pages.length, 4);
  assert.equal(fixture.pages.at(-1).id, PAGE);
  assert.ok(fixture.nodes.some(node => node.id === 'layout-capabilities-set' && node.pageId === PAGE));
  assert.ok(fixture.figmigEditorState.localObjects.some(node => node.id === LOCAL_TEXT && node.pageId === PAGE));
  return fixture;
}

const localText = records => records.locals.find(node => node.id === LOCAL_TEXT);
const node = (records, id) => records.documents.get(id);
const near = (left, right) => Math.abs(Number(left) - right) < 0.001;
function onlyChanged(before, after, documentIds = [], localIds = []) {
  const documents = new Set(documentIds), locals = new Set(localIds);
  assert.deepEqual([...after.documents.keys()], [...before.documents.keys()], 'No structural additions/removals');
  for (const [id, value] of before.documents) {
    if (!documents.has(id)) assert.deepEqual(after.documents.get(id), value, `Unrelated document record ${id}`);
  }
  assert.deepEqual(after.locals.map(node => node.id), before.locals.map(node => node.id));
  for (const value of before.locals) {
    if (!locals.has(value.id)) assert.deepEqual(after.locals.find(node => node.id === value.id), value, `Unrelated local record ${value.id}`);
  }
}

/** Failure evidence is deliberately limited to this fixture's fourth page.
 * Do not serialize the parent helper's complete manifest or storage payload. */
export async function collectInspectorLayoutCapabilitiesDiagnostic({ phase, records, root }) {
  const evidence = { marker: INSPECTOR_LAYOUT_CAPABILITIES_MARKER, pageId: PAGE, phase };
  try {
    const current = await records();
    evidence.documents = [...current.documents.values()].filter(record => record.pageId === PAGE);
    evidence.locals = current.locals.filter(record => record.pageId === PAGE);
  } catch (error) {
    evidence.recordsError = String(error?.message || error);
  }
  try {
    evidence.fields = await root.locator('[data-design-property], [data-inspector-layout-field]').evaluateAll(fields =>
      fields.slice(0, 100).map(field => {
        const input = field.matches('input') ? field : field.querySelector('input');
        return {
          property: field.getAttribute('data-design-property'),
          action: field.getAttribute('data-design-action'),
          reactField: field.getAttribute('data-inspector-layout-field'),
          currentValue: field.getAttribute('data-design-current-value'),
          label: input?.getAttribute('aria-label') || null,
          value: input?.value ?? null,
          defaultValue: input?.defaultValue ?? null,
          liveCommittedValue: input?.dataset.liveCommittedValue ?? null,
          focused: !!input && input === document.activeElement,
        };
      }));
  } catch (error) {
    evidence.fieldsError = String(error?.message || error);
  }
  return evidence;
}

/** Real visible controls only, inside the parent helper's guarded storage and
 * history transaction. Unit/fixture checks do not claim browser execution. */
export async function checkInspectorLayoutCapabilities({ page, checks, root, select, edit, editInput,
  roundTrip, capture, records, restoreRecords, history, settle }) {
  await assertInspectorLayoutCapabilitiesFixture(page);
  let phase = 'capabilities-page-entry';
  const capabilityRoundTrip = async (label, ...args) => {
    phase = label;
    return roundTrip(label, ...args);
  };
  try {
    const beforeRun = await records();
    const returnPage = await page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot().pageId);
    await page.locator(`[data-page-id="${PAGE}"]`).click();await settle();

    phase = 'group-route';
    await select('layout-capabilities-group');
    await capture('layout-capabilities-group');
    const groupBefore = await records();
    const groupAfter = await capabilityRoundTrip('layout-capabilities-group-width', () => edit('width', 360), result =>
      near(node(result, 'layout-capabilities-group')?.width, 360)
      && near(node(result, 'layout-capabilities-group-a')?.width, 120)
      && near(node(result, 'layout-capabilities-group-b')?.x, 590)
      && near(node(result, 'layout-capabilities-group-b')?.width, 120));
    onlyChanged(groupBefore, groupAfter, ['layout-capabilities-group', 'layout-capabilities-group-a', 'layout-capabilities-group-b']);
    for (const id of ['layout-capabilities-group', 'layout-capabilities-group-a', 'layout-capabilities-group-b']) {
      assert.equal(node(groupAfter, id).y, node(groupBefore, id).y);
      assert.equal(node(groupAfter, id).height, node(groupBefore, id).height);
    }
    checks.push('Layout capabilities: Group width scales the actual descendant branch with one complete-record Undo/Redo');

    for (const [id, width] of [['layout-capabilities-component', 240], ['layout-capabilities-instance', 250]]) {
      phase = `${id}-route`;
      await select(id);await capture(`${id}-route`);
      const before = await records();
      const after = await capabilityRoundTrip(`${id}-width`, () => edit('width', width), result => near(node(result, id)?.width, width));
      onlyChanged(before, after, [id]);
      assert.equal(node(after, id).height, 100);
      assert.equal(node(after, id).type, node(before, id).type);
      if (id.endsWith('instance')) assert.equal(node(after, id).symbolId, 'layout-capabilities-component');
    }
    checks.push('Layout capabilities: native SYMBOL component and INSTANCE dimensions use their actual Layout route and preserve source identity with full-record Undo/Redo');

    phase = 'local-text-route';
    await select(`layer-local:${LOCAL_TEXT}`);
    for (const label of ['Auto width', 'Auto height', 'Fixed size']) {
      assert.equal(await root.getByRole('radio', { name: label, exact: true }).count(), 1);
    }
    assert.equal(await root.getByRole('radio', { name: 'Fixed size', exact: true }).getAttribute('aria-checked'), 'true');
    await capture('layout-capabilities-local-text-fixed');
    for (const [property, value] of [['width', 300], ['height', 96]]) {
      const before = await records();
      const after = await capabilityRoundTrip(`layout-capabilities-local-text-${property}`, () => edit(property, value),
        result => near(localText(result)?.[property], value) && localText(result)?.textAutoResize === 'NONE');
      onlyChanged(before, after, [], [LOCAL_TEXT]);
      assert.equal(localText(after).text, localText(before).text);
      assert.equal(localText(after)[property === 'width' ? 'height' : 'width'], localText(before)[property === 'width' ? 'height' : 'width']);
    }
    checks.push('Layout capabilities: local fixed-size text Width/Height mutate only the captured local record; complete Undo/Redo preserves text and the other axis');

    const resize = async label => { await root.getByRole('radio', { name: label, exact: true }).click();await settle(); };
    for (const [label, mode] of [['Auto width', 'WIDTH_AND_HEIGHT'], ['Auto height', 'HEIGHT']]) {
      const before = await records();
      const after = await capabilityRoundTrip(`layout-capabilities-local-text-${mode.toLowerCase()}`, () => resize(label), result =>
        localText(result)?.textAutoResize === mode && localText(result)?.width > 0
          && near(localText(result)?.height, localText(before).lineHeightPx));
      onlyChanged(before, after, [], [LOCAL_TEXT]);
      assert.equal(localText(after).text, localText(before).text);
      assert.equal(localText(after).fontFamily, localText(before).fontFamily);
      if (mode === 'HEIGHT') assert.equal(localText(after).width, localText(before).width);
    }
    // Fixed size needs a real preceding Auto-height command. The inner roundTrip
    // restores Auto-height, then a distinct Undo restores the original fixed record.
    const fixedBefore = await records();await resize('Auto height');
    assert.equal(localText(await records()).textAutoResize, 'HEIGHT');
    const autoBefore = await records();
    const fixedAfter = await capabilityRoundTrip('layout-capabilities-local-text-return-fixed', () => resize('Fixed size'), result =>
      localText(result)?.textAutoResize === 'NONE');
    onlyChanged(autoBefore, fixedAfter, [], [LOCAL_TEXT]);
    assert.equal(localText(fixedAfter).width, localText(autoBefore).width);
    assert.equal(localText(fixedAfter).height, localText(autoBefore).height);
    await history(false);await restoreRecords(fixedBefore, 'Separate Auto-height setup Undo restores complete fixed text');
    checks.push('Layout capabilities: local Auto width, Auto height and Fixed size use actual resize radios; each command owns a separate complete-record history step');

    // The retained native typed-spacing path has a recorded failure. Keep its
    // strict mutation/history checks last so independent routes still yield evidence.
    phase = 'component-set-route';
    await select('layout-capabilities-set');
    assert.equal(await root.locator('input[aria-label="List spacing X"]').inputValue(), '20');
    assert.equal(await root.locator('input[aria-label="List spacing Y"]').inputValue(), '30');
    await capture('layout-capabilities-component-set');
    for (const [axis, value, moved, delta] of [
      ['x', 40, ['b', 'd'], 20], ['y', 45, ['c', 'd'], 15],
    ]) {
      const ids = moved.map(suffix => `layout-capabilities-variant-${suffix}`), before = await records();
      const after = await capabilityRoundTrip(`layout-capabilities-set-spacing-${axis}`,
        () => editInput(`List spacing ${axis.toUpperCase()}`, value),
        result => ids.every(id => near(node(result, id)?.[axis], node(before, id)[axis] + delta)));
      onlyChanged(before, after, ids);
      for (const id of ids) {
        assert.equal(node(after, id).width, 80);assert.equal(node(after, id).height, 60);
        assert.equal(node(after, id)[axis === 'x' ? 'y' : 'x'], node(before, id)[axis === 'x' ? 'y' : 'x']);
      }
    }
    checks.push('Layout capabilities: decoded Component Set List spacing X/Y moves only the expected variants; each command has exact full-record Undo/Redo');

    phase = 'capabilities-cleanup';
    await restoreRecords(beforeRun, 'Capabilities cleanup restores all four pages and every local record');
    if (returnPage !== PAGE) { await page.locator(`[data-page-id="${returnPage}"]`).click();await settle(); }
    checks.push(`Layout capabilities scope limits: ${INSPECTOR_LAYOUT_CAPABILITIES_UNCAPTURED.join('; ')}`);
  } catch (error) {
    const evidence = await collectInspectorLayoutCapabilitiesDiagnostic({ phase, records, root });
    console.error(`[layout-capabilities-diagnostic] ${JSON.stringify(evidence)}`);
    throw error;
  }
}
