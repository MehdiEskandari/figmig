import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { assertInspectorFillFixture, assertInspectorFillSelection, createInspectorFillFixture, INSPECTOR_FILL_FIXTURE_NAME } from './editor-react-inspector-fill-capture.mjs';
import { mergePersistedLocalVariableDefinitionState } from '../apps/viewer_app/data/variable-lifecycle.js';
import { paintColorVariableId } from '../apps/viewer_app/data/paint-variable-bindings.js';
import { colorStyleNodeWithEditorField, colorStylePaintsAfterAction } from '../apps/viewer_app/viewer-app/color-style-editor.js';

export const INSPECTOR_FILL_DEFINITION_LIMITS = Object.freeze([
  'Chromium Input.imeSetComposition verifies browser composition handling, not an operating-system IME or candidate window.',
  'Chromium can report compositionend as untrusted after protocol cancellation; its occurrence, data and ended state are checked separately. Input and composing Enter must remain trusted.',
  'Creation, private draft controls and the independent local Color Style editor use React. Native definitions, linked consumers and history remain authoritative.',
  'Upload, crop, resource creation and external library navigation remain separate acceptance work. No variable Edit action is inferred where the current library exposes none.',
]);
export const DEFINITION_SELECTORS = Object.freeze({
  form: '[data-paint-nested-definition="true"]',
  parent: '[data-editor-paint-host="react"] > [data-paint-host-surface="main"] > [data-paint-editor-root="true"]',
  alias: '[data-paint-nested-alias="true"]',
  custom: '[data-paint-definition-custom-host="true"] > [data-paint-host-surface="main"] > [data-paint-editor-root="true"]',
  stop: '[data-paint-definition-custom-host="true"] > [data-paint-host-surface="stop"] > [data-paint-editor-root="true"]',
  styleEditor: '[data-paint-nested-local-style][role="dialog"][aria-label="Edit color style"]',
});
const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
const nodeKey = (owner, id) => `${owner}:${id}`;
const strip = (record, fields) => Object.fromEntries(Object.entries(record).filter(([key]) => !fields.includes(key)));

export async function assertFillDefinitionFixture(page) {
  // The base gate has already made real selection changes. Validate their
  // bounded native hash; the initial manifest guard still owns every query,
  // origin and byte-exact fixture check. This never changes the browser URL.
  const url = new URL(page.url()), hash = new URLSearchParams(url.hash.slice(1));
  assert.ok([...hash.keys()].every(key => key === 'page' || key === 'selection'), 'Unknown definition fixture hash field');
  assert.ok(hash.getAll('page').length <= 1 && (!hash.has('page') || hash.get('page') === 'page-1'), 'Definition fixture page mismatch');
  assert.ok(hash.getAll('selection').length <= 1, 'Ambiguous definition fixture selection');
  if (hash.has('selection')) {
    const fixture = createInspectorFillFixture(), ids = new Set([...fixture.nodes.map(node => node.id), 'layer-local:fill-local']);
    const selection = hash.get('selection').split(',');
    assert.ok(selection.length && selection.every(id => ids.has(id)) && new Set(selection).size === selection.length, 'Foreign definition fixture selection');
  }
  url.hash = '';
  return assertInspectorFillFixture({ url: () => url.href, request: page.request });
}

export function materializeFillDefinitionState(fixture, scene, records) {
  const imported = { collections: fixture.variableCollections || [], variables: fixture.variables || [] };
  const definitions = mergePersistedLocalVariableDefinitionState(imported, scene?.variableState || {});
  assert.equal(new Set(definitions.collections.map(row => row.id)).size, definitions.collections.length);
  assert.equal(new Set(definitions.variables.map(row => row.id)).size, definitions.variables.length);
  for (const variable of definitions.variables) {
    assert.ok(definitions.collections.some(collection => collection.id === variable.collectionId), 'Persisted variable must retain its real collection');
  }
  return { documents: structuredClone(records.documents), locals: structuredClone(records.locals), definitions };
}

/** Complete authored records, including the definition itself, are the history
 * oracle. Only explicit selected consumers may change paint/style fields. */
export function assertFillDefinitionFootprint(before, after, { targets, kind, name, expectedPaints }) {
  const selected = new Set(targets), allowed = ['fills', 'fillStyleRef', 'fillStyleName'];
  assert.equal(selected.size, targets.length);
  const added = [...after.documents.values()].filter(record => !before.documents.has(record.id));
  assert.equal(after.documents.size, before.documents.size + (kind === 'style' ? 1 : 0));
  assert.equal(after.locals.length, before.locals.length);
  for (const [owner, originals, successors] of [
    ['document', [...before.documents.values()], after.documents],
    ['local', before.locals, new Map(after.locals.map(record => [record.id, record]))],
  ]) for (const original of originals) {
    const next = successors.get(original.id);assert.ok(next, `Missing ${owner} ${original.id}`);
    if (selected.has(nodeKey(owner, original.id))) assert.deepEqual(strip(next, allowed), strip(original, allowed), 'Creation changed an unrelated selected-record field');
    else assert.deepEqual(next, original, 'Creation changed an unselected complete record');
  }
  const consumers = targets.map(target => {
    const separator = target.indexOf(':'), owner = target.slice(0, separator), id = target.slice(separator + 1);
    const record = owner === 'document' ? after.documents.get(id) : after.locals.find(row => row.id === id);
    assert.ok(record, `Missing captured consumer ${target}`);return record;
  });
  if (kind === 'style') {
    assert.equal(added.length, 1);const style = added[0];
    assert.match(style.id, /^local-style-fill-/);assert.equal(style.styleType, 'FILL');
    assert.equal(style.parentId, null);assert.equal(style.pageId, null);assert.equal(style.name, name);
    assert.ok(style.fills.length > 0);assert.deepEqual(after.definitions, before.definitions);
    if (expectedPaints) assert.deepEqual(style.fills, expectedPaints, 'Style retains the complete authored paint stack');
    for (const record of consumers) {
      assert.deepEqual(record.fills, style.fills);assert.equal(record.fillStyleName, name);
      assert.deepEqual(record.fillStyleRef, { nodeId: style.id, assetId: style.id });
    }
    return style;
  }
  assert.equal(kind, 'variable');assert.equal(added.length, 0);
  const variables = after.definitions.variables.filter(row => !before.definitions.variables.some(old => old.id === row.id));
  assert.equal(variables.length, 1);const variable = variables[0];
  assert.match(variable.id, /^local-variable-/);assert.equal(variable.name, name);assert.equal(variable.resolvedType, 'COLOR');
  assert.equal(after.definitions.variables.length, before.definitions.variables.length + 1);
  for (const old of before.definitions.variables) assert.deepEqual(after.definitions.variables.find(row => row.id === old.id), old);
  for (const old of before.definitions.collections) assert.deepEqual(after.definitions.collections.find(row => row.id === old.id), old);
  assert.equal(after.definitions.collections.length, before.definitions.collections.length || 1);
  for (const record of consumers) assert.equal(paintColorVariableId(record.fills[0]), variable.id);
  return variable;
}

/** The interim native editor owns its real metadata/paint policies. Verify the
 * entire style and every linked consumer, without treating stale local copies
 * or unrelated normalization as an acceptable visual-only result. */
export function assertFillStyleEditFootprint(before, after, { styleId, targets, field, value }) {
  const original = before.documents.get(styleId);assert.equal(original?.styleType, 'FILL');
  assert.ok(['name', 'description', 'color', 'opacity'].includes(field));
  const style = ['name', 'description'].includes(field)
    ? colorStyleNodeWithEditorField(original, field, value)
    : { ...original, fills: colorStylePaintsAfterAction(original.fills, field, 0, value) };
  const expected = structuredClone(before);expected.documents.set(styleId, style);
  const selected = new Set(targets);assert.equal(selected.size, targets.length);assert.ok(selected.size > 0);
  for (const target of selected) {
    const separator = target.indexOf(':'), owner = target.slice(0, separator), id = target.slice(separator + 1);
    assert.ok(['document', 'local'].includes(owner));
    const record = owner === 'document' ? expected.documents.get(id) : expected.locals.find(row => row.id === id);
    assert.ok(record);assert.deepEqual(record.fillStyleRef, { nodeId: styleId, assetId: styleId });
    if (field !== 'description') {
      record.fills = structuredClone(style.fills);record.fillStyleName = style.name;
    }
  }
  assert.deepEqual(after, expected, 'Native Style Edit must update the complete definition and every linked consumer without unrelated writes');
  return style;
}

export function assertFillAliasCollectionFootprint(before, after) {
  assert.deepEqual(after.documents, before.documents);assert.deepEqual(after.locals, before.locals);
  assert.deepEqual(after.definitions.variables, before.definitions.variables);
  const added = after.definitions.collections.filter(row => !before.definitions.collections.some(old => old.id === row.id));
  assert.equal(added.length, 1);assert.equal(after.definitions.collections.length, before.definitions.collections.length + 1);
  for (const old of before.definitions.collections) assert.deepEqual(after.definitions.collections.find(row => row.id === old.id), old);
  assert.match(added[0].id, /^local-variable-collection-/);assert.ok(added[0].modes.length);
  return added[0];
}

export function assertFillDefinitionGradientStop(original, next, index, color) {
  assert.equal(original.type, 'GRADIENT_LINEAR');assert.ok(Number.isInteger(index) && index >= 0 && index < original.stops.length);
  const stops = original.stops.map((stop, current) => current === index ? { ...stop, color } : { ...stop });
  // Native paintWithGradientStops deliberately writes both aliases and its
  // first-stop fallback color. Require those exact successors, not a stripped
  // comparison that could hide a changed transform, opacity or other stop.
  assert.deepEqual(next, { ...original, gradientStops: stops, stops, color: stops[0].color },
    'Only the chosen stop and exact native gradient aliases may change');
}

/** Read-only observer, installed only inside the already guarded private route.
 * It never prevents events, dispatches events, or touches product state. */
export function installFillDefinitionEventObserver() {
  const url = new URL(location.href);
  if (url.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    || url.pathname !== '/design/' || url.searchParams.getAll('audit').join() !== '1'
    || !['/fixture.json', '/inspector-fill-fixture.json'].includes(url.searchParams.get('manifest'))
    || url.searchParams.getAll('manifest').length !== 1
    || [...url.searchParams.keys()].some(key => !['manifest', 'audit', 'restore-local-scene'].includes(key))
    || sessionStorage.getItem('figmig:editor-inspector-fill-fixture:v1') !== '1') throw Error('Definition observer requires exact private Fill fixture');
  const events = [];let dropped = 0;
  const observe = event => {
    const target = event.target?.closest?.('[data-paint-nested-field]');
    if (!target?.closest('[data-paint-nested-definition]')) return;
    if (events.length >= 160) { dropped++;return; }
    events.push({ type: event.type, field: target.getAttribute('data-paint-nested-field'),
      trusted: event.isTrusted === true, key: event.key ?? null, data: event.data ?? null,
      composing: event.isComposing === true, value: target.value, time: performance.now() });
  };
  const types = ['compositionstart', 'compositionupdate', 'compositionend', 'input', 'keydown'];
  types.forEach(type => document.addEventListener(type, observe, true));
  return { read: () => ({ events: events.slice(), dropped }), clear: () => { events.length = 0;dropped = 0; },
    dispose: () => types.forEach(type => document.removeEventListener(type, observe, true)) };
}

export function assertFillDefinitionComposition(proof, field) {
  assert.equal(proof.dropped, 0, 'Composition evidence was truncated');
  const events = proof.events.filter(event => event.field === field);
  for (const type of ['compositionstart', 'compositionupdate', 'input']) {
    assert.ok(events.some(event => event.type === type && event.trusted), `Missing trusted ${type}`);
  }
  assert.ok(events.some(event => event.type === 'keydown' && event.key === 'Enter' && event.trusted && event.composing), 'Missing trusted composing Enter');
  assert.ok(events.some(event => event.type === 'compositionend' && event.composing === false && event.data === ''), 'Missing protocol composition cancellation');
  assert.ok(events.filter(event => ['input', 'keydown', 'compositionstart', 'compositionupdate'].includes(event.type)).every(event => event.trusted), 'Untrusted real input cannot satisfy composition acceptance');
  return { compositionEndTrusted: events.filter(event => event.type === 'compositionend').map(event => event.trusted),
    limit: INSPECTOR_FILL_DEFINITION_LIMITS[1] };
}

export async function clickFillDefinitionControl(page, control) {
  await control.waitFor({ state: 'visible' });await control.scrollIntoViewIfNeeded();
  assert.equal(await control.isEnabled(), true, 'Definition action must be enabled');
  const hit = await control.evaluate(element => {
    const rect = element.getBoundingClientRect(), x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
    const target = document.elementFromPoint(x, y);
    return { x, y, width: rect.width, height: rect.height, visible: x >= 0 && y >= 0 && x < innerWidth && y < innerHeight,
      ownsPoint: target === element || element.contains(target) };
  });
  assert.ok(hit.visible && hit.width > 0 && hit.height > 0 && hit.ownsPoint, 'Definition action must own its actual visible pointer target');
  // Native structural writes intentionally retire the parent picker and can
  // trigger a same-page location publication. Observe their result ourselves
  // after a normal trusted pointer click instead of waiting on locator signals.
  await page.mouse.click(hit.x, hit.y);
}

export function observeFillDefinitionAction(element, selectors) {
  const events = [], samples = [], rafs = new Set();let disposed = false, dropped = 0;
  const start = performance.now();
  const sample = label => {
    if (disposed) return;
    if (samples.length >= 12) { dropped++;return; }
    samples.push({ label, ms: performance.now() - start, controlConnected: element.isConnected,
      form: document.querySelectorAll(selectors.form).length, parent: document.querySelectorAll(selectors.parent).length,
      custom: document.querySelectorAll(selectors.custom).length, stop: document.querySelectorAll(selectors.stop).length,
      rows: document.querySelectorAll(`${selectors.form} [data-paint-nested-row]`).length,
      activeField: document.activeElement?.getAttribute('data-paint-nested-field') || null });
  };
  const frame = callback => { const id = requestAnimationFrame(() => { rafs.delete(id);if (!disposed) callback(); });rafs.add(id); };
  const listener = event => {
    if (disposed || !(event.target === element || element.contains(event.target))) return;
    if (events.length < 12) events.push({ type: event.type, ms: performance.now() - start, trusted: event.isTrusted === true });else dropped++;
    if (event.type === 'click') frame(() => { sample('first-raf-after-click');frame(() => sample('second-raf-after-click')); });
  };
  const types = ['pointerdown', 'pointerup', 'click'];types.forEach(type => document.addEventListener(type, listener, true));
  sample('before-action');
  return { sample, read: () => ({ events: events.slice(), samples: samples.slice(), dropped,
    limit: 'RAF and DOM observations are scheduling evidence, not presentation or exact input-to-paint latency.' }),
  dispose() { if (disposed) return;disposed = true;types.forEach(type => document.removeEventListener(type, listener, true));rafs.forEach(cancelAnimationFrame);rafs.clear(); } };
}

export async function profileFillDefinitionAction(options) {
  if (options.enabled !== true) return options.action();
  const { page, action, emitArtifact } = options;
  assert.equal(typeof emitArtifact, 'function', 'CPU profiling requires its private artifact sink');
  const session = await page.context().newCDPSession(page);
  let enabled = false, started = false, result, failure;const cleanupErrors = [];
  try {
    await session.send('Profiler.enable');enabled = true;
    await session.send('Profiler.start');started = true;
    result = await action();
  } catch (error) { failure = error; }
  finally {
    if (started) {
      try {
        const response = await session.send('Profiler.stop');
        assert.ok(response?.profile?.nodes?.length, 'Chromium must return an actual CPU profile');
        await emitArtifact('fill-definition-structural-add.cpuprofile', response.profile);
      } catch (error) { cleanupErrors.push(error); }
    }
    if (enabled) { try { await session.send('Profiler.disable'); } catch (error) { cleanupErrors.push(error); } }
    try { await session.detach(); } catch (error) { cleanupErrors.push(error); }
  }
  if (cleanupErrors.length) throw new AggregateError([...(failure ? [failure] : []), ...cleanupErrors], 'Definition CPU profile action or cleanup failed');
  if (failure) throw failure;
  return result;
}

/** Additive gate. The parent helper alone owns fixture storage replacement,
 * screenshots and final cleanup. capture must be its definition-aware callback. */
export async function checkInspectorFillDefinitions(options) {
  assert.equal(process.env.FIGMIG_EDITOR_INSPECTOR_FILL_DEFINITIONS, '1', 'Enable definition acceptance explicitly');
  assert.notEqual(process.env.FIGMIG_EDITOR_INSPECTOR_FILL_LEGACY_BASELINE, '1', 'Definition acceptance requires the mounted React owner');
  const { page, checks, capture, settle, select, records, history, eventually, openPicker, closePicker, emitArtifact } = options;
  const { fixture } = await assertFillDefinitionFixture(page);
  assert.equal(await page.evaluate(() => sessionStorage.getItem('figmig:editor-inspector-fill-fixture:v1')), '1');
  const form = page.locator(DEFINITION_SELECTORS.form), parent = page.locator(DEFINITION_SELECTORS.parent);
  const alias = page.locator(DEFINITION_SELECTORS.alias), custom = page.locator(DEFINITION_SELECTORS.custom), stop = page.locator(DEFINITION_SELECTORS.stop);
  const styleEditor = page.locator(DEFINITION_SELECTORS.styleEditor);
  const field = key => form.locator(`[data-paint-nested-field="${key}"]`);
  const nameField = () => field('definition-metadata:name');
  const row = index => form.locator(`[data-paint-nested-row="${index}"]`);
  const checkpoints = [], compositions = [], actionTimings = [];let phase = 'start', observer, cdp;
  const timingEnabled = process.env.FIGMIG_EDITOR_INSPECTOR_FILL_DEFINITION_TIMING === '1';
  const profileEnabled = process.env.FIGMIG_EDITOR_INSPECTOR_FILL_DEFINITION_PROFILE === '1';
  const measuredAction = async (label, control, action) => {
    if (!timingEnabled) return action();
    const observation = await control.evaluateHandle(observeFillDefinitionAction, DEFINITION_SELECTORS);
    const began = Date.now();let actionError, actionWallMs, settleWallMs;
    try {
      try { await action(); } catch (error) { actionError = error; }
      actionWallMs = Date.now() - began;await observation.evaluate(value => value.sample('after-action-return'));
      const settling = Date.now();await settle();settleWallMs = Date.now() - settling;
      await observation.evaluate(value => value.sample('after-settle'));
      actionTimings.push({ label, actionWallMs, settleWallMs, error: actionError ? String(actionError).slice(0, 1200) : null,
        ...(await observation.evaluate(value => value.read())) });
    } finally { try { await observation.evaluate(value => value.dispose()); } finally { await observation.dispose(); } }
    if (actionError) throw actionError;
  };
  const scene = () => page.evaluate(fileName => [localStorage, sessionStorage].flatMap(storage => Object.keys(storage)
    .filter(key => key.startsWith('figma-viewer:local-scene:')).map(key => { try { return JSON.parse(storage.getItem(key)); } catch { return null; } }))
    .filter(value => value?.fileName === fileName).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null, INSPECTOR_FILL_FIXTURE_NAME);
  const read = async () => materializeFillDefinitionState(fixture, await scene(), await records());
  const equal = (expected, label) => eventually(read, value => isDeepStrictEqual(value, expected), label);
  const snapshot = async label => {
    phase = label;await settle();const current = await read();
    checkpoints.push({ name: label, documents: [...current.documents.values()], locals: current.locals, definitions: current.definitions });
    await capture(label);return current;
  };
  const close = async () => {
    if (await styleEditor.count()) { await styleEditor.getByRole('button', { name: 'Close', exact: true }).click();await styleEditor.waitFor({ state: 'hidden' }); }
    if (await form.count()) { await form.getByRole('button', { name: 'Close', exact: true }).click();await form.waitFor({ state: 'hidden' }); }
    if (await parent.count()) await closePicker(0);
    await settle();
  };
  const choose = async scope => {
    await close();await select(scope === 'local' ? 'layer-local:fill-local' : 'fill-solid');
    if (scope === 'mixed') await select('layer-local:fill-local', [modifier]);
    const ids = scope === 'local' ? ['layer-local:fill-local'] : scope === 'mixed' ? ['fill-solid', 'layer-local:fill-local'] : ['fill-solid'];
    assertInspectorFillSelection(await page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot()), ids);
    return ids.map(id => id.startsWith('layer-local:') ? `local:${id.slice(12)}` : `document:${id}`);
  };
  const open = async kind => {
    if (!(await parent.count())) await openPicker(0);
    await parent.getByRole('button', { name: 'New style or variable', exact: true }).click();
    await form.waitFor({ state: 'visible' });await settle();assert.equal(await form.count(), 1);
    await form.getByRole('tab', { name: kind === 'style' ? 'Style' : 'Variable', exact: true }).click();await settle();
    assert.equal(await form.getByRole('tab', { name: kind === 'style' ? 'Style' : 'Variable', exact: true }).getAttribute('aria-selected'), 'true');
  };
  const created = (before, kind, name) => eventually(read, current => kind === 'style'
    ? [...current.documents.values()].some(record => !before.documents.has(record.id) && record.styleType === 'FILL' && record.name === name)
    : current.definitions.variables.some(record => !before.definitions.variables.some(old => old.id === record.id) && record.name === name), `${phase}: definition persisted`);
  const submit = async name => {
    await nameField().fill(name);await settle();
    assert.equal(await nameField().evaluate(element => element === document.activeElement), true, 'Metadata Enter requires the actual focused Name input');
    // Creation intentionally removes this focused element. Send the ordinary
    // trusted key through the keyboard and observe the resulting form/state,
    // without a locator-owned navigation wait on an already removed input.
    await page.keyboard.press('Enter');await form.waitFor({ state: 'hidden' });await settle();
  };
  const cycle = async (before, after, label, cleanup = true) => {
    await close();await history(false);await equal(before, `${label}: one Undo restores all consumers and definitions`);
    await history(true);await equal(after, `${label}: one Redo restores all consumers and definitions`);
    if (cleanup) { await history(false);await equal(before, `${label}: cleanup Undo`); }
  };
  try {
    // Each scope gets both definition kinds and its own exact history boundary.
    for (const scope of ['document', 'local', 'mixed']) for (const kind of ['variable', 'style']) {
      phase = `fill-definition-${scope}-${kind}`;const targets = await choose(scope), before = await read();
      await open(kind);const name = `Acceptance ${scope} ${kind}`;
      if (kind === 'style') await field('definition-metadata:description').fill('Complete captured paint stack');
      await submit(name);const after = await created(before, kind, name);
      assertFillDefinitionFootprint(before, after, { targets, kind, name,
        ...(kind === 'style' ? { expectedPaints: (scope === 'document' ? before.documents.get('fill-solid') : before.locals.find(record => record.id === 'fill-local')).fills } : {}) });
      await snapshot(phase);
      if (scope === 'mixed') {
        await close();const timeOrigin = await page.evaluate(() => performance.timeOrigin);
        await page.reload();await settle();assert.notEqual(await page.evaluate(() => performance.timeOrigin), timeOrigin, 'Definition reload must replace the document');
        await equal(after, `${phase}: full persisted records survive actual reload`);await choose(scope);
        const label = kind === 'style' ? '.design-effect-consumed-style-name' : '.design-fill-value-variable';
        assert.equal(await page.locator(`[data-inspector-fill="react"] ${label}`).first().textContent(), name,
          'Reloaded mounted Fill resolves the saved definition, rather than merely retaining storage bytes');
        await snapshot(`${phase}-reloaded`);
      }
      await cycle(before, after, phase);
      checks.push(`${scope} ${kind} creation persists the new definition and exact captured consumers in one complete-record Undo/Redo`);
    }

    phase = 'fill-definition-previous-edit-history';await choose('document');const pristine = await read();
    const opacity = page.locator('[data-inspector-fill-row="fills"][data-inspector-fill-index="0"] [data-inspector-fill-field="opacity"]');
    await opacity.fill('61');await opacity.press('Enter');await settle();
    const previous = await eventually(read, current => current.documents.get('fill-solid').fills[0].opacity === .61, 'Prior numeric edit persists');
    await open('variable');await submit('Acceptance separate history');const afterPrevious = await created(previous, 'variable', 'Acceptance separate history');
    await close();await history(false);await equal(previous, 'Creation Undo preserves prior numeric history');
    await history(false);await equal(pristine, 'Second Undo owns the earlier numeric edit');
    await history(true);await equal(previous, 'First Redo restores numeric entry');await history(true);await equal(afterPrevious, 'Second Redo restores definition entry');
    await snapshot(phase);await history(false);await equal(previous, 'Cleanup definition');await history(false);await equal(pristine, 'Cleanup prior numeric edit');
    checks.push('Definition creation retains a separate history entry after a committed Fill opacity edit');

    phase = 'fill-definition-invalid-and-cancel';await choose('document');const beforeDraft = await read();await open('variable');
    await field('definition-value:color').fill('bad!');await field('definition-value:color').press('Enter');await settle();
    assert.equal(await field('definition-value:color').inputValue(), 'bad!');assert.equal(await field('definition-value:color').getAttribute('aria-invalid'), 'true');
    await nameField().fill('Invalid must not create');await nameField().press('Enter');await settle();
    assert.equal(await form.count(), 1);await equal(beforeDraft, 'Invalid metadata submit preserves complete native state');
    assert.equal(await field('definition-value:color').evaluate(element => element === document.activeElement), true, 'Invalid submit restores the exact invalid control');
    await field('definition-value:color').fill('ABCDEF');await field('definition-value:color').press('Enter');await settle();
    assert.equal(await form.count(), 1, 'Value Enter confirms only the private draft');
    assert.equal(await form.evaluate(element => element === document.activeElement), true, 'Value Enter focuses the definition dialog');
    await equal(beforeDraft, 'Valid value Enter still cannot create a definition');await snapshot(phase);
    await nameField().focus();await nameField().press('Escape');await form.waitFor({ state: 'hidden' });await close();await equal(beforeDraft, 'Escape discards raw private drafts');
    checks.push('Invalid values survive metadata Enter; value Enter stays private and Escape cancels without records or definitions');

    phase = 'fill-definition-ime';await open('variable');observer = await page.evaluateHandle(installFillDefinitionEventObserver);
    try { cdp = await page.context().newCDPSession(page); }
    catch (error) { throw new Error(`Chromium composition protocol unavailable: ${String(error)}`); }
    for (const control of ['definition-value:color', 'definition-metadata:name']) {
      await observer.evaluate(value => value.clear());const input = field(control);await input.fill('ABCDEF');await input.focus();
      await cdp.send('Input.imeSetComposition', { text: '12', selectionStart: 2, selectionEnd: 2, replacementStart: 0, replacementEnd: 6 });
      await input.press('Enter');await settle();assert.equal(await form.count(), 1);await equal(beforeDraft, 'Composing Enter cannot create or write');
      await cdp.send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 });await settle();
      const proof = await observer.evaluate(value => value.read());compositions.push({ control, ...assertFillDefinitionComposition(proof, control), proof });
      // Repair the canceled value through normal input before starting the next control.
      await input.fill('ABCDEF');
    }
    await snapshot(phase);await close();await equal(beforeDraft, 'Canceling a composition draft preserves complete native state');
    await cdp.detach();cdp = null;await observer.evaluate(value => value.dispose());await observer.dispose();observer = null;
    checks.push('Trusted Chromium composition input and composing Enter remain private for value and metadata fields; protocol cancellation is separately qualified');

    phase = 'fill-definition-live-structure';const structuralPhase = phase, structuralTargets = await choose('mixed'), start = await read();await open('style');
    const states = [start];
    const structural = async (action, index, length, suffix) => {
      const control = action === 'add' ? form.getByRole('button', { name: 'Add fill', exact: true }) : row(index).getByRole('button', { name: 'Remove', exact: true });
      await profileFillDefinitionAction({ enabled: profileEnabled && suffix === 'add', page, emitArtifact,
        action: () => measuredAction(`structural-${suffix}`, control, () => clickFillDefinitionControl(page, control)) });
      await settle();assert.equal(await form.count(), 1, 'Own structural write retains the independent definition form');
      const next = await eventually(read, value => value.documents.get('fill-solid').fills.length === length
        && value.locals.find(record => record.id === 'fill-local').fills.length === length, `Live ${action} persisted full mixed stack`);
      assert.equal(next.documents.size, start.documents.size);assert.deepEqual(next.definitions, start.definitions);
      for (const [id, old] of start.documents) if (!structuralTargets.includes(`document:${id}`)) assert.deepEqual(next.documents.get(id), old);
      assert.deepEqual(strip(next.documents.get('fill-solid'), ['fills', 'fillStyleRef', 'fillStyleName']), strip(start.documents.get('fill-solid'), ['fills', 'fillStyleRef', 'fillStyleName']));
      assert.deepEqual(strip(next.locals[0], ['fills', 'fillStyleRef', 'fillStyleName']), strip(start.locals[0], ['fills', 'fillStyleRef', 'fillStyleName']));
      assert.equal(await form.locator('[data-paint-nested-row]').count(), length);states.push(next);await snapshot(`${structuralPhase}-${suffix}`);
    };
    await structural('add', null, 2, 'add');await structural('remove', 1, 1, 'remove');await structural('remove', 0, 0, 'empty');await structural('add', null, 1, 'restored');
    await close();await equal(states.at(-1), 'Cancel retains separately committed Add/Remove actions');
    for (let index = states.length - 2; index >= 0; index--) { await history(false);await equal(states[index], `Structural Undo ${index}`); }
    for (let index = 1; index < states.length; index++) { await history(true);await equal(states[index], `Structural Redo ${index}`); }
    for (let index = states.length - 2; index >= 0; index--) { await history(false);await equal(states[index], `Structural cleanup ${index}`); }
    checks.push('Live Style Add/Remove, including empty and restored mixed stacks, retains its form while each action owns exact complete-record history');

    phase = 'fill-definition-alias';await choose('document');const beforeSeed = await read();await open('variable');
    await submit('Acceptance alias seed');const seedState = await created(beforeSeed, 'variable', 'Acceptance alias seed');
    const seed = assertFillDefinitionFootprint(beforeSeed, seedState, { targets: ['document:fill-solid'], kind: 'variable', name: 'Acceptance alias seed' });
    await close();
    // Native alias libraries deliberately exclude the destination collection.
    // Create a distinct writable destination through the existing manager;
    // retain the initially empty fixture for all earlier creation cases.
    await page.locator('#sidebar-left-rail-variables-trigger').click();
    const variablesManager = page.getByRole('dialog', { name: 'Local variables', exact: true });
    await variablesManager.waitFor({ state: 'visible' });
    await variablesManager.getByRole('button', { name: 'Create collection', exact: true }).click();
    const collectionName = variablesManager.getByRole('textbox', { name: 'Collection name', exact: true });
    await collectionName.waitFor({ state: 'visible' });await page.keyboard.press('Enter');await settle();
    const withDestination = await eventually(read, state => state.definitions.collections.length === seedState.definitions.collections.length + 1,
      'The native manager persists a distinct alias destination collection');
    const destination = assertFillAliasCollectionFootprint(seedState, withDestination);assert.notEqual(destination.id, seed.collectionId);
    await variablesManager.getByRole('button', { name: 'Close variables', exact: true }).click();await variablesManager.waitFor({ state: 'hidden' });
    await select('fill-other');const beforeAlias = await read();await open('variable');
    await form.getByRole('combobox', { name: 'Collection', exact: true }).click();
    await form.getByRole('listbox', { name: 'Collection', exact: true }).getByRole('option', { name: destination.name, exact: true }).click();await settle();
    assert.equal(await form.getByRole('combobox', { name: 'Collection', exact: true }).textContent(), destination.name);
    const aliasOpen = form.locator('.design-style-variable-create-direct > button');
    await measuredAction('alias-custom-open', aliasOpen, () => aliasOpen.click());await custom.waitFor({ state: 'visible' });
    await custom.getByRole('tab', { name: 'Libraries', exact: true }).click();await alias.waitFor({ state: 'visible' });
    const search = alias.getByRole('textbox', { name: 'Search', exact: true });await search.fill('Acceptance alias seed');await settle();
    const result = alias.getByRole('button', { name: 'Acceptance alias seed', exact: true });assert.equal(await result.count(), 1);
    await result.click();await alias.waitFor({ state: 'hidden' });await settle();
    assert.equal(await form.getByRole('button', { name: 'Acceptance alias seed', exact: true }).count(), 1);
    await equal(beforeAlias, 'Alias selection edits only the captured draft');await snapshot(phase);
    await submit('Acceptance alias consumer');const afterAlias = await created(beforeAlias, 'variable', 'Acceptance alias consumer');
    const consumer = assertFillDefinitionFootprint(beforeAlias, afterAlias, { targets: ['document:fill-other'], kind: 'variable', name: 'Acceptance alias consumer' });
    assert.equal(consumer.collectionId, destination.id);assert.notEqual(consumer.collectionId, seed.collectionId);
    assert.ok(consumer.values.every(value => value.value.type === 'VARIABLE_ALIAS' && value.value.id === seed.id));
    await cycle(beforeAlias, afterAlias, phase);await history(false);await equal(seedState, 'The destination collection retains its own earlier Undo');
    await history(false);await equal(beforeSeed, 'Remove seed with its own earlier Undo');
    checks.push('A real manager-created destination enables cross-collection alias Libraries search and selection, with separate seed, collection and alias history');

    phase = 'fill-definition-custom-solid';await choose('document');const beforeCustom = await read();await open('variable');
    const solidOpen = form.locator('.design-style-variable-create-direct > button');
    await measuredAction('solid-custom-open', solidOpen, () => solidOpen.click());await custom.waitFor({ state: 'visible' });
    await custom.locator('[data-paint-editor-field="hex"]').fill('12ABCD');await custom.locator('[data-paint-editor-field="hex"]').press('Enter');await settle();
    await equal(beforeCustom, 'Custom color edits stay inside private creation draft');await snapshot(phase);
    await custom.getByRole('button', { name: 'Close', exact: true }).click();await custom.waitFor({ state: 'hidden' });await settle();
    assert.equal(await field('definition-value:color').inputValue(), '12ABCD');await submit('Acceptance Custom solid');
    const afterCustom = await created(beforeCustom, 'variable', 'Acceptance Custom solid');
    const customVariable = assertFillDefinitionFootprint(beforeCustom, afterCustom, { targets: ['document:fill-solid'], kind: 'variable', name: 'Acceptance Custom solid' });
    assert.ok(customVariable.values.every(value => /18\s*,\s*171\s*,\s*205/.test(value.value.color)), 'Saved variable uses the edited Custom color');
    await cycle(beforeCustom, afterCustom, phase);
    checks.push('Custom solid edits remain private until Create and persist in the new color variable with exact history');

    phase = 'fill-definition-custom-gradient';await close();await select('fill-gradient');const beforeGradient = await read();await open('style');
    await row(0).locator('.design-style-variable-create-paint-swatch').click();await custom.waitFor({ state: 'visible' });
    const second = custom.locator('[data-paint-editor-stop="1"]');
    await second.getByRole('button', { name: 'Solid color hex: 699BE1', exact: true }).click();await stop.waitFor({ state: 'visible' });
    assert.equal(await stop.locator('[data-paint-editor-field="hex"]').inputValue(), '699BE1');
    await stop.locator('[data-paint-editor-field="hex"]').fill('ABCDEF');await stop.locator('[data-paint-editor-field="hex"]').press('Enter');await settle();
    await equal(beforeGradient, 'Nested gradient Custom writes only its private draft');await snapshot(phase);
    await stop.getByRole('button', { name: 'Close', exact: true }).click();await stop.waitFor({ state: 'hidden' });
    await custom.getByRole('button', { name: 'Close', exact: true }).click();await custom.waitFor({ state: 'hidden' });await submit('Acceptance Custom gradient');
    const afterGradient = await created(beforeGradient, 'style', 'Acceptance Custom gradient');
    const style = assertFillDefinitionFootprint(beforeGradient, afterGradient, { targets: ['document:fill-gradient'], kind: 'style', name: 'Acceptance Custom gradient' });
    const originalPaint = beforeGradient.documents.get('fill-gradient').fills[0], paint = style.fills[0];
    assertFillDefinitionGradientStop(originalPaint, paint, 1, 'rgba(171, 205, 239, 1)');await cycle(beforeGradient, afterGradient, phase);
    checks.push('Custom gradient edits the explicitly chosen second stop, preserves the first stop and every other paint field, then saves and restores the full style and consumer');

    phase = 'fill-definition-native-style-edit';const editTargets = await choose('mixed'), beforeEditSeed = await read();
    await open('style');await submit('Acceptance editable local style');
    const editSeed = await created(beforeEditSeed, 'style', 'Acceptance editable local style');
    const editableStyle = assertFillDefinitionFootprint(beforeEditSeed, editSeed, {
      targets: editTargets, kind: 'style', name: 'Acceptance editable local style',
    });
    const editStates = [editSeed];
    const openStyleEditor = async () => {
      await close();
      await page.locator('[data-inspector-fill="react"] [data-inspector-fill-action="open-library"]').click();
      await parent.waitFor({ state: 'visible' });await settle();
      assert.equal(await parent.getByRole('tab', { name: 'Libraries', exact: true }).getAttribute('aria-selected'), 'true');
      await parent.getByRole('textbox', { name: 'Search', exact: true }).fill((await read()).documents.get(editableStyle.id).name);
      await settle();
      const libraryRow = parent.locator('.design-color-picker-library-style-row');
      assert.equal(await libraryRow.count(), 1, 'Exact local style search owns one existing Edit style action');
      await measuredAction('native-style-edit-open', libraryRow.getByRole('button', { name: 'Edit style', exact: true }),
        () => libraryRow.getByRole('button', { name: 'Edit style', exact: true }).click());
      await styleEditor.waitFor({ state: 'visible' });await parent.waitFor({ state: 'hidden' });await settle();
      assert.equal(await styleEditor.count(), 1);assert.equal(await styleEditor.getAttribute('data-paint-nested-local-style'), editableStyle.id);
      assert.equal(await page.evaluate(() => window.FigmigEditorUI.isPaintEditorOpen('fills')), false,
        'Accepted local definition navigation closes the parent React paint lease');
      assert.equal(await form.count(), 0, 'Editing an existing style is distinct from the React creation draft');
      assert.equal(await custom.count(), 0);assert.equal(await stop.count(), 0);
    };
    for (const [editField, value] of [['name', 'Acceptance renamed local style'], ['description', 'Edited through the shared React destination'],
      ['color', 'A14EC8'], ['opacity', '57']]) {
      phase = `fill-definition-native-style-edit-${editField}`;await openStyleEditor();const before = await read();
      const input = styleEditor.locator(['name', 'description'].includes(editField)
        ? `[data-paint-nested-field="style-metadata:${editField}"]`
        : `[data-paint-nested-field="style-paint:0:${editField}"]`);
      await input.fill(value);
      if (editField === 'description') await page.keyboard.press('Tab');else await page.keyboard.press('Enter');
      await settle();
      const after = await eventually(read, next => !isDeepStrictEqual(next, before), `Native ${editField} commits`);
      assertFillStyleEditFootprint(before, after, { styleId: editableStyle.id, targets: editTargets, field: editField, value });
      assertInspectorFillSelection(await page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot()), ['fill-solid', 'layer-local:fill-local']);
      await snapshot(phase);await cycle(before, after, phase, false);editStates.push(after);
    }
    const edited = editStates.at(-1);await openStyleEditor();await equal(edited, 'Close/reopen native Style Edit is read-only');
    assert.equal(await styleEditor.locator('[data-paint-nested-field="style-metadata:name"]').inputValue(), 'Acceptance renamed local style');
    assert.equal(await styleEditor.locator('[data-paint-nested-field="style-metadata:description"]').inputValue(), 'Edited through the shared React destination');
    assert.equal(await styleEditor.locator('[data-paint-nested-field="style-paint:0:color"]').inputValue(), 'A14EC8');
    assert.equal(await styleEditor.locator('[data-paint-nested-field="style-paint:0:opacity"]').inputValue(), '57');
    await close();const styleReloadOrigin = await page.evaluate(() => performance.timeOrigin);await page.reload();await settle();
    assert.notEqual(await page.evaluate(() => performance.timeOrigin), styleReloadOrigin);await equal(edited, 'Native style edits survive a real reload');
    await choose('mixed');await openStyleEditor();await snapshot('fill-definition-native-style-edit-reloaded');
    checks.push('React Libraries Edit style opens the shared React destination, closes the parent picker, and preserves exact mixed consumers through separate metadata/paint Undo/Redo and real reload');

    phase = 'fill-definition-native-style-edit-page-retirement';
    const pagesToggle = page.locator('#pages-section-toggle');
    if (await pagesToggle.getAttribute('aria-expanded') !== 'true') await pagesToggle.click();
    const pageRows = () => page.locator('#page-tabs button.page-button[data-page-id]').evaluateAll(elements => elements.map(element => ({
      id: element.getAttribute('data-page-id'), name: element.querySelector('strong')?.textContent || element.textContent.trim(),
    })));
    const originalPages = await pageRows(), originalPageState = structuredClone((await scene())?.pageState);
    assert.deepEqual(originalPages.map(item => item.id), ['page-1']);
    await page.locator('#add-page-button').click();const pageRename = page.locator('#page-tabs [data-page-rename-input]');
    await pageRename.waitFor({ state: 'visible' });const addedPage = await pageRename.getAttribute('data-page-rename-input');
    assert.match(addedPage, /^local-page-/);await pageRename.press('Escape');await settle();
    assert.equal(await page.locator('#page-tabs [aria-current="page"]').getAttribute('data-page-id'), addedPage);
    await styleEditor.waitFor({ state: 'hidden' });assert.equal(await parent.count(), 0);
    await equal(edited, 'Page retirement cannot mutate captured style or consumers');
    await page.locator('#page-tabs button.page-button[data-page-id="page-1"]').click();await settle();await choose('mixed');
    assert.equal(await styleEditor.count(), 0, 'Returning to the page cannot revive its retired destination');
    await openStyleEditor();await equal(edited, 'A new explicit Edit style action can open the same native definition after retirement');
    await snapshot(phase);await close();
    await page.locator(`#page-tabs button.page-button[data-page-id="${addedPage}"]`).click({ button: 'right' });
    const pageMenu = page.locator('#sidebar-page-context-menu');await pageMenu.waitFor({ state: 'visible' });
    await pageMenu.locator('[data-context-action="delete-page"]').click();await settle();
    assert.deepEqual(await pageRows(), originalPages);await equal(edited, 'Deleting the empty temporary page preserves all definition and consumer records');
    // Retire the two page operations through their own history entries before
    // checking the earlier exact style history; no storage/debug reset is used.
    await history(false);assert.equal((await pageRows()).some(item => item.id === addedPage), true);
    await history(false);assert.deepEqual(await pageRows(), originalPages);
    assert.deepEqual((await scene())?.pageState, originalPageState, 'Page cleanup restores complete persisted page state');
    await equal(edited, 'Page history cleanup retains every prior style edit');
    for (let index = editStates.length - 2; index >= 0; index--) { await history(false);await equal(editStates[index], `Reloaded native style cleanup Undo ${index}`); }
    await history(false);await equal(beforeEditSeed, 'Final cleanup removes only the separately created local style');
    await choose('document');
    checks.push('Actual Add page retires the native Style destination; return requires a new Edit action, and empty-page deletion plus exact history cleanup restores the original fixture');
    return { checkpoints, compositions, actionTimings, limits: [...INSPECTOR_FILL_DEFINITION_LIMITS] };
  } catch (error) {
    const failedPhase = phase;
    try { await snapshot('fill-definition-failure'); } catch {}
    throw new Error(`[${failedPhase}] ${String(error?.stack || error).slice(0, 6500)}`, { cause: error });
  } finally {
    const cleanupErrors = [];
    const cleanup = async action => { try { await action(); } catch (error) { cleanupErrors.push(String(error).slice(0, 1000)); } };
    if (cdp) { await cleanup(() => cdp.send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 }));await cleanup(() => cdp.detach()); }
    if (observer) { await cleanup(() => observer.evaluate(value => value.dispose()));await cleanup(() => observer.dispose()); }
    if (emitArtifact) await emitArtifact('fill-definition-acceptance.json', { checkpoints, compositions, actionTimings,
      timingEnabled, profileEnabled,
      ...(profileEnabled ? { profileLimit: 'CPU profiling covers first structural Add only and can add overhead; other actions remain unprofiled. Event/RAF observations do not measure actual presentation latency.' } : {}),
      limits: [...INSPECTOR_FILL_DEFINITION_LIMITS], cleanupErrors });
    assert.deepEqual(cleanupErrors, [], 'Definition protocol observer cleanup must complete');
  }
}
