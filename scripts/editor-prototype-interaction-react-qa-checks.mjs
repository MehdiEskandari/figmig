import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { PROTOTYPE_QA_NAME, PROTOTYPE_QA_MARKER, PROTOTYPE_QA_MANIFEST, PROTOTYPE_QA_VIEW_DOCUMENT,
  prototypeReactQaUrl, materializePrototypeReactQaRecords, installPrototypeReactQaReadonlyServices,
} from './editor-prototype-react-qa-fixture.mjs';
import { INTERACTION_QA_IDS as ids, interactionQaCondition } from './editor-prototype-interaction-react-qa-fixture.mjs';

const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
const clone = value => structuredClone(value);
const cursor = scene => ({ undo: scene?.historyState?.undo || [], redo: scene?.historyState?.redo || [] });
const node = (records, id = ids.source) => records.documents.find(record => record.id === id);
const interaction = (records, id, source = ids.source) => node(records, source).prototypeInteractions.find(record => record.id === id);
const edited = (before, edit) => { const result = clone(before); edit(result); return result; };
const actionEdit = (id, edit, source = ids.source) => before => edited(before, next => edit(interaction(next, id, source).actions, next));

/** Mounted React controls and real native history are the only write ingress.
 * DOM event dispatch exercises input/IME/drag lifecycles; it never supplies a
 * native record, command success, permission setter or mutation ACK. */
export async function checkPrototypeInteractionReactQa({ page, fixture, checks, shot, emitArtifact, checkAdvanced }) {
  const original = prototypeReactQaUrl(page.url()), outcomes = [], warnings = [], provisionalAllocations = [];
  assert.equal(fixture.meta.migration_fixture, PROTOTYPE_QA_MARKER);
  assert.equal(fixture.meta.interaction_fixture, 'editor-prototype-interaction-atomic-qa-v1');
  assert.deepEqual(await (await page.request.get(new URL(PROTOTYPE_QA_MANIFEST, original).href)).json(), fixture);
  const onConsole = message => { if (message.type() === 'warning' && /Prototype.*failed|prototype operation|prototype command/i.test(message.text())) warnings.push(message.text()); };
  page.on('console', onConsole);
  let phase = 'bootstrap', failure = null;
  const panel = page.locator('#inspector-body .design-panel.prototype-panel');
  const portal = page.locator('[data-inspector-prototype-interaction="react"]');
  const dialog = portal.locator('[data-prototype-interaction-editor]');
  const control = selector => dialog.locator(selector);
  const layer = id => page.locator(`#sidebar-panel .layer-row[data-node-id="${id}"]`);
  const settle = async () => {
    await page.waitForFunction(() => {
      if (document.body.classList.contains('viewer-loading-error')) throw Error(document.getElementById('viewer-loading-error')?.textContent);
      const viewport = document.getElementById('viewport');
      return document.body.classList.contains('viewer-ready') && window.FigmaViewerRuntime
        && viewport?.getAttribute('aria-busy') !== 'true' && !viewport?.classList.contains('is-page-switch-settling');
    }, null, { timeout: 45000 });
    await page.evaluate(async () => { await document.fonts.ready; await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
  };
  const savedScene = async () => {
    const url = prototypeReactQaUrl(page.url(), { viewer: new URL(page.url()).searchParams.has('doc') });
    const identity = url.searchParams.has('doc') ? `document:${url.searchParams.get('doc')}` : new URL(PROTOTYPE_QA_MANIFEST, url).href;
    return page.evaluate(({ key, name }) => [localStorage, sessionStorage].map(storage => {
      try { return JSON.parse(storage.getItem(key)); } catch { return null; }
    }).filter(value => value?.fileName === name).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null,
    { key: `figma-viewer:local-scene:${identity}`, name: PROTOTYPE_QA_NAME });
  };
  const records = async () => {
    const scene = await savedScene(), result = materializePrototypeReactQaRecords(fixture, scene);
    // Interaction assignments may consume variables but cannot change their
    // definitions. Observe the complete persisted definition state if present.
    result.definitions = clone(scene?.variableState || { collections: fixture.variableCollections, variables: fixture.variables });
    return result;
  };
  const state = () => page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot());
  const eventually = async (read, accept, label) => {
    const deadline = Date.now() + 15000; let value;
    do { value = await read(); if (accept(value)) return value; await page.waitForTimeout(50); } while (Date.now() < deadline);
    assert.fail(`${label}: ${JSON.stringify(value).slice(0, 16000)}`);
  };
  const equal = (expected, label) => eventually(records, value => isDeepStrictEqual(value, expected), label);
  const sameCursor = async (before, label) => assert.deepEqual(cursor(await savedScene()), before, label);
  const focused = (locator, label) => eventually(() => locator.evaluate(element => document.activeElement === element), Boolean, label);
  const owner = async ({ canvas = false } = {}) => {
    assert.equal(await panel.locator('#editor-inspector-prototype-root [data-inspector-prototype="react"]').count(), 1, 'The existing Prototype Atomic panel owns its permanent island');
    assert.equal(await portal.count(), 1, 'Exactly one Interaction React portal');
    assert.equal(await dialog.count(), 1, 'Exactly one actual Atomic Interaction dialog');
    assert.equal(await page.locator('[data-prototype-interaction-editor]').count(), 1, 'No double-painted Interaction owner');
    assert.equal(await page.locator('#design-flyout-root [data-prototype-interaction-editor]').count(), 0, 'Legacy native Interaction markup is absent while React owns the opening');
    assert.equal(await dialog.getAttribute('role'), 'dialog');
    assert.equal(await dialog.getAttribute('aria-label'), 'Interaction');
    const closeIcon = await control('[data-prototype-interaction-editor-close] svg path').evaluate(element => ({
      fill: getComputedStyle(element).fill, color: getComputedStyle(element).color,
      width: element.getBoundingClientRect().width, height: element.getBoundingClientRect().height,
    }));
    assert.equal(closeIcon.fill, closeIcon.color, 'Portaled native Close geometry inherits its visible current color');
    assert.ok(!['none', 'transparent', 'rgba(0, 0, 0, 0)'].includes(closeIcon.fill)
      && closeIcon.width > 0 && closeIcon.height > 0, 'Close icon has visible paint and geometry');
    const bounds = await dialog.boundingBox(), viewport = page.viewportSize();
    assert.ok(bounds && bounds.width >= 240 && bounds.width <= 244, 'Native 242px dialog geometry is retained');
    assert.ok(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= viewport.width + 1
      && (canvas || bounds.y + bounds.height <= viewport.height + 1), 'Native inspector clamping/canvas anchor geometry is retained');
    return { bounds, focused: await page.evaluate(() => document.activeElement?.outerHTML || null) };
  };
  const capture = async name => {
    phase = name; await settle();
    outcomes.push({ name, state: await state(), records: await records(), rawScene: await savedScene(),
      focus: await page.evaluate(() => document.activeElement?.outerHTML || null),
      mainHtml: await panel.evaluate(element => element.outerHTML),
      portalHtml: await portal.evaluateAll(elements => elements.map(element => element.outerHTML)) });
    await shot(name);
  };
  const select = async id => {
    const ancestors = []; let current = fixture.nodes.find(item => item.id === id);
    while (current?.parentId && fixture.nodes.some(item => item.id === current.parentId)) {
      ancestors.unshift(current.parentId); current = fixture.nodes.find(item => item.id === current.parentId);
    }
    for (const ancestor of ancestors) {
      const row = layer(ancestor); if (await row.getAttribute('aria-expanded') !== 'true' && await row.locator('[data-toggle-id]').count()) await row.locator('[data-toggle-id]').click();
    }
    await layer(id).locator('.layer-name').click(); await settle(); assert.equal((await state()).selectedId, id);
  };
  const close = async () => { if (await dialog.count()) await control('[data-prototype-interaction-editor-close]').click(); await settle(); };
  const open = async (id, source = ids.source) => {
    await close(); await select(source);
    const before = await records(), beforeCursor = cursor(await savedScene());
    await panel.locator(`[data-prototype-interaction-edit="${id}"]`).click(); await dialog.waitFor({ state: 'visible' }); await settle();
    await owner(); await equal(before, `${id}: opening cannot author records`); await sameCursor(beforeCursor, `${id}: opening cannot add history`);
    await focused(dialog, `${id}: only the accepted row opening receives dialog focus`);
  };
  const choose = async (kind, value) => {
    const trigger = control(`[data-prototype-interaction-menu="${kind}"]`);
    if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click();
    const option = control(`[data-prototype-interaction-option="${kind}"][data-prototype-interaction-value="${value}"]`);
    await option.waitFor({ state: 'visible' }); assert.equal(await option.isDisabled(), false, `${kind}:${value} must be a native eligible choice`);
    await option.click(); await settle(); await owner();
  };
  const fill = async (selector, value, terminal = 'Enter') => {
    const field = control(selector); await field.fill(value); await field.press(terminal); await settle();
  };
  const history = async redo => {
    await close(); await page.locator('.viewer-canvas-focus-target[role="application"]').focus();
    await page.keyboard.press(`${modifier}+${redo ? 'Shift+' : ''}z`); await settle();
  };
  const roundTrip = async (name, prepare, invoke, expected, { reload = false } = {}) => {
    phase = name; await prepare(); const before = await records(), beforeCursor = cursor(await savedScene());
    await invoke(); await settle(); const target = expected(before), after = await equal(target, `${name}: complete authored records`);
    assert.notDeepEqual(after, before, `${name}: a real record change is required`);
    const afterCursor = cursor(await savedScene());
    assert.equal(afterCursor.undo.length, beforeCursor.undo.length + 1, `${name}: exactly one real native Undo step`);
    assert.equal(afterCursor.redo.length, 0, `${name}: native mutation retires Redo`);
    await capture(name);
    if (reload) {
      await close(); await page.reload(); await settle();
      if (!(await panel.count())) { await page.locator('[data-inspector-tab="prototype"]').click(); await settle(); }
      await equal(after, `${name}: complete persisted records after Reload`);
      await sameCursor(afterCursor, `${name}: complete native history after Reload`); await capture(`${name}-reload`);
    }
    await history(false); await equal(before, `${name}: complete Undo`);
    assert.equal(cursor(await savedScene()).undo.length, beforeCursor.undo.length); await capture(`${name}-undo`);
    await history(true); await equal(after, `${name}: complete Redo`);
    assert.equal(cursor(await savedScene()).undo.length, beforeCursor.undo.length + 1); await capture(`${name}-redo`);
    await history(false); await equal(before, `${name}: cleanup Undo`);
    checks.push(name);
  };
  const branch = index => control(`[data-prototype-conditional-branch="${index}"]`);
  const branchAction = (index, actionIndex) => branch(index).locator(`[data-prototype-conditional-branch-action="${index}"][data-prototype-conditional-branch-action-index="${actionIndex}"]`);
  const chooseBranchAction = async (index, actionIndex, value) => {
    const trigger = branchAction(index, actionIndex);
    if (await trigger.evaluate(element => element.tagName) === 'SELECT') await trigger.selectOption(value);
    else {
      if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click();
      const option = control(`[data-prototype-interaction-option="action"][data-prototype-interaction-value="${value}"]`);
      assert.equal(await option.isDisabled(), false, 'Provisional branch action uses the native enabled catalog');
      await option.click();
    }
    await settle();
  };

  try {
    await settle(); await page.locator('[data-inspector-tab="prototype"]').click(); await settle();
    await open(ids.url); const baseline = await records(); await capture('interaction-react-owner');
    assert.equal(await page.locator(`[data-prototype-connection-select="true"][data-prototype-connection-source="${ids.source}"][data-prototype-connection-interaction="${ids.overlayConfig}"]`).count(), 1,
      'Initial real Layers selection refreshes native connection chrome without a tab reentry');
    checks.push('one React portal, native Interaction owner absent, exact nearest main island, native dialog geometry');

    // Full grouped catalog is inspected, not falsely counted as all-family
    // behavioral coverage. Disabled choices must remain honest/visible.
    await control('[data-prototype-interaction-menu="action"]').click();
    const catalog = await control('[data-prototype-interaction-option="action"]').evaluateAll(elements => elements.map(element => ({
      value: element.getAttribute('data-prototype-interaction-value'), disabled: element.disabled, label: element.textContent,
    })));
    for (const value of ['NONE', 'NAVIGATE', 'BACK', 'URL', 'SET_VARIABLE', 'SET_VARIABLE_MODE', 'CONDITIONAL', 'OVERLAY', 'CLOSE_OVERLAY', 'SET_MEDIA_TIME'])
      assert.ok(catalog.some(option => option.value === value), `Eligible/native action catalog contains ${value}`);
    assert.equal(catalog.find(option => option.value === 'SWAP_STATE')?.disabled, true, 'Unavailable variant choice is retained disabled');
    await emitArtifact('action-catalog.json', JSON.stringify(catalog, null, 2));
    await capture('interaction-action-catalog'); await page.keyboard.press('Escape'); await settle(); await owner();
    await equal(baseline, 'Catalog inspection cannot author');
    const trigger = control('[data-prototype-interaction-menu="trigger"]'), menuCursor = cursor(await savedScene());
    await trigger.focus(); await trigger.press('ArrowDown');
    const list = control('.prototype-interaction-option-menu--trigger[role="listbox"]'); await list.waitFor({ state: 'visible' });
    assert.equal(await list.evaluate(element => element.contains(document.activeElement)
      && document.activeElement?.getAttribute('role') === 'option'), true, 'ArrowDown transfers focus to the native roving option');
    await page.keyboard.press('End');
    const enabledOptions = await list.locator('[data-prototype-interaction-option="trigger"]:not(:disabled)').evaluateAll(elements => elements.map(element => element.getAttribute('data-prototype-interaction-value')));
    assert.equal(await list.evaluate(element => document.activeElement && element.contains(document.activeElement)
      && !document.activeElement.disabled ? document.activeElement.getAttribute('data-prototype-interaction-value') : null), enabledOptions.at(-1), 'End focuses the last enabled native option');
    await page.keyboard.press('Escape'); await settle();
    await eventually(() => trigger.evaluate(element => element === document.activeElement), Boolean, 'Escape restores the exact menu trigger');
    await equal(baseline, 'Menu navigation is private UI'); await sameCursor(menuCursor, 'Menu navigation has no history');
    checks.push('grouped catalog eligibility and keyboard menu focus/Escape');

    // Actual main Add allocates a native provisional record. Observe that
    // complete record without substituting a deterministic ID; roll it back
    // before paired captures so fixed-ID record comparisons remain literal.
    await open(ids.url); const openingBefore = await records(), openingCursor = cursor(await savedScene());
    await panel.locator(`[data-prototype-interaction-edit="${ids.ordered}"]`).click(); await settle(); await owner();
    await focused(dialog, 'A direct row-to-row successor owns dialog focus');
    assert.equal(await control('[data-prototype-interaction-action-select="0"]').getAttribute('aria-pressed'), 'true');
    await equal(openingBefore, 'Row-to-row changes only the opening'); await sameCursor(openingCursor, 'Row-to-row has no history');
    await capture('interaction-row-successor-focus');
    for (const terminal of ['next-row', 'close-button']) {
      await panel.locator('[data-prototype-interaction-add]').click(); await settle(); await owner();
      await focused(dialog, 'Native Add focuses its accepted provisional opening');
      const allocated = await records(), oldIds = new Set(node(openingBefore).prototypeInteractions.map(record => record.id));
      const added = node(allocated).prototypeInteractions.filter(record => !oldIds.has(record.id));
      assert.equal(added.length, 1, 'Main Add allocates exactly one fresh native interaction');
      assert.ok(typeof added[0].id === 'string' && added[0].id.length > 0);
      const expected = edited(openingBefore, next => node(next).prototypeInteractions.push({
        id: added[0].id, stateManagementVersion: 1, event: { interactionType: 'NONE' }, actions: [],
      }));
      assert.deepEqual(allocated, expected, 'Only the independently specified provisional record may be added');
      const allocatedCursor = cursor(await savedScene());
      assert.equal(allocatedCursor.undo.length, openingCursor.undo.length + 1);
      assert.equal(allocatedCursor.redo.length, 0);
      provisionalAllocations.push({ terminal, before: openingBefore, allocated, rawScene: await savedScene() });
      if (terminal === 'next-row') {
        await panel.locator(`[data-prototype-interaction-edit="${ids.url}"]`).click(); await settle(); await owner();
        await focused(dialog, 'Provisional Close followed by its explicit row successor focuses the fresh dialog');
        assert.equal(await control('[data-prototype-interaction-link]').inputValue(), 'https://example.test/original');
      } else {
        await control('[data-prototype-interaction-editor-close]').click(); await dialog.waitFor({ state: 'detached' }); await settle();
        await focused(panel.locator('[data-prototype-interaction-add]'), 'Cancelled Add restores its connected Add button');
      }
      await equal(openingBefore, 'Provisional cancellation restores every complete native record');
      await sameCursor(openingCursor, 'Provisional cancellation restores both complete Undo and Redo stacks');
      await capture(`interaction-provisional-${terminal}-focus`);
    }
    await panel.locator(`[data-prototype-interaction-edit="${ids.url}"]`).click(); await settle(); await focused(dialog, 'A row can open after native provisional Close');
    await control('[data-prototype-interaction-editor-close]').click(); await settle();
    await focused(panel.locator(`[data-prototype-interaction-edit="${ids.url}"]`), 'Close restores the focusable summary of the accepted row');
    await panel.locator(`[data-prototype-interaction-edit="${ids.ordered}"]`).click(); await settle(); await owner();
    await focused(dialog, 'Close to next row does not let an old restoration steal dialog focus');
    await equal(openingBefore, 'Opening succession and return focus never author'); await sameCursor(openingCursor, 'Opening succession has no residual history');
    await capture('interaction-close-next-editor-focus');
    checks.push('real main Add/row/provisional rollback/Close/next-editor focus, complete fixed records and restored history');

    await roundTrip('interaction-trigger-drag', () => open(ids.url), () => choose('trigger', 'DRAG'),
      before => edited(before, next => { interaction(next, ids.url).event = { interactionType: 'DRAG' }; }));
    await roundTrip('interaction-after-delay', () => open(ids.delay), () => fill('[data-prototype-interaction-after-delay]', '1.25s'),
      before => edited(before, next => { interaction(next, ids.delay).event.transitionTimeout = 1.25; }));
    await roundTrip('interaction-keyboard-chord', () => open(ids.keyboard), async () => {
      await control('[data-prototype-keyboard-capture]').focus(); await page.keyboard.press('Alt+k'); await settle();
    }, before => edited(before, next => { interaction(next, ids.keyboard).event.keyTrigger = { keyCodes: [18, 75], triggerDevice: 'KEYBOARD' }; }));
    await roundTrip('interaction-url-field', () => open(ids.url), async () => {
      const before = await records(), beforeCursor = cursor(await savedScene());
      await control('[data-prototype-interaction-link]').fill('  https://example.test/edited  ');
      await equal(before, 'Input alone remains a private draft'); await sameCursor(beforeCursor, 'Input alone has no history');
      await control('[data-prototype-interaction-link]').press('Enter'); await settle();
    }, actionEdit(ids.url, actions => { actions[0].url = 'https://example.test/edited'; }));
    await roundTrip('interaction-url-new-tab', () => open(ids.url), async () => {
      await control('[data-prototype-interaction-open-in-new-tab]').check(); await settle();
    }, actionEdit(ids.url, actions => { actions[0].openInNewTab = true; }));

    await open(ids.url); const cancelBefore = await records(), cancelCursor = cursor(await savedScene());
    const urlField = control('[data-prototype-interaction-link]'); await urlField.fill('https://example.test/cancelled'); await urlField.press('Escape');
    await settle(); assert.equal(await urlField.inputValue(), 'https://example.test/original');
    await urlField.evaluate(element => element.blur()); await close(); await equal(cancelBefore, 'Escape followed by Blur cannot author');
    await sameCursor(cancelCursor, 'Cancelled field terminal cannot add history'); checks.push('field Escape cancels before Blur, exactly once');

    await roundTrip('interaction-ime-queued-blur', () => open(ids.url), async () => {
      const field = control('[data-prototype-interaction-link]'), before = await records(), beforeCursor = cursor(await savedScene());
      await field.focus(); await field.dispatchEvent('compositionstart', { data: '' });
      await field.fill('https://example.test/composed'); await field.press('Enter');
      await equal(before, 'IME Enter cannot author early');
      await field.evaluate(element => element.blur()); await settle();
      await equal(before, 'IME Blur queues its terminal'); await sameCursor(beforeCursor, 'Composition has no early history');
      await field.dispatchEvent('compositionend', { data: 'composed' }); await settle();
      await field.evaluate(element => element.dispatchEvent(new FocusEvent('focusout', { bubbles: true })));
    }, actionEdit(ids.url, actions => { actions[0].url = 'https://example.test/composed'; }));

    await roundTrip('interaction-action-type', () => open(ids.ordered), async () => {
      await control('[data-prototype-interaction-action-select="1"]').click(); await choose('action', 'URL');
    }, actionEdit(ids.ordered, actions => { actions[1] = { connectionType: 'URL', url: '', openInNewTab: true }; }));
    await roundTrip('interaction-ordered-append', () => open(ids.ordered), async () => {
      const before = await records(), beforeCursor = cursor(await savedScene());
      await control('[data-prototype-interaction-action-add]').click(); await settle();
      assert.equal(await control('[data-prototype-interaction-action-select="3"]').count(), 1, 'Separate provisional fourth card is painted');
      await equal(before, 'Add is a private ordered append draft'); await sameCursor(beforeCursor, 'Append draft adds no history');
      await choose('action', 'URL');
    }, actionEdit(ids.ordered, actions => { actions.push({ connectionType: 'URL', url: '', openInNewTab: true }); }));
    await roundTrip('interaction-ordered-remove', () => open(ids.ordered), async () => {
      await control('[data-prototype-interaction-action-remove="1"]').click(); await settle();
    }, actionEdit(ids.ordered, actions => { actions.splice(1, 1); }));
    await roundTrip('interaction-ordered-move', () => open(ids.ordered), async () => {
      await control('[data-prototype-interaction-action-move="1"][data-prototype-interaction-action-index="0"]').click(); await settle();
      await focused(control('[data-prototype-interaction-action-select="1"]'), 'Moved root action receives its new-index focus');
      assert.equal(await control('[data-prototype-interaction-action-select="1"]').getAttribute('aria-pressed'), 'true');
    }, actionEdit(ids.ordered, actions => { const [first] = actions.splice(0, 1); actions.splice(1, 0, first); }));
    await roundTrip('interaction-ordered-pointer-reorder', () => open(ids.ordered), async () => {
      await page.evaluate(() => {
        const events = [], types = ['dragstart', 'pointercancel', 'dragover', 'drop', 'dragend'];
        const observe = event => events.push({ type: event.type, target: event.target?.closest?.('[data-prototype-interaction-action-drag]')?.getAttribute('data-prototype-interaction-action-drag') || null });
        types.forEach(type => document.addEventListener(type, observe, true));
        window.__prototypeInteractionQaDragObservation = { events, cleanup: () => types.forEach(type => document.removeEventListener(type, observe, true)) };
      });
      const source = control('[data-prototype-interaction-action-drag="0"]'), target = control('[data-prototype-interaction-action-drop-index="2"]');
      const bounds = await target.boundingBox(); assert.ok(bounds);
      await source.dragTo(target, { targetPosition: { x: Math.min(100, bounds.width - 2), y: bounds.height - 3 } }); await settle();
      const observed = await page.evaluate(() => { const observation = window.__prototypeInteractionQaDragObservation;
        observation.cleanup();delete window.__prototypeInteractionQaDragObservation;return observation.events; });
      await emitArtifact('native-html-drag-events.json', JSON.stringify(observed, null, 2));
      assert.ok(observed.some(event => event.type === 'dragstart') && observed.some(event => event.type === 'drop')
        && observed.some(event => event.type === 'dragend'), 'Real native HTML drag start/drop/end owns the command');
      await focused(control('[data-prototype-interaction-action-select="2"]'), 'Real HTML reorder focuses the moved root action at its exact final index');
      assert.equal(await control('[data-prototype-interaction-action-select="2"]').getAttribute('aria-pressed'), 'true');
    }, actionEdit(ids.ordered, actions => { actions.push(actions.shift()); }));
    await roundTrip('interaction-flush-own-field-before-selection', () => open(ids.ordered), async () => {
      await control('[data-prototype-interaction-action-select="0"]').click();
      await control('[data-prototype-interaction-link]').fill('https://example.test/flush');
      await control('[data-prototype-interaction-action-select="1"]').click(); await settle();
      assert.equal(await control('[data-prototype-interaction-action-select="1"]').getAttribute('aria-pressed'), 'true', 'Own field flush permits its exact next action selection');
      await focused(control('[data-prototype-interaction-action-select="1"]'), 'Own flushed selection retains the exact selected-action focus');
    }, actionEdit(ids.ordered, actions => { actions[0].url = 'https://example.test/flush'; }));

    await roundTrip('interaction-condition-variable', () => open(ids.conditional), async () => {
      await control('[data-prototype-conditional-variable]').selectOption(ids.boolean); await settle();
    }, actionEdit(ids.conditional, actions => { actions[0].conditionalBlocks[0].condition = interactionQaCondition(ids.boolean, 'BOOLEAN', true); }));
    await roundTrip('interaction-condition-operator', () => open(ids.conditional), async () => {
      await control('[data-prototype-conditional-operator]').selectOption('GREATER_THAN'); await settle();
    }, actionEdit(ids.conditional, actions => { actions[0].conditionalBlocks[0].condition = interactionQaCondition(ids.number, 'FLOAT', 2.5, 'GREATER_THAN'); }));
    await roundTrip('interaction-condition-number', () => open(ids.conditional), () => fill('[data-prototype-conditional-value]', '8.5'),
      actionEdit(ids.conditional, actions => { actions[0].conditionalBlocks[0].condition = interactionQaCondition(ids.number, 'FLOAT', 8.5); }));
    for (const index of [0, 1]) {
      const label = index === 0 ? 'then' : 'else';
      await roundTrip(`interaction-${label}-link`, () => open(ids.conditional), () => fill(
        `[data-prototype-conditional-branch="${index}"] [data-prototype-conditional-branch-link="${index}"][data-prototype-conditional-branch-action-index="0"]`, `https://example.test/${label}-edited`),
      actionEdit(ids.conditional, actions => { actions[0].conditionalBlocks[index].actions[0].url = `https://example.test/${label}-edited`; }));
      await roundTrip(`interaction-${label}-append`, () => open(ids.conditional), async () => {
        const before = await records(), beforeCursor = cursor(await savedScene());
        await branch(index).locator(`[data-prototype-conditional-branch-add="${index}"]`).click(); await settle();
        await equal(before, `${label}: append draft cannot author`); await sameCursor(beforeCursor, `${label}: append draft has no history`);
        await chooseBranchAction(index, 2, 'BACK');
      }, actionEdit(ids.conditional, actions => { actions[0].conditionalBlocks[index].actions.push({ connectionType: 'BACK' }); }));
      await roundTrip(`interaction-${label}-move`, () => open(ids.conditional), async () => {
        await branch(index).locator('[data-prototype-conditional-branch-action-move="1"][data-prototype-conditional-branch-action-index="0"]').click(); await settle();
        await focused(branchAction(index, 1), `${label}: moved child receives its exact branch/new-index Select focus`);
      }, actionEdit(ids.conditional, actions => { const entries = actions[0].conditionalBlocks[index].actions; [entries[0], entries[1]] = [entries[1], entries[0]]; }));
      await roundTrip(`interaction-${label}-remove`, () => open(ids.conditional), async () => {
        await branch(index).locator('[data-prototype-conditional-branch-action-remove="1"]').click(); await settle();
      }, actionEdit(ids.conditional, actions => { actions[0].conditionalBlocks[index].actions.splice(1, 1); }));
    }

    await roundTrip('interaction-variable-number', () => open(ids.variable), () => fill('[data-prototype-interaction-variable-value]', '14.75'),
      actionEdit(ids.variable, actions => { actions[0].variableValue = { type: 'FLOAT', resolvedType: 'FLOAT', numberValue: 14.75 }; }));
    await roundTrip('interaction-variable-mode', () => open(ids.mode), () => choose('variable-mode', 'qa-mode-dark'),
      actionEdit(ids.mode, actions => { actions[0].variableModeId = 'qa-mode-dark'; }));
    await roundTrip('interaction-media-timestamp', () => open(ids.media), () => fill('[data-prototype-interaction-media-time]', '00:03.50'),
      actionEdit(ids.media, actions => { actions[0].mediaSkipToTime = 3.5; }));
    await open(ids.media); const invalidBefore = await records(), invalidCursor = cursor(await savedScene());
    await fill('[data-prototype-interaction-media-time]', '00:03.500');
    await equal(invalidBefore, 'Native media timestamp grammar rejects a three-digit fraction');
    await sameCursor(invalidCursor, 'Invalid native media timestamp has no history'); await close();
    checks.push('native media timestamp grammar is preserved, invalid timestamp has no record/history write');

    await roundTrip('interaction-transition-choice', () => open(ids.transition), () => choose('transition', 'SMART_ANIMATE'),
      actionEdit(ids.transition, actions => { actions[0].transitionType = 'SMART_ANIMATE'; }));
    await roundTrip('interaction-transition-duration', () => open(ids.transition), () => fill('[data-prototype-interaction-duration]', '650ms'),
      actionEdit(ids.transition, actions => { actions[0].transitionDuration = 0.65; }));
    await roundTrip('interaction-transition-easing', () => open(ids.transition), () => choose('easing', 'LINEAR'),
      actionEdit(ids.transition, actions => { actions[0].easingType = 'LINEAR'; delete actions[0].easingFunction; }));
    await roundTrip('interaction-transition-bezier', () => open(ids.transition), () => fill('[data-prototype-interaction-easing-function]', '0.1, 0.2, 0.8, 0.9'),
      actionEdit(ids.transition, actions => { actions[0].easingFunction = [0.1, 0.2, 0.8, 0.9]; }));
    await roundTrip('interaction-transition-bezier-flip', () => open(ids.transition), async () => {
      await control('[data-prototype-interaction-easing-flip]').click(); await settle();
    }, actionEdit(ids.transition, actions => { actions[0].easingFunction = [0.75, 0, 0.75, 0.9]; }));
    await roundTrip('interaction-state-reset-scroll', () => open(ids.transition), async () => {
      await control('[data-prototype-interaction-state-toggle]').click();
      await control('[data-prototype-interaction-reset-scroll-position]').uncheck(); await settle();
    }, actionEdit(ids.transition, actions => { actions[0].preserveScroll = true; }));
    await roundTrip('interaction-state-reset-video', () => open(ids.transition), async () => {
      await control('[data-prototype-interaction-state-toggle]').click();
      await control('[data-prototype-interaction-reset-video-state]').check(); await settle();
    }, actionEdit(ids.transition, actions => { actions[0].resetVideoPosition = true; }));
    await roundTrip('interaction-legacy-state-upgrade', () => open(ids.legacyState), async () => {
      assert.equal(await control('.prototype-interaction-legacy-state-panel').count(), 1);
      assert.equal(await control('[data-prototype-interaction-state-update]').isDisabled(), false);
      await control('[data-prototype-interaction-state-update]').click(); await settle();
      assert.equal(await control('.prototype-interaction-legacy-state-panel').count(), 0, 'Actual native Update retires the legacy warning');
      assert.equal(await control('[data-prototype-interaction-state-toggle]').getAttribute('aria-expanded'), 'true', 'Accepted native Update preserves expanded State');
      assert.equal(await control('.prototype-interaction-state-panel').count(), 1);
      assert.equal(await control('[data-prototype-interaction-reset-scroll-position]').count(), 1);
      assert.equal(await control('[data-prototype-interaction-reset-video-state]').count(), 1);
    }, before => edited(before, next => { interaction(next, ids.legacyState).stateManagementVersion = 1; }), { reload: true });

    await roundTrip('interaction-overlay-position', () => open(ids.overlayConfig), () => choose('overlay-position', 'TOP_LEFT'),
      before => edited(before, next => { node(next, ids.overlayTarget).overlayPositionType = 'TOP_LEFT'; }));
    await roundTrip('interaction-overlay-close-outside', () => open(ids.overlayConfig), async () => {
      await control('[data-prototype-overlay-close-outside]').check(); await settle();
    }, before => edited(before, next => { node(next, ids.overlayTarget).overlayBackgroundInteraction = 'CLOSE_ON_CLICK_OUTSIDE'; }));
    await roundTrip('interaction-overlay-background-toggle', () => open(ids.overlayConfig), async () => {
      await control('[data-prototype-overlay-background-enabled]').uncheck(); await settle();
    }, before => edited(before, next => { node(next, ids.overlayTarget).overlayBackgroundAppearance.backgroundType = 'NONE'; }));
    await roundTrip('interaction-overlay-opacity', () => open(ids.overlayConfig), () => fill('[data-prototype-overlay-background-opacity]', '40'),
      before => edited(before, next => { node(next, ids.overlayTarget).overlayBackgroundAppearance = {
        backgroundType: 'SOLID_COLOR', backgroundColor: 'rgba(0, 0, 0, 0.4)',
      }; }));
    await roundTrip('interaction-overlay-color-single-terminal', () => open(ids.overlayConfig), async () => {
      const field = control('[data-prototype-overlay-background-color]'), before = await records(), beforeCursor = cursor(await savedScene());
      await field.focus();
      for (const value of ['#112233', '#336699']) await field.evaluate((element, next) => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(element, next);
        element.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertReplacementText' }));
      }, value);
      await equal(before, 'Repeated color Input is draft-only'); await sameCursor(beforeCursor, 'Color inputs do not add history');
      await field.dispatchEvent('change'); await settle();
      await equal(edited(before, next => { node(next, ids.overlayTarget).overlayBackgroundAppearance = {
        backgroundType: 'SOLID_COLOR', backgroundColor: 'rgba(51, 102, 153, 0.25)',
      }; }), 'Native color Change commits without requiring a later Blur');
      await field.evaluate(element => element.blur()); await settle();
    }, before => edited(before, next => { node(next, ids.overlayTarget).overlayBackgroundAppearance = {
      backgroundType: 'SOLID_COLOR', backgroundColor: 'rgba(51, 102, 153, 0.25)',
    }; }));

    await roundTrip('interaction-overlay-destination-atomic', () => open(ids.overlay), () => choose('destination', 'qa-frame-b'),
      actionEdit(ids.overlay, (actions, next) => {
        actions[0].destinationId = 'qa-frame-b';
        Object.assign(node(next, 'qa-frame-b'), { destinationIsOverlay: true, overlayPositionType: 'CENTER',
          overlayBackgroundInteraction: 'NONE', overlayBackgroundAppearance: { backgroundType: 'NONE', backgroundColor: 'rgba(0, 0, 0, 0.25)' } });
      }), { reload: true });
    await roundTrip('interaction-first-navigate-flow-atomic', () => open(ids.flow, ids.flowSource), () => choose('destination', 'qa-frame-b'),
      actionEdit(ids.flow, (actions, next) => {
        actions[0].destinationId = 'qa-frame-b'; node(next, ids.flowSource).prototypeStartingPoint = { name: 'Flow 1' };
      }, ids.flowSource), { reload: true });

    // UI-only State and Shift transitions cannot move the native cursor.
    await open('qa-interaction-a'); const stateBefore = await records(), stateCursor = cursor(await savedScene());
    const stateToggle = control('[data-prototype-interaction-state-toggle]');
    assert.equal(await stateToggle.count(), 1); await stateToggle.click(); assert.equal(await stateToggle.getAttribute('aria-expanded'), 'true');
    await capture('interaction-state-expanded'); await stateToggle.click();
    await dialog.focus(); await page.keyboard.down('Shift'); await settle(); assert.equal(await dialog.getAttribute('aria-hidden'), 'true');
    await page.keyboard.up('Shift'); await settle(); assert.notEqual(await dialog.getAttribute('aria-hidden'), 'true');
    await page.keyboard.down('Shift'); await settle(); assert.equal(await dialog.getAttribute('aria-hidden'), 'true');
    await page.evaluate(() => window.dispatchEvent(new Event('blur'))); await settle();
    assert.notEqual(await dialog.getAttribute('aria-hidden'), 'true', 'Window Blur clears the held private Shift hide');
    await page.keyboard.up('Shift'); await settle(); assert.notEqual(await dialog.getAttribute('aria-hidden'), 'true', 'Late Shift release cannot re-hide the dialog');
    await capture('interaction-shift-window-blur-reset');
    await equal(stateBefore, 'State and Shift remain private UI'); await sameCursor(stateCursor, 'State and Shift have no history');
    await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'detached' }); checks.push('State/Shift/Escape stay private and preserve the native cursor');

    await select(ids.source); const canvasBefore = await records(), canvasCursor = cursor(await savedScene());
    const wire = page.locator(`[data-prototype-connection-select="true"][data-prototype-connection-source="${ids.source}"][data-prototype-connection-interaction="${ids.overlayConfig}"]`);
    await wire.waitFor({ state: 'visible' });
    await wire.focus();
    const focusedWire = await wire.elementHandle(); assert.ok(focusedWire);
    await layer('qa-frame-b').locator('.layer-name').hover(); await settle();
    assert.equal(await focusedWire.evaluate(element => element.isConnected && document.activeElement === element), true,
      'Unchanged native connection chrome preserves the focused wire during a real Layers hover refresh');
    await focusedWire.dispose();
    const canvasPoint = await wire.evaluate(element => {
      const local = element.getPointAtLength(element.getTotalLength() * 0.6), matrix = element.getScreenCTM();
      if (!matrix) throw Error('Native connection has no screen transform');
      const screen = new DOMPoint(local.x, local.y).matrixTransform(matrix); return { x: screen.x, y: screen.y };
    });
    await page.mouse.click(canvasPoint.x, canvasPoint.y); await dialog.waitFor({ state: 'visible' }); await settle(); await owner({ canvas: true });
    const canvasAnchor = control('[data-prototype-interaction-editor-canvas-anchor]');
    // The visual triangle is a sibling of the dialog in the same React portal.
    const anchor = portal.locator('[data-prototype-interaction-editor-canvas-anchor]');
    assert.equal(await anchor.count(), 1, 'Actual canvas click publishes one React canvas anchor');
    assert.equal(await canvasAnchor.count(), 0, 'Anchor is carried separately from the measured dialog');
    const anchorLeft = await anchor.evaluate(element => Number.parseFloat(element.style.left));
    assert.ok(Math.abs(anchorLeft - canvasPoint.x) < 1, 'React preserves the exact scalar canvas click anchor');
    await equal(canvasBefore, 'Canvas wire inspection cannot author'); await sameCursor(canvasCursor, 'Canvas inspection has no history');
    await capture('interaction-canvas-anchor'); await control('[data-prototype-interaction-editor-close]').click(); await settle();
    checks.push('actual native canvas wire opens the sole React dialog with exact scalar triangle anchor');

    // Selection ingress is intentionally foreign to the old opening. Hold a
    // composing draft so outside-close cannot flush it before that ingress.
    await open(ids.url); const staleBefore = await records(), staleCursor = cursor(await savedScene());
    const heldField = await control('[data-prototype-interaction-link]').elementHandle(); assert.ok(heldField);
    await heldField.focus(); await heldField.dispatchEvent('compositionstart', { data: '' });
    await control('[data-prototype-interaction-link]').fill('https://example.test/stale');
    await select('qa-frame-b'); await dialog.waitFor({ state: 'detached' });
    await heldField.evaluate(element => {
      element.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'stale' }));
      element.dispatchEvent(new InputEvent('input', { bubbles: true, data: 'late', inputType: 'insertText' }));
      element.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
    }); await heldField.dispose(); await settle();
    await equal(staleBefore, 'Stale composing field cannot write after a real layer selection'); await sameCursor(staleCursor, 'Late field events cannot add history');
    await capture('interaction-stale-selection'); checks.push('real selection retires old field authority and late IME/Input/Blur/Enter');

    await open(ids.ordered); const staleDragBefore = await records(), staleDragCursor = cursor(await savedScene());
    const oldSource = await control('[data-prototype-interaction-action-drag="0"]').elementHandle();
    const oldTarget = await control('[data-prototype-interaction-action-drop-index="2"]').elementHandle();
    assert.ok(oldSource && oldTarget);
    await oldSource.evaluate(element => element.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() })));
    await select('qa-frame-b'); await dialog.waitFor({ state: 'detached' });
    await oldTarget.evaluate(element => {
      const dataTransfer = new DataTransfer();
      element.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer, clientY: 999 }));
      element.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer, clientY: 999 }));
    }); await oldSource.dispose(); await oldTarget.dispose(); await settle();
    await equal(staleDragBefore, 'Stale dragged opening cannot reorder the new selection'); await sameCursor(staleDragCursor, 'Stale Drop cannot add history');
    checks.push('selection retires private drag authority before late Drop');

    // A final authored URL is kept across a real reload. Its complete native
    // records and complete Undo/Redo stacks survive, then one Undo restores all.
    await roundTrip('interaction-final-reload', () => open(ids.url), () => fill('[data-prototype-interaction-link]', 'https://example.test/reloaded'),
      actionEdit(ids.url, actions => { actions[0].url = 'https://example.test/reloaded'; }), { reload: true });
    await equal(baseline, 'All editable fixture records are restored after complete cases');

    if (checkAdvanced) {
      await close();
      await checkAdvanced({ page, fixture, checks, shot, emitArtifact });
      await equal(baseline, 'Advanced cases restore the complete editable fixture');
    }

    await close(); await page.context().addInitScript(installPrototypeReactQaReadonlyServices);
    const viewerUrl = new URL(original); viewerUrl.searchParams.set('doc', PROTOTYPE_QA_VIEW_DOCUMENT);
    await page.goto(viewerUrl.href); await settle(); await page.locator('[data-inspector-tab="prototype"]').click(); await settle();
    await eventually(() => page.evaluate(() => window.FigmaViewerSessionAccess?.role), role => role === 'viewer', 'Readonly role is installed by the actual loader');
    await open(ids.ordered); const readonlyBefore = await records(), readonlyCursor = cursor(await savedScene());
    await control('[data-prototype-interaction-action-select="1"]').click(); await settle();
    assert.equal(await control('[data-prototype-interaction-action-select="1"]').getAttribute('aria-pressed'), 'true', 'Readonly actions remain inspectable');
    await focused(control('[data-prototype-interaction-action-select="1"]'), 'Readonly action selection retains its accepted UI focus');
    for (const selector of ['[data-prototype-interaction-menu="trigger"]', '[data-prototype-interaction-menu="action"]', '[data-prototype-interaction-action-add]',
      '[data-prototype-interaction-action-remove="1"]', '[data-prototype-interaction-action-move="-1"][data-prototype-interaction-action-index="1"]'])
      assert.equal(await control(selector).isDisabled(), true, `${selector}: readonly mutation capability is blocked`);
    assert.equal(await control('[data-prototype-interaction-action-drag="1"]').getAttribute('draggable'), 'false');
    await control('[data-prototype-interaction-action-select="0"]').click(); await settle();
    const readonlyField = control('[data-prototype-interaction-link]'); assert.equal(await readonlyField.isDisabled(), true);
    // Synthetic input attempts are delivered to the actual mounted disabled
    // component; there is no permission or runtime override in this harness.
    await readonlyField.evaluate(element => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(element, 'https://example.test/forbidden');
      element.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
      element.dispatchEvent(new Event('change', { bubbles: true }));
      element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true }));
    }); await settle(); await dialog.focus();
    await page.keyboard.down('Shift'); await settle(); assert.equal(await dialog.getAttribute('aria-hidden'), 'true');
    await page.evaluate(() => window.dispatchEvent(new Event('blur'))); await settle();
    assert.notEqual(await dialog.getAttribute('aria-hidden'), 'true', 'Readonly Blur clears private Shift hide without a writer');
    await page.keyboard.up('Shift'); await settle(); assert.notEqual(await dialog.getAttribute('aria-hidden'), 'true');
    await equal(readonlyBefore, 'Readonly Shift/Blur remains private UI'); await sameCursor(readonlyCursor, 'Readonly Shift/Blur adds no history');
    await capture('interaction-readonly-shift-blur-reset'); await close();
    await equal(readonlyBefore, 'Readonly controls cannot alter full records'); await sameCursor(readonlyCursor, 'Readonly attempted input cannot add history');
    const transport = await page.evaluate(() => window.__prototypeAtomicQaReadonlyTransport);
    assert.ok(transport?.calls.some(call => call.method === 'GET' && call.path.endsWith(`/documents/${PROTOTYPE_QA_VIEW_DOCUMENT}`)));
    assert.deepEqual(transport.unexpected, [], 'No unknown readonly transport or mutation ACK');
    await capture('interaction-readonly'); checks.push('actual viewer loader role, readonly inspection, disabled mutation/drag/input, exact unchanged records/history');
    await emitArtifact('readonly-transport.json', JSON.stringify(transport, null, 2));
    assert.deepEqual(warnings, [], 'No swallowed Prototype operation failures');
  } catch (error) { failure = String(error?.stack || error); throw error; }
  finally {
    page.off('console', onConsole);
    await emitArtifact('interaction-outcomes.json', JSON.stringify({ phase, failure, warnings, checks, outcomes, provisionalAllocations,
      covered: { triggers: ['DRAG', 'AFTER_TIMEOUT', 'ON_KEY_DOWN'],
        actionFamilies: ['NAVIGATE', 'BACK', 'URL', 'SET_VARIABLE', 'SET_VARIABLE_MODE', 'CONDITIONAL', 'OVERLAY', 'CLOSE_OVERLAY', 'SET_MEDIA_TIME'],
        controls: ['field drafts/Enter/Escape/IME queued Blur', 'ordered root append/select/remove/move/pointer reorder',
          'Then/Else variable/operator/number/link/append/move/remove and exact child Select focus', 'keyboard chord', 'legacy State upgrade preserving expansion', 'State/Shift/window Blur/editable and readonly release',
          'native root select/move/HTML reorder focus', 'main row/Add/provisional Close/next opening/return focus',
          'duration/easing/Bezier/flip/reset scroll/reset video', 'overlay position/outside/background/color/opacity', 'actual canvas wire/anchor',
          'overlay destination initialization', 'first Navigate Flow', 'real readonly loader', 'foreign layer selection and stale Drop', 'full persisted records/native cursor/Reload/Undo/Redo'] },
      limits: ['private synthetic manifest only; no human document, human browser, 8123, external request or mutation ACK',
        'catalog presence is not full behavioral coverage of all 18 action families',
        'advanced authoring, when requested, is recorded separately in interaction-advanced-outcomes.json with its own results and limits',
        'neither suite proves complete imported timelines, runtime media/audio playback or an exhaustive overlay matrix',
        'persisted Page fields follow the native persistence schema, not arbitrary decoder-only metadata',
        'provisional Add allocation IDs are observed literally in separate evidence, then fully rolled back before paired captures; no allocation IDs are normalized',
        'Shift Blur exercises the real mounted window event handler through a dispatched UI lifecycle event, not operating-system app focus',
        'readonly transport tests local loader/editor authority, not provider/server authorization or collaborative realtime',
        'screenshots prove the bounded local rendered state, not live Figma parity or a quantified latency/launch claim'],
    }, null, 2));
  }
}
