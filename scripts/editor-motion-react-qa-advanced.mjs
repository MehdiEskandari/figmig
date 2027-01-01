import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { motionNodeBaseValue } from '../apps/viewer_app/viewer-app/motion-timeline-domain.js';

const clone = value => structuredClone(value);
const cursor = scene => ({ undo: scene?.historyState?.undo || [], redo: scene?.historyState?.redo || [] });
const motion = scene => ({ keyframes: scene?.motionKeyframes || {}, values: scene?.motionValuesByNode || {} });

/** Additional mounted gestures for the same private loader fixture. Helpers
 * are the root QA's exact native-storage/materializer/history/UI closures; no
 * replacement command, native state, sampler, ACK or write result is injected.
 * Call after the base cold reload, before its final warnings/assertion/artifact.
 */
export async function checkMotionTimelineReactAdvancedQa({ page, fixture, checks, shot, emitArtifact, helpers }) {
  for (const name of ['state', 'saved', 'records', 'settle', 'eventually', 'capture', 'select', 'enterMotion', 'history', 'author']) {
    assert.equal(typeof helpers?.[name], 'function', `Advanced Motion QA requires root helper ${name}`);
  }
  assert.equal(typeof shot, 'function');assert.equal(typeof emitArtifact, 'function');
  const { state, saved, records, settle, eventually, capture, select, enterMotion, history, author } = helpers;
  const observations = [];
  const qualifications = [
    'Private mounted Chromium fixture; no backend/live collaboration, OS IME, performance, realtime, Figma parity or launch claim.',
    'Composition, late DOM input and pointercancel are declared DOM lifecycle events. They do not prove every operating-system input method or physical cancellation device.',
    'Canonical advanced base values are read from the complete materialized document through the shipped pure Motion domain reader, never an Inspector/preview node. The two-keyframe sampled case copies that complete existing value; unequal-endpoint structured interpolation remains a separate domain contract.',
    'Root author/capture helpers retain complete materialized documents, persisted Page schema, locals, raw scene and native history. Motion comparisons keep complete keyframe/value roots; no timestamp, allocation ID or unknown record field is stripped here.',
    'Seek proves the live playhead/scrubber result and gesture cleanup, not cold-reload playhead retention. Seek/zoom do not immediately persist or add history; later real authoring and cold reload prove the declared persisted zoom preference.',
    'Selection/history retirement covers the declared direct-node and Beta-layer routes. Actor/access ABA, every page/tab/local-tool/realtime ingress and arbitrary imported track permutations are not a mounted claim here.',
  ];
  let phase = 'advanced-bootstrap', failure = null;
  const inspector = page.locator('#editor-inspector-motion-root [data-motion-inspector="react"]');
  const field = property => inspector.locator(`[data-motion-field="${property}"]`);
  const diamond = property => inspector.locator(`[data-motion-keyframe="${property}"]`);
  const timeline = page.locator('#motion-timeline');
  const current = timeline.locator('[data-motion-current]');
  const seek = timeline.locator('[data-motion-scrubber]');
  const zoom = timeline.locator('[data-motion-zoom]');
  const layer = id => page.locator(`#sidebar-panel .layer-row[data-node-id="${id}"] .layer-name`);
  const time = async value => { await current.fill(String(value));await current.press('Enter');await settle();assert.equal(await current.inputValue(), String(value)); };
  const record = (value, id) => value.documents.find(node => node.id === id);
  const unchanged = async (name, action) => {
    phase = name;const beforeRecords = await records(), beforeScene = await saved();
    await action();await settle();
    assert.deepEqual(await records(), beforeRecords, `${name}: complete records`);
    assert.deepEqual(motion(await saved()), motion(beforeScene), `${name}: complete persisted Motion`);
    assert.deepEqual(cursor(await saved()), cursor(beforeScene), `${name}: complete native history`);
    await capture(name);checks.push(name);
  };
  const authored = async (name, action, edit, count = 1) => {
    phase = name;const result = await author(name, action, edit, count);
    observations.push({ name, historyBefore: cursor(result.before).undo.length, historyAfter: cursor(result.after).undo.length,
      expectedMotion: result.expected });checks.push(name);return result;
  };
  const lateInput = async (element, value) => element.evaluate((input, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: value }));
  }, value);
  const compose = async (element, value) => element.evaluate((input, value) => {
    input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, composed: true, data: '' }));
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertCompositionText', data: value, isComposing: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, composed: true, cancelable: true, key: 'Enter', code: 'Enter', keyCode: 229, isComposing: true }));
  }, value);
  const endComposition = async (element, value) => element.evaluate((input, value) => {
    input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, composed: true, data: value }));
  }, value);
  const visiblePointer = async (range, fraction, isSeek = false) => {
    const bounds = await range.boundingBox(), viewport = page.viewportSize();
    assert.ok(bounds && viewport && bounds.width > 0 && bounds.height > 0, 'Mounted range has finite visible bounds');
    let left = Math.max(0, bounds.x + 6), right = Math.min(viewport.width - 1, bounds.x + bounds.width - 6);
    let y = bounds.y + bounds.height / 2;
    if (isSeek) {
      const stage = await timeline.locator('.motion-timeline-stage').boundingBox();assert.ok(stage);
      left = Math.max(left, stage.x + 24);right = Math.min(right, stage.x + stage.width - 8);
      y = Math.min(bounds.y + bounds.height - 12, Math.max(bounds.y + 64, bounds.y + bounds.height / 2));
    }
    assert.ok(right > left && y > 0 && y < viewport.height, 'Physical pointer lies inside visible range carrier');
    return { x: left + (right - left) * fraction, y };
  };
  const rangeRead = async () => ({ current: await current.inputValue(), seek: await seek.inputValue(), zoom: await zoom.inputValue(),
    stageWidth: await timeline.locator('.motion-timeline-stage-content').evaluate(element => element.style.width) });
  const pointerRange = async (range, name, isSeek) => unchanged(name, async () => {
    const before = await rangeRead(), from = await visiblePointer(range, .25, isSeek), to = await visiblePointer(range, .65, isSeek);
    await page.mouse.move(from.x, from.y);await page.mouse.down();
    try { await page.mouse.move(to.x, to.y, { steps: 6 }); } finally { await page.mouse.up(); }
    await settle();const after = await rangeRead();
    if (isSeek) { assert.notEqual(after.current, before.current);assert.equal(after.seek, after.current);assert.ok(Number(after.current) > 0); }
    else { assert.notEqual(after.zoom, before.zoom);assert.equal(after.stageWidth, `calc(${Number(after.zoom)}% - 19px)`); }
    const held = await range.elementHandle();assert.ok(held);
    try {
      await lateInput(held, isSeek ? '1' : '25');await settle();const late = await rangeRead();
      assert.equal(late.current, after.current, 'Released pointer cannot seek through a late unleased input');
      assert.equal(late.stageWidth, after.stageWidth, 'Released pointer cannot zoom through a late unleased input');
      observations.push({ name, before, after, late, points: { from, to } });
      await range.press('Home');
    } finally { await held.dispose(); }
  });
  const cancelledRange = async (range, name, isSeek) => unchanged(name, async () => {
    const from = await visiblePointer(range, .25, isSeek), to = await visiblePointer(range, .55, isSeek);
    await range.evaluate(element => element.addEventListener('pointerdown', event => {
      window.__motionAdvancedQaPointerId = event.pointerId;
    }, { once: true, capture: true }));
    await page.mouse.move(from.x, from.y);await page.mouse.down();
    const held = await range.elementHandle();assert.ok(held);
    try {
      await page.mouse.move(to.x, to.y, { steps: 5 });await settle();const observed = await rangeRead();
      const pointerId = await page.evaluate(() => window.__motionAdvancedQaPointerId);assert.ok(Number.isFinite(pointerId));
      await held.evaluate((input, pointerId) => input.dispatchEvent(new PointerEvent('pointercancel', {
        bubbles: true, composed: true, pointerId, button: 0, buttons: 0,
      })), pointerId);
      await page.mouse.up();await lateInput(held, isSeek ? '3' : '30');await settle();
      const late = await rangeRead();assert.equal(late.current, observed.current);assert.equal(late.stageWidth, observed.stageWidth);
      observations.push({ name, pointerId, observed, late, points: { from, to } });await range.press('Home');
    } finally { await page.mouse.up();await held.dispose(); }
  });

  try {
    await select('qa-direct');await enterMotion();
    if (await timeline.locator('[data-motion-auto]').isChecked()) await timeline.locator('[data-motion-auto]').uncheck();
    assert.equal(await timeline.locator('[data-motion-play]').getAttribute('aria-label'), 'Play', 'Advanced authoring starts with native playback paused');
    await time(400);
    const canonical = record(await records(), 'qa-direct');assert.ok(canonical && fixture.nodes.some(node => node.id === canonical.id));
    const expectedAdvanced = Object.fromEntries(['fill', 'strokePaint', 'strokeWeight', 'dropShadow'].map(property => [property, motionNodeBaseValue(canonical, property)]));
    assert.ok(expectedAdvanced.fill && typeof expectedAdvanced.fill === 'object');
    assert.ok(expectedAdvanced.strokePaint && typeof expectedAdvanced.strokePaint === 'object', 'Pre-bootstrap fixture must include complete canonical stroke paint');
    assert.ok(expectedAdvanced.dropShadow && typeof expectedAdvanced.dropShadow === 'object', 'Pre-bootstrap fixture must include a complete canonical drop shadow');
    assert.equal(expectedAdvanced.strokeWeight, 2.75);
    observations.push({ name: 'advanced-canonical-inputs', canonicalNode: canonical, expectedAdvanced });
    for (const property of Object.keys(expectedAdvanced)) {
      assert.equal(motion(await saved()).keyframes['qa-direct']?.[property]?.length || 0, 0, `Base QA leaves ${property} authoring untouched`);
      await authored(`motion-advanced-${property}-canonical`, () => diamond(property).click(), next => {
        next.keyframes['qa-direct'] ||= {};next.values['qa-direct'] ||= {};
        next.keyframes['qa-direct'][property] = [{ time: 400, value: clone(expectedAdvanced[property]) }];
        next.values['qa-direct'][property] = clone(expectedAdvanced[property]);
      });
      assert.match(await diamond(property).getAttribute('class'), /\bis-active\b/);
    }
    await time(650);let lastAdvanced;
    for (const property of Object.keys(expectedAdvanced)) {
      lastAdvanced = await authored(`motion-advanced-${property}-sampled`, () => diamond(property).click(), next => {
        next.keyframes['qa-direct'][property].push({ time: 650, value: clone(expectedAdvanced[property]) });
        next.values['qa-direct'][property] = clone(expectedAdvanced[property]);
      });
    }
    phase = 'motion-advanced-full-undo';await history(false);
    await eventually(saved, scene => isDeepStrictEqual(motion(scene), lastAdvanced.beforeMotion), 'Advanced full Motion Undo');
    assert.deepEqual(await records(), lastAdvanced.beforeRecords);assert.equal(cursor(await saved()).undo.length, cursor(lastAdvanced.before).undo.length);
    await capture(phase);checks.push(phase);
    phase = 'motion-advanced-full-redo';await history(true);
    await eventually(saved, scene => isDeepStrictEqual(motion(scene), lastAdvanced.expected), 'Advanced full Motion Redo');
    assert.deepEqual(await records(), lastAdvanced.beforeRecords);assert.equal(cursor(await saved()).undo.length, cursor(lastAdvanced.after).undo.length);
    await capture(phase);checks.push(phase);

    await unchanged('motion-seek-keyboard-cleanup', async () => {
      await seek.focus();await seek.press('Home');assert.equal(await current.inputValue(), '0');
      await seek.press('ArrowRight');assert.equal(await current.inputValue(), '1');await seek.press('End');
      assert.equal(await current.inputValue(), '1800');const held = await seek.elementHandle();assert.ok(held);
      try { await lateInput(held, '2');await settle();assert.equal(await current.inputValue(), '1800'); } finally { await held.dispose(); }
      await seek.press('Home');
    });
    await unchanged('motion-zoom-keyboard-cleanup', async () => {
      await zoom.focus();await zoom.press('Home');assert.equal(await zoom.inputValue(), '25');
      await zoom.press('ArrowRight');assert.equal(await zoom.inputValue(), '30');await zoom.press('End');
      assert.equal(await zoom.inputValue(), '400');const width = await timeline.locator('.motion-timeline-stage-content').evaluate(element => element.style.width);
      const held = await zoom.elementHandle();assert.ok(held);
      try { await lateInput(held, '25');await settle();assert.equal(await timeline.locator('.motion-timeline-stage-content').evaluate(element => element.style.width), width); }
      finally { await held.dispose(); }
      await zoom.press('Home');for (let index = 0; index < 15; index++) await zoom.press('ArrowRight');assert.equal(await zoom.inputValue(), '100');
    });
    await pointerRange(seek, 'motion-seek-pointer-cleanup', true);
    await pointerRange(zoom, 'motion-zoom-pointer-cleanup', false);
    await cancelledRange(seek, 'motion-seek-pointercancel-cleanup', true);
    await cancelledRange(zoom, 'motion-zoom-pointercancel-cleanup', false);
    await zoom.press('Home');for (let index = 0; index < 15; index++) await zoom.press('ArrowRight');assert.equal(await zoom.inputValue(), '100');
    await time(850);

    const addOriginal = await authored('motion-add-original-input-string', async () => { await field('x').fill(' 7e1 ');await inspector.locator('[data-motion-add-animation]').click(); }, next => {
      // Actual native numeric parser removes the e, while explicit keyframing
      // preserves the initiating DOM string. Preserve both authored entries.
      next.values['qa-direct'].x = ' 7e1 ';
      next.keyframes['qa-direct'].x.push({ time: 850, value: ' 7e1 ' });
    }, 2);
    assert.equal(cursor(addOriginal.after).undo.at(-1)?.metadata?.motionValuesByNode?.['qa-direct']?.x, 71,
      'Second native history entry captures the separately accepted numeric blur value before exact-string keyframing');

    const heldOwnedComposition = await field('x').elementHandle();assert.ok(heldOwnedComposition);
    try {
      await authored('motion-composition-owned-diamond-queued', async () => {
        const before = await saved();await field('x').focus();await compose(heldOwnedComposition, '81.375');
        await diamond('x').click();await settle();
        assert.deepEqual(motion(await saved()), motion(before));assert.deepEqual(cursor(await saved()), cursor(before));
        assert.equal((await state()).selectedId, 'qa-direct');
        assert.equal(await heldOwnedComposition.evaluate(element => element === document.activeElement), true, 'Prevented command click retains the composing field');
        await endComposition(heldOwnedComposition, '81.375');
      }, next => {
        next.values['qa-direct'].x = '81.375';
        next.keyframes['qa-direct'].x = next.keyframes['qa-direct'].x.map(frame => frame.time === 850 ? { time: 850, value: '81.375' } : frame);
      }, 2);
      await field('x').press('Escape');
    } finally { await heldOwnedComposition.dispose(); }

    await select('qa-beta-child');await select('qa-direct');
    const heldComposition = await field('y').elementHandle();assert.ok(heldComposition);
    try {
      await authored('motion-composition-outside-click-suppression', async () => {
        const before = await saved(), beforeRecords = await records();await field('y').focus();await compose(heldComposition, '23.375');
        await layer('qa-beta-child').click();await settle();assert.equal((await state()).selectedId, 'qa-direct', 'Subsequent click cannot escape the prevented composition pointer');
        assert.deepEqual(motion(await saved()), motion(before));assert.deepEqual(cursor(await saved()), cursor(before));assert.deepEqual(await records(), beforeRecords);
        assert.equal(await heldComposition.evaluate(element => element === document.activeElement), true);
        await endComposition(heldComposition, '23.375');
      }, next => { next.values['qa-direct'].y = 23.375; });
      const committed = await saved();await endComposition(heldComposition, 'Late');
      await settle();assert.deepEqual(motion(await saved()), motion(committed));assert.deepEqual(cursor(await saved()), cursor(committed));
    } finally { await heldComposition.dispose(); }

    const heldSelection = await field('width').elementHandle();assert.ok(heldSelection);let selectionCommit;
    try {
      selectionCommit = await authored('motion-selection-retired-field', async () => {
        await field('width').fill('222.125');await layer('qa-beta-child').click();await settle();
        assert.equal((await state()).selectedId, 'qa-beta-child');
        const committed = await saved();await lateInput(heldSelection, '999.5');await heldSelection.evaluate(element => element.dispatchEvent(new FocusEvent('focusout', { bubbles: true, composed: true })));
        await settle();assert.deepEqual(motion(await saved()), motion(committed));assert.deepEqual(cursor(await saved()), cursor(committed));
        assert.equal(motion(await saved()).values['qa-beta-child'], undefined, 'Late field callback cannot adopt same DOM input for the new target');
        await select('qa-direct');
      }, next => { next.values['qa-direct'].width = 222.125; });
    } finally { await heldSelection.dispose(); }

    phase = 'motion-history-retires-composition';const heldHistory = await field('height').elementHandle();assert.ok(heldHistory);
    try {
      await field('height').focus();await compose(heldHistory, '909.25');await history(false);
      await eventually(saved, scene => isDeepStrictEqual(motion(scene), selectionCommit.beforeMotion), 'Native history retires the uncommitted composing field');
      assert.deepEqual(await records(), selectionCommit.beforeRecords);const undone = await saved();
      assert.equal(cursor(undone).undo.length, cursor(selectionCommit.before).undo.length);
      await endComposition(heldHistory, '909.25');await lateInput(heldHistory, '777.5');
      await heldHistory.evaluate(element => element.dispatchEvent(new FocusEvent('focusout', { bubbles: true, composed: true })));
      await settle();assert.deepEqual(motion(await saved()), motion(undone));assert.deepEqual(cursor(await saved()), cursor(undone));
      await capture(phase);checks.push(phase);
    } finally { await heldHistory.dispose(); }
    phase = 'motion-history-retired-composition-redo';await history(true);
    await eventually(saved, scene => isDeepStrictEqual(motion(scene), selectionCommit.expected), 'Full Redo after composition retirement');
    assert.deepEqual(await records(), selectionCommit.beforeRecords);assert.equal(cursor(await saved()).undo.length, cursor(selectionCommit.after).undo.length);
    await capture(phase);checks.push(phase);

    phase = 'motion-advanced-cold-reload';const beforeReload = await saved(), beforeRecords = await records();
    await page.reload();await settle();await select('qa-direct');await enterMotion();
    assert.deepEqual(motion(await saved()), motion(beforeReload));assert.deepEqual(cursor(await saved()), cursor(beforeReload));assert.deepEqual(await records(), beforeRecords);
    assert.equal(await timeline.locator('[data-motion-auto]').isChecked(), false);
    assert.equal(await zoom.inputValue(), '100');await capture(phase);checks.push(phase);
  } catch (error) { failure = String(error?.stack || error);throw error; }
  finally { await emitArtifact('motion-advanced-outcomes.json', JSON.stringify({ phase, failure, qualifications, observations }, null, 2) + '\n'); }
}
