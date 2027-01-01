import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { PROTOTYPE_QA_NAME, PROTOTYPE_QA_MANIFEST, materializePrototypeReactQaRecords } from './editor-prototype-react-qa-fixture.mjs';
import { checkMotionTimelineReactAdvancedQa } from './editor-motion-react-qa-advanced.mjs';

const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
const cursor = scene => ({ undo: scene?.historyState?.undo || [], redo: scene?.historyState?.redo || [] });
const motion = scene => ({ keyframes: scene?.motionKeyframes || {}, values: scene?.motionValuesByNode || {} });

/** Actual mounted React controls and native loader/selection/history routes.
 * Runtime APIs are observations only; no command, sampler, ACK or source stub. */
export async function checkMotionTimelineReactQa({ page, fixture, checks, shot, emitArtifact }) {
  const outcomes = [], warnings = [];
  let phase = 'bootstrap', failure = null;
  const qualifications = [
    'Private Chromium fixture; no backend, live collaborative actor, OS IME, arbitrary import, latency, Figma parity or launch acceptance claim.',
    'DOM composition events exercise the installed lifecycle, not every operating-system input method.',
    'Complete materialized records and raw persisted scenes/history are retained. Clocks and transport tokens are not stripped; screenshots require a separate literal comparison.',
    'Native Motion preference and playhead controls do not add immediate history/persistence; their durable values are checked after a subsequent actual authoring commit.',
  ];
  const inspector = page.locator('#editor-inspector-motion-root [data-motion-inspector="react"]');
  const field = key => inspector.locator(`[data-motion-field="${key}"]`);
  const diamond = key => inspector.locator(`[data-motion-keyframe="${key}"]`);
  const timeline = page.locator('#motion-timeline');
  const current = timeline.locator('[data-motion-current]');
  const duration = timeline.locator('[data-motion-duration]');
  const layer = id => page.locator(`#sidebar-panel .layer-row[data-node-id="${id}"]`);
  const state = () => page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot());
  const saved = () => page.evaluate(({ key, name }) => [localStorage, sessionStorage].map(storage => {
    try { return JSON.parse(storage.getItem(key)); } catch { return null; }
  }).filter(scene => scene?.fileName === name).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null,
  { key: `figma-viewer:local-scene:${new URL(PROTOTYPE_QA_MANIFEST, page.url()).href}`, name: PROTOTYPE_QA_NAME });
  const records = async () => materializePrototypeReactQaRecords(fixture, await saved());
  const settle = async () => {
    await page.waitForFunction(() => {
      if (document.body.classList.contains('viewer-loading-error')) throw Error(document.getElementById('viewer-loading-error')?.textContent);
      return document.body.classList.contains('viewer-ready') && window.FigmaViewerRuntime
        && document.getElementById('viewport')?.getAttribute('aria-busy') !== 'true';
    }, null, { timeout: 45000 });
    await page.evaluate(async () => { await document.fonts.ready;await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
  };
  const eventually = async (read, accept, label) => {
    const deadline = Date.now() + 15000;let value;
    do { value = await read();if (accept(value)) return value;await page.waitForTimeout(50); } while (Date.now() < deadline);
    assert.fail(`${label}: ${JSON.stringify(value).slice(0, 14000)}`);
  };
  const capture = async name => {
    phase = name;await settle();
    outcomes.push({ name, records: await records(), rawScene: await saved(), state: await state(),
      dom: await page.evaluate(() => ({ focus: document.activeElement?.outerHTML || null,
        timeline: document.getElementById('motion-timeline')?.outerHTML,
        inspector: document.getElementById('editor-inspector-motion-root')?.outerHTML,
        engines: [...document.querySelectorAll('[data-engine-runtime]')].map(element => ({ id: element.id, runtime: element.dataset.engineRuntime })) })) });
    await shot(name);
  };
  const select = async id => {
    const ancestors = [];let node = fixture.nodes.find(record => record.id === id);
    while (node?.parentId && fixture.nodes.some(record => record.id === node.parentId)) {
      ancestors.unshift(node.parentId);node = fixture.nodes.find(record => record.id === node.parentId);
    }
    for (const id of ancestors) {
      const row = layer(id);
      if (await row.getAttribute('aria-expanded') !== 'true' && await row.locator('[data-toggle-id]').count()) await row.locator('[data-toggle-id]').click();
    }
    await layer(id).locator('.layer-name').click();await settle();assert.equal((await state()).selectedId, id);
  };
  const enterMotion = async () => {
    if ((await state()).activeToolbarMode !== 'motion') await page.locator('[data-toolbar-mode-option="motion"]').locator('..').click();
    await inspector.waitFor({ state: 'visible' });await settle();
  };
  const history = async redo => {
    await page.locator('.viewer-canvas-focus-target[role="application"]').focus();
    await page.keyboard.press(`${modifier}+${redo ? 'Shift+' : ''}z`);await settle();
  };
  const author = async (name, action, expectedEdit, count = 1) => {
    phase = name;
    const before = await saved(), beforeMotion = motion(before), expected = structuredClone(beforeMotion), beforeRecords = await records();
    expectedEdit(expected);await action();await settle();
    const after = await eventually(saved, scene => isDeepStrictEqual(motion(scene), expected), `${name}: native Motion result`);
    assert.deepEqual(await records(), beforeRecords, `${name}: complete records preserved`);
    assert.equal(cursor(after).undo.length, cursor(before).undo.length + count, `${name}: exact native history count`);
    await capture(name);
    return { before, after, beforeMotion, expected, beforeRecords };
  };
  const numeric = async (name, property, text, value) => author(name, async () => { await field(property).fill(text);await field(property).press('Enter'); }, next => {
    next.values['qa-direct'] ||= {};next.values['qa-direct'][property] = value;
  });
  const onConsole = message => { if (message.type() === 'warning' && /motion.*fail/i.test(message.text())) warnings.push(message.text()); };
  page.on('console', onConsole);
  try {
    await settle();await select('qa-direct');await enterMotion();
    assert.equal(await timeline.getAttribute('data-motion-react-owner'), 'timeline');
    assert.equal(await page.locator('#editor-inspector-motion-root').getAttribute('data-motion-react-owner'), 'inspector');
    assert.equal(await page.locator('[data-motion-inspector-node]').count(), 1);
    assert.equal(await inspector.locator('[data-motion-field]').count(), 9);
    assert.equal(await inspector.locator('[data-motion-keyframe]').count(), 13);
    assert.equal(await timeline.locator(':scope > .motion-timeline-controls').count(), 1, 'Timeline Fragment keeps direct CSS-grid children');
    assert.deepEqual(await timeline.locator(':scope > div').evaluateAll(elements => elements.map(element => element.className)),
      ['motion-timeline-controls', 'motion-timeline-track-list', 'motion-timeline-stage', 'motion-timeline-zoom']);
    await capture('motion-react-owners');checks.push('retained Atomic Timeline and complete Inspector with exact grid children');

    if (await timeline.locator('[data-motion-auto]').isChecked()) await timeline.locator('[data-motion-auto]').uncheck();
    const first = await numeric('motion-x-enter', 'x', '43.75px', 43.75);
    await history(false);assert.deepEqual(motion(await saved()), first.beforeMotion, 'Full Motion Undo');
    assert.deepEqual(await records(), first.beforeRecords);
    await capture('motion-x-undo');await history(true);
    assert.deepEqual(motion(await saved()), first.expected, 'Full Motion Redo');await capture('motion-x-redo');
    checks.push('numeric one native commit, full Motion Undo/Redo and unchanged complete document records');

    for (const [property, text, value] of [['y', '-12.5', -12.5], ['scaleX', '125%', 125], ['scaleY', '90%', 90],
      ['rotation', '15.25°', 15.25], ['width', '143.5', 143.5], ['height', '88.25', 88.25],
      ['opacity', '64.5%', 64.5], ['cornerRadius', '8.75', 8.75]]) await numeric(`motion-${property}-enter`, property, text, value);
    checks.push('all nine installed numeric authoring controls preserve native parser and values');

    await current.fill('250');await current.press('Enter');assert.equal(await current.inputValue(), '250');
    const explicit = await author('motion-explicit-x-keyframe', () => diamond('x').click(), next => {
      next.keyframes['qa-direct'] ||= {};next.keyframes['qa-direct'].x = [{ time: 250, value: '43.75' }];
      next.values['qa-direct'].x = '43.75';
    });
    assert.equal(await diamond('x').evaluate(element => element.classList.contains('is-active')), true);
    assert.equal(await timeline.locator('.motion-timeline-track-row').count(), 1);
    assert.equal(await timeline.locator('.motion-timeline-markers > *').count(), 1);
    checks.push('explicit string keyframe, active diamond, native track and marker projection');

    await author('motion-dirty-diamond-successor', async () => { await field('x').fill(' 6e1 ');await diamond('x').click(); }, next => {
      next.values['qa-direct'].x = ' 6e1 ';next.keyframes['qa-direct'].x = [{ time: 250, value: ' 6e1 ' }];
    }, 2);
    checks.push('dirty numeric blur then diamond preserves original string and two actual history steps');

    const beforeEscape = await saved();await field('y').fill('999');await field('y').press('Escape');await settle();
    assert.deepEqual(motion(await saved()), motion(beforeEscape));assert.deepEqual(cursor(await saved()), cursor(beforeEscape));
    await capture('motion-field-escape');checks.push('Escape discards numeric UI draft without native history');

    await author('motion-composition-terminal', async () => {
      await field('y').focus();await field('y').dispatchEvent('compositionstart', { data: '' });await field('y').fill('32.125');
      await field('y').dispatchEvent('keydown', { key: 'Enter', code: 'Enter', isComposing: true, keyCode: 229 });
      await field('y').evaluate(element => element.blur());
      await field('y').dispatchEvent('compositionend', { data: '32.125' });
      await field('y').dispatchEvent('focusout', { bubbles: true });
    }, next => { next.values['qa-direct'].y = 32.125; });
    checks.push('declared IME keeps pending blur and commits once after composition ends');

    await duration.fill('1800');await duration.press('Enter');assert.equal(await duration.inputValue(), '1800');
    await timeline.locator('[data-motion-loop]').click();assert.equal(await timeline.locator('[data-motion-loop]').getAttribute('aria-pressed'), 'true');
    await timeline.locator('[data-motion-auto]').check();
    await author('motion-auto-value-keyframe', async () => { await field('rotation').fill('22.5');await field('rotation').press('Enter'); }, next => {
      next.values['qa-direct'].rotation = 22.5;next.keyframes['qa-direct'].rotation = [{ time: 250, value: 22.5 }];
    });
    const durable = await saved();assert.equal(durable.motionDurationMs, 1800);assert.equal(durable.motionLoop, true);assert.equal(durable.motionAutoKeyframe, true);
    checks.push('live duration, loop, auto and actual auto-keyframe commit/persistence');

    const beforePlayback = await saved();await timeline.locator('[data-motion-play]').click();
    await eventually(() => current.inputValue(), value => Number(value) > 250, 'Native RAF playback advances current time');
    await field('width').focus();await field('width').fill('171.125');
    await field('width').evaluate(element => { window.__motionQaRetainedField = element;element.setSelectionRange(2, 5); });
    await page.waitForTimeout(180);
    assert.equal(await field('width').evaluate(element => window.__motionQaRetainedField === element && document.activeElement === element
      && element.value === '171.125' && element.selectionStart === 2 && element.selectionEnd === 5), true, 'Native playback keeps the same draft input/caret');
    await field('width').press('Escape');await timeline.locator('[data-motion-play]').click();
    assert.equal(await timeline.locator('[data-motion-play]').getAttribute('aria-label'), 'Play');
    assert.deepEqual(motion(await saved()), motion(beforePlayback));assert.deepEqual(cursor(await saved()), cursor(beforePlayback));
    await current.fill('250');await current.press('Enter');
    assert.equal(Number(await current.inputValue()), 250, 'Pin the stopped native clock through the actual UI for source/release captures');
    await capture('motion-playback-retained-draft');checks.push('native clock playback and stable React draft/caret without record/history writes');

    await select('qa-beta-child');assert.equal(await inspector.getAttribute('data-motion-inspector-node'), 'qa-beta-child');
    await select('qa-locked');
    assert.equal(await inspector.locator('[data-motion-field]:disabled').count(), 9);
    assert.equal(await inspector.locator('[data-motion-keyframe]:disabled').count(), 13);
    assert.equal(await timeline.locator('[data-motion-play]').isDisabled(), false, 'Locked selection keeps global transport');
    await capture('motion-locked-transport');checks.push('actual selection replacement and locked authoring denial with global transport');

    await timeline.locator('[data-motion-collapse]').click();await settle();assert.equal((await state()).activeToolbarMode, 'design');
    assert.equal(await timeline.isVisible(), false);assert.equal(await inspector.count(), 0);await capture('motion-collapse-design');
    await select('qa-direct');await enterMotion();await capture('motion-reopen-retained-hosts');
    checks.push('Collapse retires UI lease and returns to native Design; retained hosts reopen');

    const beforeReload = await saved(), reloadRecords = await records();await page.reload();await settle();await select('qa-direct');await enterMotion();
    assert.deepEqual(motion(await saved()), motion(beforeReload));assert.deepEqual(cursor(await saved()), cursor(beforeReload));
    assert.deepEqual(await records(), reloadRecords);assert.equal(await duration.inputValue(), '1800');
    await capture('motion-cold-reload');checks.push('cold reload restores complete Motion, records, history and native preference values');
    await checkMotionTimelineReactAdvancedQa({ page, fixture, checks, shot, emitArtifact,
      helpers: { state, saved, records, settle, eventually, capture, select, enterMotion, history, author } });
    assert.deepEqual(warnings, []);
  } catch (error) { failure = String(error?.stack || error);throw error; }
  finally { page.off('console', onConsole);await emitArtifact('motion-outcomes.json', JSON.stringify({ phase, failure, qualifications, warnings, outcomes }, null, 2) + '\n'); }
}
