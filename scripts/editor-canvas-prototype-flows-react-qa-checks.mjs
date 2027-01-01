import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { PROTOTYPE_QA_NAME, PROTOTYPE_QA_MARKER, PROTOTYPE_QA_MANIFEST, PROTOTYPE_QA_VIEW_DOCUMENT,
  CANVAS_FLOW_QA_MARKER, CANVAS_FLOW_QA_IDS as ids, prototypeReactQaUrl,
  materializeCanvasPrototypeFlowsReactQaRecords, installPrototypeReactQaReadonlyServices } from './editor-canvas-prototype-flows-react-qa-fixture.mjs';

const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
const clone = value => structuredClone(value);
const node = (records, id) => records.documents.find(record => record.id === id);
const cursor = scene => ({ undo: scene?.historyState?.undo || [], redo: scene?.historyState?.redo || [] });
const edited = (records, edit) => { const next = clone(records);edit(next);return next; };

/** Mounted UI and native loader/lifecycle events only. The public runtime API
 * is used for observations/projection, never mutation or fake acknowledgments. */
export async function checkCanvasPrototypeFlowsReactQa({ page, fixture, checks, shot, emitArtifact, expectReact = true }) {
  const original = prototypeReactQaUrl(page.url()), outcomes = [], warnings = [], geometry = [];
  const qualifications = [
    'Private Chromium fixture only; not a performance, realtime, backend access-control, renderer parity or complete Editor/launch claim.',
    'IME and cancellation/suppression use declared DOM composition/pointer/window lifecycle events; this does not prove every OS IME or physical input device.',
    'Equality proves complete document records, the native persisted Page schema, locals and declared persisted Motion owners. Additional raw scene fields and full history are retained in artifacts; raw scene equality is not claimed. No clock or allocation fields are stripped.',
    'Actor/access ABA, every page/tab/local-tool/history/realtime ingress, clipping/culling combinations and every drag destination permutation remain covered by separate contracts or unmeasured here.',
    'Mounted foreign active rename retirement and Hand/Space pan while composing are not exercised here. Pan/zoom continuity uses a noncomposing draft; Undo/Redo proves full record restoration and entry counts, whereas unchanged/cold-reload cases compare full history arrays.',
    'Inline preview retains the native /design/ child route and can retain hidden empty static Flow containers. No visible or interactive Flow authoring UI is allowed there. Complete /proto/ shell pruning is a separate contract.',
  ];
  if (!expectReact) qualifications.push('Legacy baseline runs common mounted routes; React opening/caret continuity, composition lease and retained-node denial cases are explicitly omitted. Non-unit drag geometry is observed as an intentional correction, not assumed equivalent.');
  assert.equal(fixture.meta.migration_fixture, PROTOTYPE_QA_MARKER);
  assert.equal(fixture.meta.canvas_flow_fixture, CANVAS_FLOW_QA_MARKER);
  assert.deepEqual(await (await page.request.get(new URL(PROTOTYPE_QA_MANIFEST, original).href)).json(), fixture);
  const onConsole = message => { if (message.type() === 'warning' && /Canvas.*Flow.*failed|canvas flow.*failed|prototype operation|prototype command/i.test(message.text())) warnings.push(message.text()); };
  page.on('console', onConsole);
  let phase = 'bootstrap', failure = null;
  const badge = id => page.locator(`[data-prototype-flow-starting-point-badge="${id}"]`);
  const label = id => page.locator(`[data-prototype-flow-starting-point-name-label="${id}"]`);
  const input = id => page.locator(`[data-prototype-flow-starting-point-name-input="${id}"]`);
  const layer = id => page.locator(`#sidebar-panel .layer-row[data-node-id="${id}"]`);
  const focusTarget = page.locator('.viewer-canvas-focus-target[role="application"]');
  const settle = async () => {
    await page.waitForFunction(() => {
      if (document.body.classList.contains('viewer-loading-error')) throw Error(document.getElementById('viewer-loading-error')?.textContent);
      const viewport = document.getElementById('viewport');
      return document.body.classList.contains('viewer-ready') && window.FigmaViewerRuntime
        && viewport?.getAttribute('aria-busy') !== 'true' && !viewport?.classList.contains('is-page-switch-settling');
    }, null, { timeout: 45000 });
    await page.evaluate(async () => { await document.fonts.ready;await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
  };
  const state = () => page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot());
  const savedScene = async () => {
    const location = prototypeReactQaUrl(page.url(), { viewer: new URL(page.url()).searchParams.has('doc') });
    const identity = location.searchParams.has('doc') ? `document:${location.searchParams.get('doc')}` : new URL(PROTOTYPE_QA_MANIFEST, location).href;
    return page.evaluate(({ key, name }) => [localStorage, sessionStorage].map(storage => {
      try { return JSON.parse(storage.getItem(key)); } catch { return null; }
    }).filter(value => value?.fileName === name).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null,
    { key: `figma-viewer:local-scene:${identity}`, name: PROTOTYPE_QA_NAME });
  };
  const records = async () => materializeCanvasPrototypeFlowsReactQaRecords(fixture, await savedScene());
  const eventually = async (read, accept, message) => {
    const deadline = Date.now() + 15000;let value;
    do { value = await read();if (accept(value)) return value;await page.waitForTimeout(50); } while (Date.now() < deadline);
    assert.fail(`${message}: ${JSON.stringify(value).slice(0, 16000)}`);
  };
  const equal = (expected, message) => eventually(records, value => isDeepStrictEqual(value, expected), message);
  const ensurePrototype = async () => {
    if (!await page.locator('#inspector-body .design-panel.prototype-panel').count()) await page.locator('[data-inspector-tab="prototype"]').click();
    await settle();
  };
  const capture = async name => {
    phase = name;await settle();
    outcomes.push({ name, state: await state(), records: await records(), rawScene: await savedScene(),
      dom: await page.evaluate(() => ({ focus: document.activeElement?.outerHTML || null,
        carrier: document.getElementById('editor-prototype-flow-carrier')?.outerHTML || null,
        nativeBadges: Array.from(document.querySelectorAll('#scene-stage-content [data-prototype-flow-starting-point-badge]')).map(element => element.outerHTML),
        input: Array.from(document.querySelectorAll('[data-prototype-flow-starting-point-name-input]')).map(element => ({ nodeId: element.dataset.prototypeFlowStartingPointNameInput,
          value: element.value, start: element.selectionStart, end: element.selectionEnd, focused: element === document.activeElement })) })) });
    await shot(name);
  };
  const selectLayer = async id => {
    const ancestors = [];let current = fixture.nodes.find(item => item.id === id);
    while (current?.parentId && fixture.nodes.some(item => item.id === current.parentId)) { ancestors.unshift(current.parentId);current = fixture.nodes.find(item => item.id === current.parentId); }
    for (const ancestor of ancestors) {
      const row = layer(ancestor);
      if (await row.getAttribute('aria-expanded') !== 'true' && await row.locator('[data-toggle-id]').count()) await row.locator('[data-toggle-id]').click();
    }
    await layer(id).locator('.layer-name').click();await settle();assert.equal((await state()).selectedId, id);
  };
  const start = async (id = ids.alpha) => {
    await ensurePrototype();await label(id).dblclick();await input(id).waitFor({ state: 'visible' });await settle();
    assert.equal(await page.locator('[data-prototype-flow-starting-point-name-input]').count(), 1, 'One actual opening input');
    assert.equal(await input(id).evaluate(element => element === document.activeElement), true, 'Accepted opening receives focus');
    assert.equal((await state()).selectedId, id, 'Opening owns the acknowledged native selection');
    return input(id);
  };
  const closed = async () => { await page.locator('[data-prototype-flow-starting-point-name-input]').waitFor({ state: 'hidden' });await settle(); };
  const history = async redo => { await focusTarget.focus();await page.keyboard.press(`${modifier}+${redo ? 'Shift+' : ''}z`);await settle();await ensurePrototype(); };
  const unchanged = async (name, invoke) => {
    phase = name;const before = await records(), beforeCursor = cursor(await savedScene());
    await invoke();await settle();await equal(before, `${name}: complete records`);
    assert.deepEqual(cursor(await savedScene()), beforeCursor, `${name}: complete native history unchanged`);
    await capture(name);checks.push(name);
  };
  const roundTrip = async (name, invoke, update, { reload = false } = {}) => {
    phase = name;const before = await records(), beforeCursor = cursor(await savedScene());
    await invoke();await settle();const after = await equal(edited(before, update), `${name}: complete authored records`);
    assert.notDeepEqual(after, before, `${name} performs a meaningful native change`);
    const authored = cursor(await savedScene());assert.equal(authored.undo.length, beforeCursor.undo.length + 1, `${name}: one native history entry`);assert.equal(authored.redo.length, 0);
    await capture(name);
    if (reload) {
      await page.reload();await settle();await ensurePrototype();await equal(after, `${name}: cold reload complete records`);
      assert.deepEqual(cursor(await savedScene()), authored, `${name}: cold reload complete native history`);await capture(`${name}-reload`);
    }
    await history(false);await equal(before, `${name}: complete Undo`);assert.equal(cursor(await savedScene()).undo.length, beforeCursor.undo.length);await capture(`${name}-undo`);
    await history(true);await equal(after, `${name}: complete Redo`);assert.equal(cursor(await savedScene()).undo.length, beforeCursor.undo.length + 1);await capture(`${name}-redo`);
    await history(false);await equal(before, `${name}: cleanup Undo`);checks.push(name);
  };
  const center = async target => { const box = await target.boundingBox();assert.ok(box && box.width > 0 && box.height > 0, 'Mounted pointer target has actual visible bounds');return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; };
  const worldPoint = async (x, y) => {
    const result = await page.evaluate(({ x, y }) => window.FigmaViewerRuntime.clientPointFromWorld(x, y), { x, y });
    assert.ok(Number.isFinite(result.clientX) && Number.isFinite(result.clientY));
    const box = await page.locator('#viewport').boundingBox();assert.ok(box && result.clientX > box.x && result.clientX < box.x + box.width && result.clientY > box.y && result.clientY < box.y + box.height, 'Native projected drop point is inside the real viewport');
    return { x: result.clientX, y: result.clientY };
  };
  const beginDrag = async (id = ids.alpha) => {
    await label(id).evaluate(element => element.addEventListener('pointerdown', event => {
      window.__canvasFlowQaPointer = { pointerId: event.pointerId, button: event.button, clientX: event.clientX, clientY: event.clientY };
    }, { once: true, capture: true }));
    const point = await center(label(id));await page.mouse.move(point.x, point.y);await page.mouse.down();
    return { ...point, pointer: await page.evaluate(() => window.__canvasFlowQaPointer) };
  };
  const zoom = async action => {
    await page.locator('#inspector-zoom-trigger').click();await page.locator(`[data-zoom-menu-action="${action}"]`).click();await settle();
  };
  const preview = async (name, id = ids.alpha) => {
    await unchanged(name, async () => {
      await page.locator(`[data-prototype-flow-starting-point-preview="${id}"]`).click();await page.locator('#prototype-inline-preview').waitFor({ state: 'visible' });
      await page.waitForFunction(() => {
        const host = document.getElementById('prototype-inline-preview'), child = document.getElementById('prototype-inline-preview-frame')?.contentDocument;
        return host?.dataset.prototypePreviewLoadState === 'ready' && child?.body.classList.contains('viewer-ready')
          && child.getElementById('viewer-loading-skeleton')?.hidden === true && child.querySelector('.app')?.classList.contains('prototype-playback-active');
      }, null, { timeout: 45000 });
      await page.evaluate(() => new Promise(resolve => { const child = document.getElementById('prototype-inline-preview-frame').contentWindow;child.requestAnimationFrame(() => child.requestAnimationFrame(resolve)); }));
      const evidence = await page.evaluate(() => {
        const frame = document.getElementById('prototype-inline-preview-frame'), child = frame.contentDocument;
        return { src: frame.src, loadState: document.getElementById('prototype-inline-preview').dataset.prototypePreviewLoadState,
          parentPlayer: document.querySelector('.app').classList.contains('prototype-playback-active'), childPlayer: child.querySelector('.app').classList.contains('prototype-playback-active'),
          childFlowCarriers: child.querySelectorAll('#editor-prototype-flow-carrier, #editor-prototype-flow-root').length,
          childFlowAuthoringControls: child.querySelectorAll('[data-editor-prototype-flows], [data-prototype-flow-starting-point-badge], [data-prototype-flow-starting-point-name-label], [data-prototype-flow-starting-point-name-input], [data-prototype-flow-starting-point-preview]').length,
          childFlowContainers: Array.from(child.querySelectorAll('#editor-prototype-flow-carrier')).map(carrier => ({ hidden: carrier.hidden,
            display: child.defaultView.getComputedStyle(carrier).display, clientRects: carrier.getClientRects().length,
            rootChildren: carrier.querySelector('#editor-prototype-flow-root')?.childElementCount || 0,
            rootText: carrier.querySelector('#editor-prototype-flow-root')?.textContent || '' })) };
      });
      const url = new URL(evidence.src);assert.equal(url.origin, original.origin);assert.equal(url.pathname, '/design/', 'Native inline preview retains the editor route and enters its player surface by session mode');
      assert.equal(url.searchParams.get('prototype-flow-session'), id);assert.equal(url.searchParams.get('prototype-flow-session-mode'), 'preview');assert.equal(url.searchParams.get('manifest'), PROTOTYPE_QA_MANIFEST);
      assert.equal(evidence.parentPlayer, false);assert.equal(evidence.childPlayer, true);
      assert.equal(evidence.childFlowAuthoringControls, 0, 'Inline player excludes Flow authoring controls');
      assert.ok(evidence.childFlowContainers.every(carrier => carrier.hidden && carrier.display === 'none'
        && carrier.clientRects === 0 && carrier.rootChildren === 0 && carrier.rootText === ''),
        'Any retained inline-preview Flow carrier is hidden and contains no React authoring UI');
      await emitArtifact(`${name}-player.json`, JSON.stringify(evidence, null, 2));await capture(`${name}-open`);
      await page.locator('#prototype-inline-preview-close').click();await page.locator('#prototype-inline-preview').waitFor({ state: 'hidden' });
    });
  };

  try {
    await settle();await ensurePrototype();await zoom('zoom-50');
    const baseline = await records();
    if (expectReact) {
      assert.equal(await page.locator('#editor-prototype-flow-carrier').count(), 1);assert.equal(await page.locator('#editor-prototype-flow-root').count(), 1);
      assert.equal(await page.locator('[data-editor-prototype-flows="react"]').count(), 1);
      assert.equal(await page.locator('#scene-stage-content [data-prototype-flow-starting-point-badge]').count(), 0, 'Legacy scene markup cannot duplicate the owner');
    }
    assert.equal(await badge(ids.alpha).count(), 1);assert.equal(await badge(ids.blank).count(), 1);assert.equal(await badge(ids.locked).count(), 1);
    assert.equal(await badge(ids.nested).count(), 0);assert.equal(await badge(ids.otherPage).count(), 0);
    assert.equal(await badge('qa-variant').count(), 0);await capture('flow-bootstrap');checks.push('Current Page eligible top-level Flow badges have one owner; nested and other-Page records remain unrendered');

    await unchanged('flow-badge-selection', async () => { await label(ids.alpha).click();await settle();assert.equal((await state()).selectedId, ids.alpha); });
    await unchanged('flow-opening-no-write', async () => {
      await selectLayer(ids.beta);assert.equal((await state()).selectedId, ids.beta, 'First physical double-click starts from a different native selection');
      const field = await start();assert.equal(await field.inputValue(), 'Alpha flow');
      assert.deepEqual(await field.evaluate(element => [element.selectionStart, element.selectionEnd]), [0, 'Alpha flow'.length]);
      await field.press('Escape');await closed();
    });
    await roundTrip('flow-rename-enter', async () => { const field = await start();await field.fill('Atomic canvas flow');await field.press('Enter');await closed(); },
      next => { node(next, ids.alpha).prototypeStartingPoint.name = 'Atomic canvas flow'; }, { reload: true });
    await roundTrip('flow-rename-pointer-blur', async () => { const field = await start();await field.fill('Pointer terminal flow');await selectLayer(ids.beta);await closed();assert.equal((await state()).selectedId, ids.beta); },
      next => { node(next, ids.alpha).prototypeStartingPoint.name = 'Pointer terminal flow'; });
    for (const [name, value, terminal] of [['flow-rename-escape', 'Discard me', 'Escape'], ['flow-rename-blank', '   ', 'Enter'], ['flow-rename-same', '  Alpha flow  ', 'Enter']]) {
      await unchanged(name, async () => { const field = await start();await field.fill(value);await field.press(terminal);await closed();
        assert.equal(await focusTarget.evaluate(element => element === document.activeElement), true, 'Accepted keyboard terminal restores exact Canvas focus'); });
    }
    await unchanged('flow-imported-blank-name', async () => { const field = await start(ids.blank);assert.equal(await field.inputValue(), '', 'Native blank name is independent of display fallback');await field.fill('  ');await field.press('Enter');await closed(); });

    if (expectReact) {
      await roundTrip('flow-composition-queued-blur', async () => {
        const field = await start();const held = await field.elementHandle();assert.ok(held);
        await held.evaluate(element => {
          element.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(element, 'IME canvas flow');
          element.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertCompositionText', data: 'IME canvas flow', isComposing: true }));
          element.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Enter', code: 'Enter', keyCode: 229, isComposing: true }));
        });
        await settle();assert.equal(await field.count(), 1, 'Composing Enter cannot close or commit');
        const before = await records(), beforeCursor = cursor(await savedScene());
        await layer(ids.beta).locator('.layer-name').click();await settle();assert.equal((await state()).selectedId, ids.alpha, 'Outside pointer selection is fenced while composition owns the draft');
        await equal(before, 'Composing pointer causes no records');assert.deepEqual(cursor(await savedScene()), beforeCursor);
        await held.evaluate(element => element.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: document.body })));
        await settle();assert.equal(await field.count(), 1, 'Blur queues one terminal until composition ends');
        await held.evaluate(element => element.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'IME canvas flow' })));
        await closed();
        const committed = await records(), committedCursor = cursor(await savedScene());
        await held.evaluate(element => {
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(element, 'Late foreign callback');
          element.dispatchEvent(new InputEvent('input', { bubbles: true }));element.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
          element.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
        });
        await settle();await equal(committed, 'Retired input events cannot repeat terminal');assert.deepEqual(cursor(await savedScene()), committedCursor);await held.dispose();
      }, next => { node(next, ids.alpha).prototypeStartingPoint.name = 'IME canvas flow'; });
      await unchanged('flow-opening-pan-zoom-render-continuity', async () => {
        const field = await start();await field.fill('Uncommitted stable draft');await field.evaluate(element => element.setSelectionRange(4, 9));
        const held = await field.elementHandle();assert.ok(held);const beforeCamera = (await state()).viewport;
        const assertInput = async labelText => {
          assert.equal(await held.evaluate(element => element.isConnected && element === document.querySelector('[data-prototype-flow-starting-point-name-input="qa-frame-a"]')), true, `${labelText}: exact DOM input survives`);
          assert.deepEqual(await field.evaluate(element => ({ value: element.value, start: element.selectionStart, end: element.selectionEnd, focused: element === document.activeElement })),
            { value: 'Uncommitted stable draft', start: 4, end: 9, focused: true }, `${labelText}: draft/focus/caret stay owned`);
        };
        let point = await center(field);await page.mouse.move(point.x, point.y);await page.mouse.down({ button: 'middle' });
        await page.mouse.move(point.x + 75, point.y + 36, { steps: 6 });await page.mouse.up({ button: 'middle' });await settle();
        const panCamera = (await state()).viewport;assert.ok(panCamera.panX !== beforeCamera.panX || panCamera.panY !== beforeCamera.panY, 'Real middle-button gesture moves the native camera');await assertInput('pan');
        point = await center(field);await page.mouse.move(point.x, point.y);await page.keyboard.down('Control');await page.mouse.wheel(0, -90);await page.keyboard.up('Control');await settle();
        await eventually(state, value => value.viewport.scale !== panCamera.scale, 'Real modifier-wheel zoom changes native scale');await assertInput('zoom');
        await layer(ids.beta).locator('.layer-name').hover();await settle();await assertInput('Layers hover render');
        const oldViewport = page.viewportSize();await page.setViewportSize({ width: oldViewport.width + 20, height: oldViewport.height + 20 });await settle();await assertInput('viewport resize render');
        await page.setViewportSize(oldViewport);await settle();await assertInput('viewport restoration');
        await field.press('Escape');await closed();await held.dispose();
      });
      await zoom('zoom-50');
    }

    await unchanged('flow-native-drag-threshold', async () => {
      const point = await beginDrag();await page.mouse.move(point.x + 2, point.y, { steps: 2 });await settle();
      assert.equal(await badge(ids.alpha).evaluate(element => element.classList.contains('is-dragging')), false, 'Two client pixels stay below native threshold');await page.mouse.up();
    });
    await zoom('zoom-50');assert.equal((await state()).viewport.scale, 0.5);
    await unchanged('flow-native-drag-50-percent-geometry', async () => {
      const visual = badge(ids.alpha).locator('.prototype-flow-starting-point-badge'), before = await center(visual);
      const point = await beginDrag();await page.mouse.move(point.x + 80, point.y + 20, { steps: 8 });await settle();
      assert.equal(await badge(ids.alpha).evaluate(element => element.classList.contains('is-dragging')), true, 'Real drag crosses native threshold');
      const after = await center(visual), entry = { scale: (await state()).viewport.scale, pointerDelta: { x: 80, y: 20 }, badgeDelta: { x: after.x - before.x, y: after.y - before.y }, expectReact };
      geometry.push(entry);
      if (expectReact) { assert.ok(Math.abs(entry.badgeDelta.x - 80) <= 1 && Math.abs(entry.badgeDelta.y - 20) <= 1, 'World carrier conversion preserves screen-space pointer motion at 50%'); }
      else {
        const inherited = Math.abs(entry.badgeDelta.x - 40) <= 1 && Math.abs(entry.badgeDelta.y - 10) <= 1;
        const corrected = Math.abs(entry.badgeDelta.x - 80) <= 1 && Math.abs(entry.badgeDelta.y - 20) <= 1;
        assert.ok(inherited || corrected, 'Baseline geometry must be an explicitly observed inherited or corrected projection');
        if (inherited) qualifications.push('Observed baseline at 50% scales the 80px/20px client drag to 40px/10px badge motion. Current UI must correct this; this checkpoint is intentionally unequal.');
      }
      await capture('flow-native-drag-50-percent-active');await page.keyboard.press('Escape');await page.mouse.up();
      assert.equal(await badge(ids.alpha).evaluate(element => element.classList.contains('is-dragging')), false);
    });
    await zoom('zoom-50');
    await roundTrip('flow-native-drag-move', async () => {
      const target = await worldPoint(560, 190);await beginDrag();await page.mouse.move(target.x, target.y, { steps: 12 });await settle();await capture('flow-native-drag-move-active');await page.mouse.up();await settle();
    }, next => { node(next, ids.beta).prototypeStartingPoint = clone(node(next, ids.alpha).prototypeStartingPoint);delete node(next, ids.alpha).prototypeStartingPoint; }, { reload: true });
    await zoom('zoom-50');
    await roundTrip('flow-native-drag-delete', async () => {
      const target = await worldPoint(760, 590);await beginDrag();await page.mouse.move(target.x, target.y, { steps: 12 });await settle();await capture('flow-native-drag-delete-active');await page.mouse.up();await settle();
    }, next => { delete node(next, ids.alpha).prototypeStartingPoint; });
    for (const terminal of ['escape', 'pointercancel', 'window-blur', 'outside-viewport']) {
      await unchanged(`flow-native-drag-cancel-${terminal}`, async () => {
        const point = await beginDrag();await page.mouse.move(point.x + 70, point.y + 15, { steps: 5 });await settle();
        assert.equal(await badge(ids.alpha).evaluate(element => element.classList.contains('is-dragging')), true);
        if (terminal === 'escape') await page.keyboard.press('Escape');
        if (terminal === 'pointercancel') await page.evaluate(pointer => document.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: pointer.pointerId, button: 0, clientX: pointer.clientX + 70, clientY: pointer.clientY + 15 })), point.pointer);
        if (terminal === 'window-blur') await page.evaluate(() => window.dispatchEvent(new Event('blur')));
        if (terminal === 'outside-viewport') await page.mouse.move(5, 5, { steps: 5 });
        await page.mouse.up();await settle();assert.equal(await badge(ids.alpha).evaluate(element => element.classList.contains('is-dragging')), false);
      });
    }
    await unchanged('flow-native-drag-suppresses-one-click', async () => {
      await selectLayer(ids.alpha);const point = await beginDrag(), target = await worldPoint(100, 100);
      await page.mouse.move(target.x, target.y, { steps: 8 });await settle();
      // A real drag plus its declared native pointer terminal. Avoid the
      // browser's additional synthesized click consuming the one-use gate
      // before its observable assertion below.
      await page.evaluate(({ pointer, target }) => document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true,
        pointerId: pointer.pointerId, button: 0, clientX: target.x, clientY: target.y })), { pointer: point.pointer, target });
      await settle();assert.equal(await badge(ids.alpha).evaluate(element => element.classList.contains('is-dragging')), false);
      await label(ids.blank).evaluate(element => element.click());await settle();assert.equal((await state()).selectedId, ids.alpha, 'First follow-up click is consumed');
      await label(ids.blank).evaluate(element => element.click());await settle();assert.equal((await state()).selectedId, ids.blank, 'Second click receives ordinary current selection authority');
      await page.mouse.up();
    });
    await unchanged('flow-locked-owner-denial', async () => {
      await label(ids.locked).dblclick();await settle();assert.equal(await input(ids.locked).count(), 0, 'Locked Flow cannot open a rename');
      const point = await beginDrag(ids.locked);await page.mouse.move(point.x + 40, point.y + 10, { steps: 4 });await page.mouse.up();await settle();
      assert.equal(await badge(ids.locked).evaluate(element => element.classList.contains('is-dragging')), false, 'Locked Flow cannot acquire native drag');
    });
    await selectLayer(ids.alpha);await ensurePrototype();await preview('flow-preview-player-isolation');
    await equal(baseline, 'All editor cases restore every complete fixture record');

    phase = 'readonly native loader';await page.addInitScript(installPrototypeReactQaReadonlyServices, { inlinePreviewNodeId: ids.alpha });
    const viewer = new URL(original);viewer.searchParams.set('doc', PROTOTYPE_QA_VIEW_DOCUMENT);await page.goto(viewer.href);await settle();await ensurePrototype();await zoom('zoom-50');
    assert.equal(await page.evaluate(() => window.FigmaViewerSessionAccess?.canEdit), false);assert.equal(await page.evaluate(() => window.FigmaViewerSessionAccess?.role), 'viewer');
    await unchanged('flow-readonly-owner-denial', async () => {
      await label(ids.alpha).click();await settle();assert.equal((await state()).selectedId, ids.alpha, 'Viewer can select a Flow');
      await label(ids.alpha).dblclick();await settle();assert.equal(await input(ids.alpha).count(), 0, 'Viewer cannot open rename');
      const point = await beginDrag();await page.mouse.move(point.x + 70, point.y + 20, { steps: 6 });await page.mouse.up();await settle();
      assert.equal(await badge(ids.alpha).evaluate(element => element.classList.contains('is-dragging')), false, 'Viewer cannot start native Flow authoring drag');
    });
    await preview('flow-readonly-preview-player-isolation');
    const transport = await page.evaluate(() => window.__prototypeAtomicQaReadonlyTransport);assert.ok(transport.calls.length > 0);assert.deepEqual(transport.unexpected, []);
    await emitArtifact('readonly-transport.json', JSON.stringify(transport, null, 2));
    assert.deepEqual(warnings, [], 'No native command failure warnings');
  } catch (error) {
    failure = { phase, error: String(error?.stack || error) };throw error;
  } finally {
    page.off('console', onConsole);
    await emitArtifact('outcomes.json', JSON.stringify(outcomes, null, 2) + '\n');
    await emitArtifact('qa-summary.json', JSON.stringify({ success: !failure, phase, failure, expectReact, checks, captures: outcomes.length, warnings, geometry, qualifications }, null, 2) + '\n');
  }
}
