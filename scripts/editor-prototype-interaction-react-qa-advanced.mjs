import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { PROTOTYPE_QA_NAME, PROTOTYPE_QA_MANIFEST, prototypeReactQaUrl,
  materializePrototypeReactQaRecords } from './editor-prototype-react-qa-fixture.mjs';
import { INTERACTION_QA_IDS as ids } from './editor-prototype-interaction-react-qa-fixture.mjs';

const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
const clone = value => structuredClone(value);
const cursor = scene => ({ undo: scene?.historyState?.undo || [], redo: scene?.historyState?.redo || [] });
const node = (records, id = ids.source) => records.documents.find(record => record.id === id);
const interaction = (records, id, source = ids.source) => node(records, source).prototypeInteractions.find(record => record.id === id);
const edit = (before, update) => { const next = clone(before); update(next); return next; };
const actionEdit = (id, update, source = ids.source) => before => edit(before, next => update(interaction(next, id, source).actions, next));

/** Independent mounted advanced authoring QA. Only UI actions write; persisted
 * records/native history are read-only observations. The real context menu
 * creates motion tracks, with no localStorage/runtime/native ACK seeding. */
export async function checkPrototypeInteractionReactAdvancedQa({ page, fixture, checks, shot, emitArtifact }) {
  prototypeReactQaUrl(page.url());
  assert.equal(fixture.meta.interaction_fixture, 'editor-prototype-interaction-atomic-qa-v1');
  assert.equal(await page.evaluate(() => document.body.classList.contains('viewer-mode-readonly')), false, 'Advanced helper belongs to the editable private phase');
  const outcomes = [], warnings = [], ownedChecks = []; let phase = 'advanced-bootstrap', failure = null;
  let lastReadScene = null, failedComparison = null;
  const panel = page.locator('#inspector-body .design-panel.prototype-panel');
  const portal = page.locator('[data-inspector-prototype-interaction="react"]');
  const dialog = portal.locator('[data-prototype-interaction-editor]');
  const control = selector => dialog.locator(selector);
  const layer = id => page.locator(`#sidebar-panel .layer-row[data-node-id="${id}"]`);
  const onConsole = message => { if (message.type() === 'warning' && /Prototype.*failed|prototype operation|prototype command/i.test(message.text())) warnings.push(message.text()); };
  page.on('console', onConsole);
  const mark = name => { checks.push(name); ownedChecks.push(name); };
  const settle = async () => {
    await page.waitForFunction(() => {
      if (document.body.classList.contains('viewer-loading-error')) throw Error(document.getElementById('viewer-loading-error')?.textContent);
      const viewport = document.getElementById('viewport');
      return document.body.classList.contains('viewer-ready') && window.FigmaViewerRuntime
        && viewport?.getAttribute('aria-busy') !== 'true' && !viewport?.classList.contains('is-page-switch-settling');
    }, null, { timeout: 45000 });
    await page.evaluate(async () => { await document.fonts.ready; await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
  };
  const scene = async () => {
    const url = prototypeReactQaUrl(page.url());
    return page.evaluate(({ key, name }) => [localStorage, sessionStorage].map(storage => {
      try { return JSON.parse(storage.getItem(key)); } catch { return null; }
    }).filter(value => value?.fileName === name).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null,
    { key: `figma-viewer:local-scene:${new URL(PROTOTYPE_QA_MANIFEST, url).href}`, name: PROTOTYPE_QA_NAME });
  };
  const records = async () => {
    const raw = await scene(), next = materializePrototypeReactQaRecords(fixture, raw);
    lastReadScene = raw;
    next.definitions = clone(raw?.variableState || { collections: fixture.variableCollections, variables: fixture.variables });
    next.motion = { keyframes: clone(raw?.motionKeyframes || {}), values: clone(raw?.motionValuesByNode || {}),
      durationMs: raw?.motionDurationMs ?? 2000, zoomPercent: raw?.motionZoomPercent ?? 100,
      loop: raw?.motionLoop ?? false, autoKeyframe: raw?.motionAutoKeyframe ?? false };
    return next;
  };
  const eventually = async (read, accept, label) => {
    const deadline = Date.now() + 15000; let value;
    do { value = await read(); if (accept(value)) return value; await page.waitForTimeout(50); } while (Date.now() < deadline);
    assert.fail(`${label}: ${JSON.stringify(value).slice(0, 16000)}`);
  };
  const equal = async (expected, label) => {
    let actual;
    try { return await eventually(async () => { actual = await records(); return actual; }, value => isDeepStrictEqual(value, expected), label); }
    catch (error) { failedComparison = { label, expected, actual, rawScene: lastReadScene }; throw error; }
  };
  const sameCursor = async (expected, label) => assert.deepEqual(cursor(await scene()), expected, label);
  const capture = async name => {
    phase = name; await settle(); outcomes.push({ name, records: await records(), rawScene: await scene(),
      state: await page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot()),
      focus: await page.evaluate(() => document.activeElement?.outerHTML || null),
      portalHtml: await portal.evaluateAll(elements => elements.map(element => element.outerHTML)) });
    await shot(name);
  };
  const close = async () => { if (await dialog.count()) await control('[data-prototype-interaction-editor-close]').click(); await settle(); };
  const designMode = async () => {
    const input = page.locator('[data-toolbar-mode-option="design"]');
    if (!(await input.isChecked())) { await input.locator('..').click(); await settle(); }
    if (!(await panel.count())) { await page.locator('[data-inspector-tab="prototype"]').click(); await settle(); }
  };
  const select = async id => {
    const ancestors = []; let current = fixture.nodes.find(item => item.id === id);
    while (current?.parentId && fixture.nodes.some(item => item.id === current.parentId)) {
      ancestors.unshift(current.parentId); current = fixture.nodes.find(item => item.id === current.parentId);
    }
    for (const ancestor of ancestors) {
      const row = layer(ancestor); if (await row.getAttribute('aria-expanded') !== 'true' && await row.locator('[data-toggle-id]').count()) await row.locator('[data-toggle-id]').click();
    }
    await layer(id).locator('.layer-name').click(); await settle();
    assert.equal(await page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot().selectedId), id);
  };
  const owner = async () => {
    assert.equal(await portal.count(), 1); assert.equal(await dialog.count(), 1);
    assert.equal(await page.locator('[data-prototype-interaction-editor]').count(), 1, 'Advanced opening has only the Atomic owner');
    assert.equal(await page.locator('#design-flyout-root [data-prototype-interaction-editor]').count(), 0, 'No legacy advanced dialog');
  };
  const open = async (id, source = ids.source) => {
    await close(); await designMode(); await select(source);
    const before = await records(), beforeCursor = cursor(await scene());
    await panel.locator(`[data-prototype-interaction-edit="${id}"]`).click(); await dialog.waitFor({ state: 'visible' }); await settle();
    await owner(); await equal(before, `${id}: fresh UI capture preserves complete records`); await sameCursor(beforeCursor, `${id}: opening has no history`);
  };
  const choose = async (kind, value) => {
    const trigger = control(`[data-prototype-interaction-menu="${kind}"]`);
    if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click();
    const option = control(`[data-prototype-interaction-option="${kind}"][data-prototype-interaction-value="${value}"]`);
    await option.waitFor({ state: 'visible' }); assert.equal(await option.isDisabled(), false, `${kind}:${value} is a fresh native capability`);
    await option.click(); await settle(); await owner();
  };
  const fill = async (selector, value) => { const field = control(selector); await field.fill(value); await field.press('Enter'); await settle(); };
  const history = async redo => {
    await close(); await designMode(); await page.locator('.viewer-canvas-focus-target[role="application"]').focus();
    await page.keyboard.press(`${modifier}+${redo ? 'Shift+' : ''}z`); await settle();
  };
  const roundTrip = async (name, prepare, invoke, expected, { reload = false, inspect = async () => {} } = {}) => {
    phase = name; await prepare(); const before = await records(), beforeCursor = cursor(await scene());
    await invoke(); await settle(); const after = await equal(expected(before), `${name}: all native records and motion tracks`);
    assert.notDeepEqual(after, before, `${name}: real durable change`);
    const afterCursor = cursor(await scene());
    assert.equal(afterCursor.undo.length, beforeCursor.undo.length + 1, `${name}: one native history step`);
    assert.equal(afterCursor.redo.length, 0, `${name}: accepted mutation retires Redo`); await inspect(); await capture(name);
    if (reload) {
      await close(); await page.reload(); await settle(); await designMode();
      await equal(after, `${name}: complete Reload`); await sameCursor(afterCursor, `${name}: complete native cursor after Reload`); await capture(`${name}-reload`);
    }
    await history(false); await equal(before, `${name}: complete Undo`); assert.equal(cursor(await scene()).undo.length, beforeCursor.undo.length); await capture(`${name}-undo`);
    await history(true); await equal(after, `${name}: complete Redo`); assert.equal(cursor(await scene()).undo.length, beforeCursor.undo.length + 1); await capture(`${name}-redo`);
    await history(false); await equal(before, `${name}: cleanup Undo`); mark(name);
  };
  const color = async value => {
    const field = control('[data-prototype-overlay-background-color]'); await field.focus();
    await field.evaluate((element, next) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(element, next);
      element.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertReplacementText' }));
      element.dispatchEvent(new Event('change', { bubbles: true }));
    }, value); await settle(); await field.evaluate(element => element.blur()); await settle();
  };
  const initialized = target => Object.assign(target, { destinationIsOverlay: true, overlayPositionType: 'CENTER',
    overlayBackgroundInteraction: 'NONE', overlayBackgroundAppearance: { backgroundType: 'NONE', backgroundColor: 'rgba(0, 0, 0, 0.25)' } });

  try {
    await close(); await designMode(); const baseline = await records();
    // Native spring presets intentionally retain their canonical six-decimal
    // duration, while the rendered duration field is a rounded ms label.
    for (const preset of [
      { type: 'GENTLE_SPRING', label: 'Gentle', duration: 1.277617, parameters: [1, 64, 12, 0] },
      { type: 'SPRING_PRESET_ONE', label: 'Quick', duration: 0.372128, parameters: [1, 1200, 40, 0] },
      { type: 'SPRING_PRESET_TWO', label: 'Bouncy', duration: 0.958217, parameters: [1, 600, 15, 0] },
    ]) await roundTrip(`advanced-spring-${preset.type.toLowerCase()}`, () => open(ids.transition), () => choose('easing', preset.type),
      actionEdit(ids.transition, actions => Object.assign(actions[0], { easingType: preset.type, easingFunction: preset.parameters, transitionDuration: preset.duration })),
      { inspect: async () => {
        assert.ok((await control('[data-prototype-interaction-menu="easing"]').innerText()).includes(preset.label));
        assert.equal(await control('[data-prototype-interaction-duration]').inputValue(), `${Math.round(preset.duration * 1000)}ms`);
        assert.equal(await control('[data-prototype-interaction-easing-function]').count(), 0, 'A spring does not expose a cubic-Bezier editor');
      }, reload: preset.type === 'SPRING_PRESET_ONE' });

    await roundTrip('advanced-variant-destination', () => open(ids.variantSwap, ids.variantSource), () => choose('destination', ids.variantFinal),
      actionEdit(ids.variantSwap, actions => { actions[0].destinationId = ids.variantFinal; }, ids.variantSource), { reload: true });
    await roundTrip('advanced-variant-typed-append', () => open(ids.variantSwap, ids.variantSource), async () => {
      const before = await records(), beforeCursor = cursor(await scene());
      await control('[data-prototype-interaction-action-add]').click(); await settle();
      await equal(before, 'Variant append is a private provisional card'); await sameCursor(beforeCursor, 'Variant draft has no history');
      await choose('action', 'SWAP_STATE');
    }, actionEdit(ids.variantSwap, actions => { actions.push({ navigationType: 'SWAP_STATE', connectionType: 'INTERNAL_NODE',
      transitionType: 'INSTANT_TRANSITION', transitionDuration: 0 }); }, ids.variantSource));

    for (const [interactionId, menu, behaviors] of [
      [ids.playback, 'media-playback-behavior', ['PLAY', 'PAUSE']], [ids.audio, 'media-audio-behavior', ['MUTE', 'UNMUTE']],
    ]) for (const value of behaviors) await roundTrip(`advanced-media-${value.toLowerCase()}`, () => open(interactionId), () => choose(menu, value),
      actionEdit(interactionId, actions => { actions[0].mediaAction = value; }), { reload: value === 'MUTE' });
    await roundTrip('advanced-media-target', () => open(ids.playback), () => choose('media-target', ids.videoAlt),
      actionEdit(ids.playback, actions => { actions[0].destinationId = ids.videoAlt; }));
    await roundTrip('advanced-media-jump-direction', () => open(ids.jump), () => choose('media-jump-direction', 'SKIP_BACKWARD'),
      actionEdit(ids.jump, actions => { actions[0].mediaAction = 'SKIP_BACKWARD'; }));
    await roundTrip('advanced-media-jump-offset', () => open(ids.jump), () => fill('[data-prototype-interaction-media-skip-amount]', '2.5s'),
      actionEdit(ids.jump, actions => { actions[0].mediaSkipByAmount = 2.5; }));
    await roundTrip('advanced-video-hit-time', () => open(ids.mediaTrigger, 'qa-video'), () => fill('[data-prototype-interaction-media-hit-time]', '00:02.50'),
      before => edit(before, next => { interaction(next, ids.mediaTrigger, 'qa-video').event.mediaHitTime = 2.5; }));
    await roundTrip('advanced-video-end-trigger', () => open(ids.mediaTrigger, 'qa-video'), () => choose('trigger', 'ON_MEDIA_END'),
      before => edit(before, next => { interaction(next, ids.mediaTrigger, 'qa-video').event = { interactionType: 'ON_MEDIA_END' }; }));
    await roundTrip('advanced-media-reset-authoring', () => open(ids.transition), async () => {
      await control('[data-prototype-interaction-state-toggle]').click(); await control('[data-prototype-interaction-reset-video-state]').check(); await settle();
    }, actionEdit(ids.transition, actions => { actions[0].resetVideoPosition = true; }));

    await roundTrip('advanced-swap-overlay-destination-atomic', () => open(ids.swapOverlay), () => choose('destination', 'qa-frame-b'),
      actionEdit(ids.swapOverlay, (actions, next) => { actions[0].destinationId = 'qa-frame-b'; initialized(node(next, 'qa-frame-b')); }), { reload: true });
    await roundTrip('advanced-initialized-locked-overlay-reference', () => open(ids.overlay), () => choose('destination', 'qa-locked'),
      actionEdit(ids.overlay, actions => { actions[0].destinationId = 'qa-locked'; }));
    for (const position of ['TOP_RIGHT', 'BOTTOM_CENTER', 'MANUAL']) await roundTrip(`advanced-overlay-position-${position.toLowerCase()}`,
      () => open(ids.overlayConfig), () => choose('overlay-position', position),
      before => edit(before, next => { node(next, ids.overlayTarget).overlayPositionType = position; }));
    for (const opacity of [0, 100]) await roundTrip(`advanced-overlay-opacity-${opacity}`, () => open(ids.overlayConfig),
      () => fill('[data-prototype-overlay-background-opacity]', String(opacity)), before => edit(before, next => {
        node(next, ids.overlayTarget).overlayBackgroundAppearance = { backgroundType: 'SOLID_COLOR', backgroundColor: `rgba(0, 0, 0, ${opacity / 100})` };
      }));
    for (const [hex, rgba] of [['#ffffff', 'rgba(255, 255, 255, 0.25)'], ['#ff0080', 'rgba(255, 0, 128, 0.25)']])
      await roundTrip(`advanced-overlay-color-${hex.slice(1)}`, () => open(ids.overlayConfig), () => color(hex), before => edit(before, next => {
        node(next, ids.overlayTarget).overlayBackgroundAppearance = { backgroundType: 'SOLID_COLOR', backgroundColor: rgba };
      }));
    await roundTrip('advanced-overlay-background-enable', () => open(ids.overlayPlain), async () => {
      assert.equal(await control('[data-prototype-overlay-background-color]').count(), 0);
      assert.equal(await control('[data-prototype-overlay-background-opacity]').count(), 0);
      await control('[data-prototype-overlay-background-enabled]').check(); await settle();
      assert.equal(await control('[data-prototype-overlay-background-color]').count(), 1);
      assert.equal(await control('[data-prototype-overlay-background-opacity]').count(), 1);
    }, before => edit(before, next => { node(next, ids.overlayPlainTarget).overlayBackgroundAppearance.backgroundType = 'SOLID_COLOR'; }));
    await open(ids.overlayLocked); const lockedBefore = await records(), lockedCursor = cursor(await scene());
    for (const selector of ['[data-prototype-interaction-menu="overlay-position"]', '[data-prototype-overlay-close-outside]',
      '[data-prototype-overlay-background-enabled]', '[data-prototype-overlay-background-color]', '[data-prototype-overlay-background-opacity]'])
      assert.equal(await control(selector).isDisabled(), true, 'A locked destination rejects Overlay-setting writers');
    assert.equal(await control('[data-prototype-interaction-menu="action"]').isDisabled(), false, 'The editable source still owns its action');
    await control('[data-prototype-overlay-background-opacity]').evaluate(element => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(element, '99');
      element.dispatchEvent(new InputEvent('input', { bubbles: true })); element.dispatchEvent(new Event('change', { bubbles: true }));
      element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true }));
    }); await settle(); await equal(lockedBefore, 'Locked destination keeps every complete record'); await sameCursor(lockedCursor, 'Locked attempts cannot add history');
    await capture('advanced-overlay-locked-destination'); mark('advanced locked destination controls, editable source and no incidental writes');
    await close(); await equal(baseline, 'All pre-motion advanced changes are restored');

    // Build two actual timelines via their nested native/context-menu owner.
    // No fixture ingress supports tracks, so use the user command rather than
    // pretending a manifest or localStorage injection supplied native state.
    assert.deepEqual(baseline.motion.keyframes, {}, 'Motion begins without seeded fixture tracks');
    assert.deepEqual(baseline.motion.values, {}, 'Motion begins without seeded fixture values');
    const motionBeforeCursor = cursor(await scene()); let motionBaseline = clone(baseline);
    for (const target of [ids.motionA, ids.motionB]) {
      phase = `advanced-native-motion-setup-${target}`; await designMode(); await select(target);
      const before = await records(), beforeCursor = cursor(await scene());
      assert.equal(node(before, target).opacity, 1, 'Fixture Fade-in has an independent authored endpoint');
      await layer(target).locator('.layer-name').click({ button: 'right' });
      await page.locator('#context-menu [data-context-action="add-motion"]').click();
      await page.locator('#context-submenu [data-context-action="motion-animation-styles"]').click();
      await page.locator('#context-nested-submenu [data-context-action="apply-motion-animation-style"][data-context-hint="fade-in"]').click(); await settle();
      motionBaseline = edit(before, next => {
        // Native Motion stores opacity in percent; document opacity stays 1.
        next.motion.keyframes[target] = { opacity: [{ time: 0, value: 0 }, { time: 600, value: 100 }] };
        next.motion.values[target] = { opacity: 100 };
      });
      await equal(motionBaseline, `${target}: real native keyframes and untouched full records`);
      assert.equal(cursor(await scene()).undo.length, beforeCursor.undo.length + 1, 'Each native timeline setup owns one history step');
      assert.equal(cursor(await scene()).redo.length, 0); await capture(`advanced-native-motion-setup-${target}`);
    }
    await designMode(); mark('two real native Fade-in timelines created by nested context-menu commands');
    await roundTrip('advanced-animation-target', () => open(ids.animation), () => choose('animation-target', ids.motionB),
      actionEdit(ids.animation, actions => { actions[0].animationTimelineDefId = ids.motionB; }));
    for (const value of ['PLAY', 'PAUSE']) await roundTrip(`advanced-animation-${value.toLowerCase()}`, () => open(ids.animation),
      () => choose('animation-behavior', value), actionEdit(ids.animation, actions => { actions[0].animationTimelineAction = value; }));
    await roundTrip('advanced-playhead-target', () => open(ids.playhead), () => choose('animation-target', ids.motionB),
      actionEdit(ids.playhead, actions => { actions[0].animationTimelineDefId = ids.motionB; }));
    await roundTrip('advanced-playhead-six-decimal-time', () => open(ids.playhead), () => fill('[data-prototype-interaction-playhead-time]', '00:02.345678'),
      actionEdit(ids.playhead, actions => { actions[0].animationSkipToTime = 2.345678; }), { reload: true });
    await roundTrip('advanced-playhead-close-terminal', () => open(ids.playhead), async () => {
      const field = control('[data-prototype-interaction-playhead-time]'), before = await records(), beforeCursor = cursor(await scene());
      const held = await field.elementHandle(); assert.ok(held);
      try {
        await field.fill('00:04.500001'); await equal(before, 'Pending playhead Input remains a leased private draft');
        await sameCursor(beforeCursor, 'Pending playhead Input adds no native history');
        await control('[data-prototype-interaction-editor-close]').click(); await dialog.waitFor({ state: 'detached' }); await settle();
        await held.evaluate(element => {
          element.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
          element.dispatchEvent(new Event('change', { bubbles: true }));
          element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
        }); await settle();
      } finally { await held.dispose(); }
    }, actionEdit(ids.playhead, actions => { actions[0].animationSkipToTime = 4.500001; }));
    await roundTrip('advanced-playhead-ime-queued-close', () => open(ids.playhead), async () => {
      const field = control('[data-prototype-interaction-playhead-time]'), before = await records(), beforeCursor = cursor(await scene());
      const held = await field.elementHandle(); assert.ok(held);
      try {
        await field.focus(); await field.dispatchEvent('compositionstart', { data: '' }); await field.fill('00:06.000001');
        await control('[data-prototype-interaction-editor-close]').click(); await settle();
        assert.equal(await dialog.count(), 1, 'Close queues behind its exact composing playhead lease');
        await equal(before, 'Composing playhead Close cannot author early'); await sameCursor(beforeCursor, 'Composing Close has no early history');
        await held.dispatchEvent('compositionend', { data: '00:06.000001' }); await dialog.waitFor({ state: 'detached' }); await settle();
        await held.evaluate(element => {
          element.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'late' }));
          element.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
          element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true }));
        }); await settle();
      } finally { await held.dispose(); }
    }, actionEdit(ids.playhead, actions => { actions[0].animationSkipToTime = 6.000001; }));

    await open(ids.playhead); const playheadCancelBefore = await records(), playheadCancelCursor = cursor(await scene());
    const cancellingPlayhead = control('[data-prototype-interaction-playhead-time]'), authoredPlayhead = await cancellingPlayhead.inputValue();
    await cancellingPlayhead.fill('00:09.000001'); await cancellingPlayhead.press('Escape'); await settle();
    assert.equal(await cancellingPlayhead.inputValue(), authoredPlayhead, 'Escape restores the native six-decimal playhead label');
    await cancellingPlayhead.evaluate(element => element.blur()); await close();
    await equal(playheadCancelBefore, 'Cancelled playhead Blur cannot reacquire a terminal lease');
    await sameCursor(playheadCancelCursor, 'Cancelled playhead remains history-free');
    await capture('advanced-playhead-escape-blur-cancel'); mark('leased playhead Escape precedes Blur with no record or history write');

    await open(ids.playhead); const playheadStaleBefore = await records(), playheadStaleCursor = cursor(await scene());
    const composingPlayhead = control('[data-prototype-interaction-playhead-time]'), retiredPlayhead = await composingPlayhead.elementHandle();
    assert.ok(retiredPlayhead);
    try {
      await composingPlayhead.focus(); await composingPlayhead.dispatchEvent('compositionstart', { data: '' }); await composingPlayhead.fill('00:07.000001');
      await control('[data-prototype-interaction-editor-close]').click(); await settle();
      assert.equal(await dialog.count(), 1, 'An exact composing Close is queued before foreign selection');
      await equal(playheadStaleBefore, 'Queued composing playhead Close remains draft-only'); await sameCursor(playheadStaleCursor, 'Queued Close has no early native history');
      await select('qa-frame-b'); await dialog.waitFor({ state: 'detached' });
      await retiredPlayhead.evaluate(element => {
        element.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '00:07.000001' }));
        element.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertReplacementText' }));
        element.dispatchEvent(new Event('change', { bubbles: true }));
        element.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
        element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true }));
      }); await settle();
    } finally { await retiredPlayhead.dispose(); }
    await equal(playheadStaleBefore, 'Real selection retires both pending playhead terminal and queued Close authority');
    await sameCursor(playheadStaleCursor, 'Late playhead IME/Input/Change/Blur/Enter cannot add history');
    await capture('advanced-playhead-ime-foreign-retirement'); mark('real selection retires pending composing playhead and exact queued terminal');

    await roundTrip('advanced-animation-action-type', () => open(ids.animation), () => choose('action', 'SET_PLAYHEAD'),
      actionEdit(ids.animation, actions => { actions[0] = { animationTimelineAction: 'SET_PLAYHEAD', animationTimelineDefId: ids.motionA, animationSkipToTime: 0 }; }));
    await roundTrip('advanced-animation-typed-append', () => open(ids.animation), async () => {
      const before = await records(), beforeCursor = cursor(await scene());
      await control('[data-prototype-interaction-action-add]').click(); await settle();
      await equal(before, 'Motion append stays private until type is chosen'); await sameCursor(beforeCursor, 'Motion draft cannot add history');
      await choose('action', 'PLAY_PAUSE_ANIMATION');
    }, actionEdit(ids.animation, actions => { actions.push({ animationTimelineAction: 'TOGGLE_PLAY_PAUSE', animationTimelineDefId: ids.motionB }); }));

    await close(); await equal(motionBaseline, 'Every Interaction writer preserves the complete real native timelines');
    await history(false); await history(false); await equal(baseline, 'Two native Undos restore all pre-motion records and tracks');
    assert.equal(cursor(await scene()).undo.length, motionBeforeCursor.undo.length); await capture('advanced-motion-setup-undo');
    await history(true); await history(true); await equal(motionBaseline, 'Two native Redos restore full timelines and original node records');
    const restoredCursor = cursor(await scene()); await page.reload(); await settle(); await designMode();
    await equal(motionBaseline, 'Actual native timelines survive cold Reload'); await sameCursor(restoredCursor, 'Complete native timeline history survives Reload');
    await open(ids.animation); await control('[data-prototype-interaction-menu="animation-target"]').click();
    for (const target of [ids.motionA, ids.motionB]) assert.equal(await control(`[data-prototype-interaction-option="animation-target"][data-prototype-interaction-value="${target}"]`).isDisabled(), false, 'Reload reconstructs eligible timeline targets');
    await capture('advanced-motion-reload-catalog'); await page.keyboard.press('Escape'); await close();
    await history(false); await history(false); await equal(baseline, 'Advanced helper restores the complete fixture before returning');
    assert.equal(cursor(await scene()).undo.length, motionBeforeCursor.undo.length); mark('full native timeline Undo/Redo/Reload/catalog and complete fixture cleanup');
    assert.deepEqual(warnings, [], 'Advanced UI has no swallowed Prototype operation errors');
  } catch (error) { failure = String(error?.stack || error); throw error; }
  finally {
    page.off('console', onConsole);
    await emitArtifact('interaction-advanced-outcomes.json', JSON.stringify({ phase, failure, failedComparison, warnings, checks: ownedChecks, outcomes,
      coverage: ['three native spring presets with canonical parameters/duration and rounded UI label',
        'variant SWAP_STATE destination/typed append and complete unrelated sibling records',
        'SWAP overlay destination plus incidental initialization in one history step',
        'media PLAY/PAUSE/MUTE/UNMUTE/target/jump direction/offset/hit/end trigger/reset authoring',
        'Overlay positions/Manual/0–100 opacity/two RGB extrema/background-enable visibility/initialized locked destination',
        'real native timeline creation via Add motion, PLAY/PAUSE/target/typed append/SET_PLAYHEAD/six-decimal timestamp',
        'leased pending playhead Close/IME queued Close terminals once, Escape before Blur, foreign selection retirement and late terminal rejection',
        'complete persisted node/Page/variable/motion records, exact native history counts, Undo/Redo/Reload and restored fixture'],
      limits: ['private mounted authoring scenarios; no human document/browser/provider/native mutation ACK',
        'no real encoded video asset or proof of video decoding/audio output/runtime playback scheduling',
        'no exhaustive imported motion/variant asset matrix, full spring physics parity, or all possible Overlay combinations',
        'Motion timeline migration and player scheduling remain separate surfaces; this helper exercises Interaction authoring and actual native track ingress',
        'multi-actor realtime and quantified paint latency are separate gates',
        'Page record comparisons use the native persisted schema; screenshots are local evidence, not live Figma parity or launch certification'],
    }, null, 2));
  }
}
