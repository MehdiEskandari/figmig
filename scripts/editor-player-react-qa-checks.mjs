import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { PLAYER_QA_NAME, PLAYER_QA_MANIFEST, PLAYER_QA_DOCUMENT, PLAYER_QA_EXTERNAL, PLAYER_QA_A11Y_STORAGE,
  editorPlayerReactQaHref, materializeEditorPlayerReactQaRecords } from './editor-player-react-qa-fixture.mjs';

const sha = value => createHash('sha256').update(value).digest('hex');
const a11y = [ ['screenReaders','screen-readers'], ['underlineLinks','underline-links'], ['simplifyActionsFocus','simplify-actions'],
  ['enhancedContrast','enhanced-contrast'], ['ignoreTextFieldShortcuts','ignore-shortcuts'], ['rotateLayersShortcut','rotate-layers'], ['autoFollowSpotlight','auto-follow'] ];

async function nativeObservation(target) {
  return target.evaluate(({ name, a11yKey }) => {
    const state = window.FigmaViewerRuntime?.getStateSnapshot() || null, chrome = document.getElementById('prototype-playback-chrome'), inline = document.getElementById('prototype-inline-preview');
    const url = new URL(location.href), identity = url.searchParams.get('doc') ? `document:${url.searchParams.get('doc')}` : new URL(url.searchParams.get('manifest'), location.href).href;
    const candidates = [];
    for (const [owner, storage] of [['local', localStorage], ['session', sessionStorage]]) {
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);if (!key?.startsWith('figma-viewer:local-scene:') || !key.includes(identity)) continue;
        try { const value = JSON.parse(storage.getItem(key));if (value?.fileName === name) candidates.push({ owner, key, value }); } catch {}
      }
    }
    candidates.sort((a, b) => Number(b.value.updatedAt || 0) - Number(a.value.updatedAt || 0));
    const scene = candidates[0]?.value || null;
    const describe = element => {
      if (!element) return null;
      const style = getComputedStyle(element), rect = element.getBoundingClientRect();
      return { html: element.outerHTML, text: element.textContent, hidden: element.hidden, inert: element.inert,
        attributes: Object.fromEntries([...element.attributes].map(attribute => [attribute.name, attribute.value])),
        rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        style: Object.fromEntries(['display','visibility','pointerEvents','position','zIndex','left','top','width','height','transform','overflow','resize','color','backgroundColor','fontFamily','fontSize','lineHeight'].map(key => [key, style[key]])) };
    };
    const selectors = [ '#prototype-playback-chrome', '.prototype-playback-header', '.prototype-playback-footer',
      '#prototype-playback-title', '#prototype-playback-frame-counter', '#prototype-playback-flow-sidebar',
      '#prototype-playback-options-menu', '#prototype-playback-advanced-menu', '#prototype-playback-device-menu',
      '#prototype-playback-device-advanced-menu', '#prototype-playback-title-menu', '#prototype-playback-multiplayer-popover',
      '#prototype-playback-accessibility-dialog', '#prototype-playback-accessibility-tree', '#prototype-playback-screenreader-status',
      '#prototype-playback-scale-status', '#prototype-playback-hide-ui-status', '#prototype-playback-offline-status',
      '#prototype-playback-device-frame', '#prototype-playback-mask', '#prototype-player-loading-state',
      '#prototype-playback-spotlight-status', '#editor-comments-carrier', '#viewer-comments-panel', '#share-modal-root',
      '#prototype-inline-preview', '#prototype-inline-preview-toolbar', '#prototype-inline-preview-frame', '#prototype-inline-preview-device-frame',
      '#prototype-inline-preview-status', '#viewport', '#scene-stage', '#scene-document-layer' ];
    const frame = document.getElementById('prototype-inline-preview-frame');
    let child = null;
    try { child = frame?.contentWindow ? { href: frame.contentWindow.location.href, name: frame.contentWindow.name,
      bodyClass: frame.contentDocument?.body?.className, ready: frame.contentDocument?.documentElement?.className,
      loadError: frame.contentDocument?.getElementById('viewer-loading-error')?.textContent || '',
      frameId: frame.contentDocument?.getElementById('prototype-playback-chrome')?.getAttribute('data-prototype-playback-frame-id') } : null; } catch (error) { child = { error: String(error) }; }
    const input = document.activeElement;
    return { url: location.href, state, rawScene: scene, sceneCandidates: candidates, nativeHistory: scene?.historyState || null,
      frameId: chrome?.dataset.prototypePlaybackFrameId || '', bodyClass: document.body.className,
      appClass: document.querySelector('.app')?.className || '', documentClass: document.documentElement.className,
      htmlDataset: { ...document.documentElement.dataset }, bodyDataset: { ...document.body.dataset },
      chromeDataset: chrome ? { ...chrome.dataset } : null, inlineDataset: inline ? { ...inline.dataset } : null,
      focus: input?.outerHTML || null, caret: input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement ? { start: input.selectionStart, end: input.selectionEnd } : null,
      fullscreen: document.fullscreenElement?.outerHTML || null, fullscreenEnabled: document.fullscreenEnabled,
      accessibility: localStorage.getItem(a11yKey), offline: window.FigmaViewerOffline?.diagnostics?.() || null,
      evidence: structuredClone(window.__playerQaEvidence || null), child,
      elements: Object.fromEntries(selectors.map(selector => [selector, describe(document.querySelector(selector))])),
      controls: [...document.querySelectorAll('#prototype-playback-chrome button,#prototype-inline-preview button')].map(element => ({ id: element.id,
        disabled: element.disabled, ariaDisabled: element.getAttribute('aria-disabled'), tabIndex: element.tabIndex,
        label: element.getAttribute('aria-label'), data: { ...element.dataset }, text: element.textContent, hidden: !!element.closest('[hidden]') })),
      bootError: document.getElementById('viewer-loading-error')?.textContent || '',
    };
  }, { name: PLAYER_QA_NAME, a11yKey: PLAYER_QA_A11Y_STORAGE });
}

async function settle(target) {
  await target.waitForFunction(() => {
    if (document.body.classList.contains('viewer-loading-error')) throw Error(document.getElementById('viewer-loading-error')?.textContent || 'Viewer loader failed');
    return document.body.classList.contains('viewer-ready') && !!window.FigmaViewerRuntime?.getStateSnapshot
      && document.getElementById('viewport')?.getAttribute('aria-busy') !== 'true' && !document.getElementById('viewport')?.classList.contains('is-page-switch-settling');
  }, null, { timeout: 30000 });
  await target.evaluate(async () => { await document.fonts.ready;await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
}
async function eventually(read, predicate, message, timeout = 15000) {
  const deadline = Date.now() + timeout;let last;
  while (Date.now() < deadline) { last = await read();if (predicate(last)) return last;await new Promise(resolve => setTimeout(resolve, 50)); }
  assert.fail(`${message}: ${JSON.stringify(last)}`);
}

/** Runs real UI input only. Reads use the existing public runtime snapshot,
 * actual persisted scene, DOM and browser providers. Negative message probes
 * are untrusted protocol inputs, never fabricated positive acknowledgements. */
export async function checkEditorPlayerReactQa({ page, context, origin, fixture, checks, shot, emitArtifact, expectReact, expectPreviewNonce, baselineHiddenMenuWrap = false, baselineChildLoaderErrorGap = false, controls, effects }) {
  const outcomes = [], capabilities = [], ownedPages = new Set([page]);
  let current = page;
  const emit = async () => emitArtifact('player-outcomes.json', JSON.stringify({ fixture: PLAYER_QA_NAME, outcomes, capabilities }, null, 2) + '\n');
  const observe = async (target = current) => {
    const observed = await nativeObservation(target);observed.records = materializeEditorPlayerReactQaRecords(fixture, observed.rawScene);
    observed.recordsSource = observed.state ? 'Authored fixture plus actual persisted native deltas' : 'Fixture only; no installed runtime is claimed';
    observed.effectiveHistory = observed.nativeHistory ?? fixture.figmigEditorState.historyState;
    observed.historySource = observed.nativeHistory ? 'Actual persisted native history' : 'Initial authored fixture history; literal rawScene/nativeHistory remain captured';return observed;
  };
  const capture = async (name, extra = {}, target = current) => {
    const observed = await observe(target);
    const imagePage = typeof target.page === 'function' ? target.page() : target;
    const item = { name, ...observed, imageOwner: imagePage === target ? 'Whole observed page' : 'Whole parent page containing this real child iframe', ...extra };
    outcomes.push(item);await emit();await shot(name, imagePage);return item;
  };
  const invariant = (before, after, label) => {
    assert.deepEqual(after.records, before.records, `${label}: complete authored records`);
    assert.deepEqual(after.effectiveHistory, before.effectiveHistory, `${label}: complete native authoring history`);
    assert.deepEqual(after.records.locals, [], `${label}: no scene drafts/tools`);
  };
  const view = async (name, act, expected, target = current) => {
    const before = await observe(target);await act();await settle(target);
    if (expected) await eventually(() => observe(target), expected, name);
    const after = await capture(name, {}, target);invariant(before, after, name);return after;
  };
  const group = async (name, act) => { await act();checks.push(name);await emit(); };
  const visible = async (selector, target = current) => target.locator(selector).isVisible();
  const reveal = async (target = current) => { const box = await target.locator('#viewport').boundingBox();assert.ok(box);await target.mouse.move(box.x + box.width / 2, box.y + 18); };
  const focusCanvas = async (target = current) => {
    // Release a real focused chrome control before native global keys. A
    // non-focusable viewport must not leave the previous input as key owner.
    await target.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); });
  };
  const frame = async (id, target = current) => eventually(() => target.locator('#prototype-playback-chrome').getAttribute('data-prototype-playback-frame-id'), value => value === id, `Native frame ${id}`);
  const menu = async (kind, target = current) => { const id = { options: 'options', device: 'device-trigger', title: 'title-options', multiplayer: 'multiplayer' }[kind];
    const selector = `#prototype-playback-${kind === 'multiplayer' ? 'multiplayer-popover' : `${kind}-menu`}`;
    if (!(await visible(selector, target))) { await reveal(target);await target.locator(`#prototype-playback-${id}`).click(); }
    await target.locator(selector).waitFor({ state: 'visible' }); };
  const advanced = async (kind = 'options', target = current) => { await menu(kind, target);
    const selector = `#prototype-playback-${kind === 'device' ? 'device-advanced' : 'advanced'}-menu`;
    if (!(await visible(selector, target))) await target.locator(`[data-prototype-playback-${kind === 'device' ? 'device-action' : 'options-action'}="advanced"]`).click();
    await target.locator(selector).waitFor({ state: 'visible' }); };
  const dismiss = async (target = current) => {
    for (let i = 0; i < 3; i++) {
      const open = await target.locator('#prototype-playback-options-menu,#prototype-playback-device-menu,#prototype-playback-title-menu,#prototype-playback-multiplayer-popover,#prototype-playback-accessibility-dialog').evaluateAll(elements => elements.some(element => !element.hidden));
      if (!open) return;await target.keyboard.press('Escape');
    }
  };
  const open = async (options, target = current) => { await target.goto(editorPlayerReactQaHref(origin, options));await settle(target);if (options.start !== null) await frame(options.start || 'player-a', target);return target; };
  const newOwned = async () => { const next = await context.newPage();ownedPages.add(next);return next; };
  const clip = async (name, act, target = current) => {
    const before = await target.evaluate(() => window.__playerQaEvidence.clipboard.length);
    await act();await eventually(() => target.evaluate(() => window.__playerQaEvidence.clipboard), entries => entries.length > before && entries.at(-1).state === 'completion-delivered', `Actual clipboard ${name}`);
    const bytes = await target.evaluate(() => navigator.clipboard.readText());
    const entry = await target.evaluate(() => window.__playerQaEvidence.clipboard.at(-1));assert.equal(bytes, entry.text);
    await emitArtifact(`${name}.txt`, bytes);await emitArtifact(`${name}-bytes.json`, JSON.stringify({ utf8: Buffer.byteLength(bytes), sha256: sha(bytes), text: bytes, entry }, null, 2));return bytes;
  };
  const pointerFor = async (nodeId, target = current) => {
    const node = fixture.nodes.find(node => node.id === nodeId);assert.ok(node);
    const point = await target.evaluate(node => {
      const chrome = document.getElementById('prototype-playback-chrome');let rect = node;
      // Use the real native overlay publication, never the authored destination
      // coordinates after native translation into the current playback frame.
      try { const translated = JSON.parse(chrome?.dataset.prototypePlaybackOverlayRenderAudit || '{}').renderedOverlayNodes?.find(entry => entry.id === node.id);if (translated) rect = translated; } catch {}
      const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
      const actual = window.FigmaViewerRuntime.clientPointFromWorld(x, y);assertPoint(actual);
      const world = window.FigmaViewerRuntime.scenePointFromClient(actual.clientX, actual.clientY);
      if (Math.abs(world.worldX - x) > .1 || Math.abs(world.worldY - y) > .1) throw Error('Native pointer projection did not round-trip');
      return { x: actual.clientX, y: actual.clientY };
      function assertPoint(value) { if (!value || !Number.isFinite(value.clientX) || !Number.isFinite(value.clientY)) throw Error('Native world-to-client projection unavailable'); }
    }, node);
    assert.ok(Number.isFinite(point.x) && Number.isFinite(point.y));await target.mouse.move(point.x, point.y);
    return point;
  };

  await group('standalone /proto bootstrap, pruning, native render, title and complete records', async () => {
    await settle(current);await frame('player-a');await reveal();
    const initial = await capture('player-standalone-ready');
    assert.equal(initial.bodyDataset.prototypePlayerEditorShell, 'pruned');
    assert.equal(initial.records.documents.length, fixture.nodes.length);assert.deepEqual(initial.records.documents, [...fixture.nodes].sort((a,b) => a.id.localeCompare(b.id)));
    assert.equal(initial.elements['#prototype-playback-title'].text, PLAYER_QA_NAME);
    assert.match(initial.elements['#prototype-playback-frame-counter'].text, /^1\s*\/\s*\d+$/);
    assert.equal(await current.locator('#prototype-playback-chrome').getAttribute('data-prototype-player-react'), expectReact ? 'true' : null);
    assert.ok(initial.elements['#scene-document-layer']);assert.equal(initial.state.localDrag, null);assert.equal(initial.state.nodeDrag, null);
  });
  await group('Flow sidebar exact membership, rich sanitized description and keyboard selection', async () => {
    await view('player-flows-rich-open', () => menuFlow(), after => after.elements['#prototype-playback-flow-sidebar'].hidden === false);
    const entries = await current.locator('[data-prototype-playback-flow-start]').evaluateAll(elements => elements.map(element => ({ id: element.dataset.prototypePlaybackFlowStart, name: element.textContent.trim(), current: element.getAttribute('aria-current') })));
    // Frozen pre-Player bootstrap (viewer-app.js:1673–1680) reverses a legacy
    // root order matching ascending sort_index. With no authored Flow position,
    // orderedPrototypeFlowStartingPoints preserves that normalized input order.
    // Alpha/Beta membership is exact; the native display order is Beta/Alpha.
    assert.deepEqual(entries.map(entry => entry.id), ['player-b','player-a']);
    const rich = current.locator('.prototype-playback-flow-description');assert.equal(await rich.locator('strong').textContent(), 'strong');
    assert.equal(await rich.locator('b').textContent(), 'bold');assert.equal(await rich.locator('ul li').count(), 2);assert.equal(await rich.locator('ol li').count(), 1);
    assert.equal(await rich.locator('a[href^="javascript:"]').count(), 0);assert.equal(await rich.locator('script').count(), 0);
    await view('player-flows-beta-empty', async () => { await current.locator('[data-prototype-playback-flow-start="player-b"]').focus();await current.keyboard.press('Enter'); }, after => after.frameId === 'player-b');
    assert.equal(await current.locator('.prototype-playback-flow-description-empty').textContent(), 'No description');
    assert.equal(await current.evaluate(() => document.activeElement?.getAttribute('data-prototype-playback-flow-start')), 'player-b');
    assert.equal(new URL(current.url()).searchParams.get('prototype-flow-session'), 'player-b');
    await view('player-flows-alpha-restored', () => current.locator('[data-prototype-playback-flow-start="player-a"]').click(), after => after.frameId === 'player-a');
    await view('player-flows-close', () => current.locator('[data-prototype-playback-flow-close]').click(), after => after.elements['#prototype-playback-flow-sidebar'].hidden);
  });
  async function menuFlow() { await reveal();await current.locator('#prototype-playback-flow-sidebar-toggle').click(); }

  await group('device default, all visible scales, menu roving, advanced frame and native Z cycle', async () => {
    await view('player-device-open', () => menu('device'));
    assert.match(await current.locator('#prototype-playback-device-default-label').textContent(), /Android Large.*360.*800/);
    await current.locator('[data-prototype-playback-device-default]').focus();await current.keyboard.press('End');
    assert.equal(await current.evaluate(() => document.activeElement?.getAttribute('data-prototype-playback-device-action')), 'advanced');
    await current.keyboard.press('ArrowDown');assert.equal(await current.evaluate(() => document.activeElement?.getAttribute('data-prototype-playback-device-default')), 'true');
    await current.keyboard.press('Escape');assert.equal(await current.evaluate(() => document.activeElement?.id), 'prototype-playback-device-trigger');
    for (const [mode, query] of [['fit','scale-down'],['fill','contain'],['actual','min-zoom']]) {
      await view(`player-device-${mode}`, async () => { await menu('device');await current.locator(`[data-prototype-playback-device-scale-mode="${mode}"]`).click(); }, after => new URL(after.url).searchParams.get('scaling') === query);
      assert.equal(await current.evaluate(() => document.activeElement?.id), 'prototype-playback-device-trigger');
    }
    await view('player-device-default-no-write', async () => { await menu('device');await current.locator('[data-prototype-playback-device-default]').click(); });
    await advanced('device');const before = await current.locator('[data-prototype-playback-device-advanced-option="frame"]').getAttribute('aria-checked');
    await view('player-device-frame-hidden', () => current.locator('[data-prototype-playback-device-advanced-option="frame"]').click(), after => after.elements['#prototype-playback-device-frame'].hidden);
    assert.equal(before, 'true');
    await view('player-device-frame-restored', async () => { await advanced('device');await current.locator('[data-prototype-playback-device-advanced-option="frame"]').click(); }, after => !after.elements['#prototype-playback-device-frame'].hidden);
    await dismiss();await focusCanvas();
    for (const [i, query] of ['scale-down','contain','min-zoom'].entries()) await view(`player-native-z-${i}`, () => current.keyboard.press('z'), after => new URL(after.url).searchParams.get('scaling') === query);
    assert.match((await observe()).elements['#prototype-playback-scale-status'].text, /Device scale:/);
  });

  await group('all five imported scale states and fixed/responsive content via real routes/UI', async () => {
    for (const [label, scaling, contentScaling] of [['fit','scale-down','fixed'],['fill','contain','fixed'],['actual','min-zoom','fixed'],['width','scale-down-width','fixed'],['responsive','contain','responsive']]) {
      const before = await observe();await open({ scaling, contentScaling });const after = await capture(`player-imported-scale-${label}`);invariant(before, after, label);
      assert.equal(new URL(after.url).searchParams.get('scaling'), scaling);assert.equal(new URL(after.url).searchParams.get('content-scaling'), contentScaling);
    }
    await view('player-content-fixed', async () => { await menu('options');await current.locator('[data-prototype-playback-content-scaling="fixed"]').click(); }, after => new URL(after.url).searchParams.get('content-scaling') === 'fixed');
    await view('player-content-responsive', async () => { await menu('options');await current.locator('[data-prototype-playback-content-scaling="responsive"]').click(); }, after => new URL(after.url).searchParams.get('content-scaling') === 'responsive');
    await open({ scaling: 'scale-down', contentScaling: 'fixed' });
  });

  await group('options keyboard wrapping, advanced flags, disabled native keyboard and hint policy', async () => {
    await menu('options');await current.locator('[data-prototype-playback-content-scaling="fixed"]').focus();
    await current.keyboard.press('End');assert.equal(await current.evaluate(() => document.activeElement?.getAttribute('data-prototype-playback-options-action')), 'hide-ui');
    await current.keyboard.press('ArrowDown');
    if (baselineHiddenMenuWrap) {
      // Preserve the real immutable Code production-4 defect found in
      // browser-baseline-2: the native helper selects a hidden compatibility
      // Fill row, so browser focus stays on Hide UI. This is a qualified
      // baseline observation, never acceptance of the repaired candidate.
      assert.equal(await current.evaluate(() => document.activeElement?.getAttribute('data-prototype-playback-options-action')), 'hide-ui');
      assert.equal(await current.locator('[data-prototype-playback-scale-mode="fill"]').evaluate(element => ({ hidden: element.hidden, tabIndex: element.tabIndex })).then(value => value.hidden && value.tabIndex === 0), true);
      await capture('player-baseline-hidden-menu-wrap-defect', { acceptedKeyboardWrap: false, sourceAttempt: 'browser-baseline-2',
        qualification: 'Immutable pre-Player native menu includes a hidden compatibility row; repaired native-candidate and React modes must wrap to visible Fixed' });
      capabilities.push({ family: 'Options keyboard wrapping', accepted: false, scope: 'Immutable baseline only', defect: 'Hidden compatibility Fill row receives roving tabindex; visible focus stalls' });
      await current.locator('[data-prototype-playback-content-scaling="fixed"]').focus();
    } else {
      assert.equal(await current.evaluate(() => document.activeElement?.getAttribute('data-prototype-playback-content-scaling')), 'fixed');
      await current.keyboard.press('Home');
      assert.equal(await current.evaluate(() => document.activeElement?.getAttribute('data-prototype-playback-content-scaling')), 'fixed');
    }
    await current.keyboard.press('Escape');assert.equal(await current.evaluate(() => document.activeElement?.id), 'prototype-playback-options');
    await advanced();await view('player-shortcuts-disabled', () => current.locator('[data-prototype-playback-advanced-option="shortcuts"]').click(), after => new URL(after.url).searchParams.get('disable-default-keyboard-nav') === '1');
    await dismiss();const before = await observe();await focusCanvas();await current.keyboard.press('ArrowRight');await current.keyboard.press('r');await current.keyboard.press('z');
    const disabled = await capture('player-shortcuts-disabled-native-input');assert.equal(disabled.frameId, before.frameId);assert.equal(disabled.url, before.url);invariant(before, disabled, 'Disabled native shortcuts');
    await advanced();await view('player-shortcuts-enabled', () => current.locator('[data-prototype-playback-advanced-option="shortcuts"]').click(), after => !new URL(after.url).searchParams.has('disable-default-keyboard-nav'));
    await view('player-hints-disabled', async () => { await advanced();await current.locator('[data-prototype-playback-advanced-option="hints"]').click(); }, after => new URL(after.url).searchParams.get('hotspot-hints') === '0');
    await view('player-hints-enabled', async () => { await advanced();await current.locator('[data-prototype-playback-advanced-option="hints"]').click(); }, after => !new URL(after.url).searchParams.has('hotspot-hints'));
    await dismiss();
  });

  await group('hide UI, actual clipboard link and native modifier shortcut restoration', async () => {
    await view('player-ui-hidden', async () => { await menu('options');await current.locator('[data-prototype-playback-options-action="hide-ui"]').click(); }, after => new URL(after.url).searchParams.get('hide-ui') === '1');
    const bytes = await clip('player-hidden-link', () => current.locator('[data-prototype-playback-hide-ui-copy]').click());assert.ok(bytes.length > 0);
    await capture('player-hidden-link-copied', { clipboardText: bytes });await focusCanvas();
    await view('player-ui-shown-by-keyboard', () => current.keyboard.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+Backslash`), after => !new URL(after.url).searchParams.has('hide-ui'));
  });

  await group('shared Comments and Share owners, layout, actual Copy and close priority', async () => {
    await view('player-comments-open', async () => { await reveal();await current.locator('#prototype-playback-comment').click(); }, after => after.appClass.includes('prototype-playback-comments-open'));
    await current.locator('#viewer-comments-panel').waitFor({ state: 'visible' });
    await current.locator('[data-vc-menu-trigger="filter"]').click();await capture('player-comments-filter');await current.keyboard.press('Escape');
    assert.ok(await visible('#viewer-comments-panel'));await current.locator('[data-vc-close]').click();
    await eventually(() => observe(), after => !after.appClass.includes('prototype-playback-comments-open'), 'Comments close');
    await view('player-share-open', async () => { await reveal();await current.locator('#prototype-playback-share').click(); }, after => after.elements['#share-modal-root']?.hidden === false);
    const link = await clip('player-share-link', () => current.locator('[data-share-modal-action="copy-link"]').click());assert.ok(link.length > 0);
    await capture('player-share-copy-complete', { clipboardText: link });await current.keyboard.press('Escape');
    assert.equal(await visible('[data-share-modal-shell]'), false);assert.equal(await current.locator('#prototype-playback-chrome').isVisible(), true);
    await focusCanvas();await view('player-native-c-comments', () => current.keyboard.press('c'), after => after.appClass.includes('prototype-playback-comments-open'));
    await current.keyboard.press('Escape');await capture('player-native-comments-escape');
  });

  await group('actual clipboard completion held across Share close and foreign route, no late UI adoption', async () => {
    await reveal();await current.locator('#prototype-playback-share').click();
    const before = await observe();await current.evaluate(() => { window.__playerQaProviders.clipboardHold = true; });
    await current.locator('[data-share-modal-action="copy-link"]').click();
    await eventually(() => observe(), after => after.evidence.clipboard.at(-1)?.state === 'external-write-completed', 'Actual external clipboard write before hold');
    const held = await capture('player-clipboard-actual-write-held');
    const bytes = await current.evaluate(() => navigator.clipboard.readText());await emitArtifact('player-late-clipboard.txt', bytes);
    await current.keyboard.press('Escape');await menu('title');await current.locator('[data-prototype-playback-title-action="open-editor"]').click();
    await current.waitForURL(url => url.pathname.startsWith('/design/'));await settle(current);
    // Navigating destroys the prior document. It cannot deliver an old document
    // completion into a new document. Record that case literally, without a
    // synthetic receipt being passed to the new native owner.
    const routed = await capture('player-late-clipboard-route-retired', { externallyWrittenClipboard: bytes, previousReceipt: held.evidence.clipboard,
      qualification: 'Old provider promise retired by actual navigation; already written clipboard bytes cannot be rolled back' });
    assert.equal(await visible('[data-share-modal-shell]'), false);invariant(before, routed, 'Clipboard foreign route');await open({});
  });

  await group('multiplayer popover and bounded Spotlight status/cancel', async () => {
    await view('player-multiplayer-open', () => menu('multiplayer'));
    await view('player-spotlight-active', () => current.locator('#prototype-playback-multiplayer-spotlight').click(), after => after.elements['#prototype-playback-spotlight-status'].hidden === false);
    assert.match(await current.locator('#prototype-playback-spotlight-status').textContent(), /Waiting for followers/);
    await view('player-spotlight-cancel', () => current.locator('#prototype-playback-spotlight-cancel').click(), after => after.elements['#prototype-playback-spotlight-status'].hidden);
    capabilities.push({ family: 'Spotlight', actualUi: true, networkFollowers: false, qualification: 'No realtime provider; this proves only native local status/cancel' });
  });

  await group('all seven accessibility preferences, modal trap and native persisted settings', async () => {
    await advanced();await current.locator('[data-prototype-playback-advanced-option="accessibility"]').click();
    await current.locator('#prototype-playback-accessibility-dialog').waitFor({ state: 'visible' });
    // Native openPrototypePlaybackAccessibilitySettings queues initial focus
    // in requestAnimationFrame; visible markup alone is not focus completion.
    await eventually(() => current.evaluate(() => document.activeElement?.id), id => id === 'prototype-accessibility-screen-readers', 'Actual Accessibility opening focus');
    for (const [key, id] of a11y) {
      const input = current.locator(`#prototype-accessibility-${id}`), before = await input.isChecked();
      await view(`player-accessibility-${key}`, () => input.click(), after => JSON.parse(after.accessibility || '{}')[key] === !before);
      assert.equal(await input.isChecked(), !before);
    }
    const close = current.locator('button[data-prototype-playback-accessibility-close]');await close.focus();await current.keyboard.press('Tab');
    assert.equal(await current.evaluate(() => document.activeElement?.id), 'prototype-accessibility-screen-readers');
    await current.keyboard.press('Shift+Tab');assert.equal(await current.evaluate(() => document.activeElement?.getAttribute('data-prototype-playback-accessibility-close')), 'true');
    await current.keyboard.press('Escape');assert.equal(await visible('#prototype-playback-accessibility-dialog'), false);
    await capture('player-accessibility-dialog-escape');
  });

  await group('actual Skip-to-content, semantic keyboard link activation, hidden exclusion and external link', async () => {
    await current.locator('#prototype-playback-skip-content').focus();await current.keyboard.press('Enter');
    assert.ok(await current.evaluate(() => document.getElementById('prototype-playback-accessibility-tree')?.contains(document.activeElement)));
    assert.equal(await current.locator('[data-prototype-playback-semantic-node-id="player-hidden"]').count(), 0);
    await capture('player-semantic-skip');
    const semantic = current.locator('[data-prototype-playback-semantic-key][data-prototype-playback-semantic-node-id="player-click"]');
    assert.equal(await semantic.count(), 1);await semantic.focus();await view('player-semantic-navigation', () => current.keyboard.press('Enter'), after => after.frameId === 'player-b');
    await reveal();await current.locator('#prototype-playback-restart').click();await frame('player-a');
    const external = current.locator('[data-prototype-playback-semantic-key][data-prototype-playback-semantic-node-id="player-external-link"]').first();
    await external.focus();const popupPromise = context.waitForEvent('page');await current.keyboard.press('Enter');const popup = await popupPromise;ownedPages.add(popup);
    await popup.waitForURL(PLAYER_QA_EXTERNAL);assert.equal(popup.url(), PLAYER_QA_EXTERNAL);await capture('player-semantic-external-dispatched', { targetHref: popup.url() });await popup.close();
    capabilities.push({ family: 'Semantic external hyperlink', actualNativeDispatch: true, liveDestination: false, transport: PLAYER_QA_EXTERNAL });
    // Turn screen-reader projection off through the same actual preference UI.
    await advanced();await current.locator('[data-prototype-playback-advanced-option="accessibility"]').click();
    await current.locator('#prototype-accessibility-screen-readers').click();await current.keyboard.press('Escape');
    await current.locator('#prototype-playback-skip-content').focus();await current.keyboard.press('Enter');
    assert.equal(await current.evaluate(() => document.activeElement?.id), 'prototype-playback-screenreader-status');await capture('player-semantic-disabled-skip-status');
  });

  await group('native adjacent/restart/N/back/canvas click/press/drag/keyboard/overlay/overflow grammar', async () => {
    await open({ scaling: 'scale-down', contentScaling: 'fixed' });
    await view('player-adjacent-next', async () => { await reveal();await current.locator('#prototype-playback-next').click(); }, after => after.frameId === 'player-b');
    await view('player-adjacent-previous', () => current.locator('#prototype-playback-previous').click(), after => after.frameId === 'player-a');
    await focusCanvas();await view('player-native-n-next', () => current.keyboard.press('n'), after => after.frameId === 'player-b');
    await view('player-native-shift-n-previous', () => current.keyboard.press('Shift+n'), after => after.frameId === 'player-a');
    const click = await pointerFor('player-click');await view('player-canvas-click-native', () => current.mouse.click(click.x, click.y), after => after.frameId === 'player-b');
    const back = await pointerFor('player-back');await view('player-canvas-back-native', () => current.mouse.click(back.x, back.y), after => after.frameId === 'player-a');
    const press = await pointerFor('player-press');await current.mouse.move(press.x, press.y);await current.mouse.down();await frame('player-b');await current.mouse.up();await capture('player-canvas-press-native');
    await reveal();await current.locator('#prototype-playback-restart').click();await frame('player-a');
    const drag = await pointerFor('player-drag');await view('player-canvas-drag-native', async () => { await current.mouse.move(drag.x, drag.y);await current.mouse.down();await current.mouse.move(drag.x + 90, drag.y + 2, { steps: 8 });await current.mouse.up(); }, after => after.frameId === 'player-c');
    await focusCanvas();await view('player-native-r-restart', () => current.keyboard.press('r'), after => after.frameId === 'player-a');
    await view('player-native-authored-key-K', () => current.keyboard.press('k'), after => after.frameId === 'player-b');
    await reveal();await current.locator('#prototype-playback-restart').click();await frame('player-a');
    const overlay = await pointerFor('player-overlay-trigger');await view('player-canvas-overlay-open', () => current.mouse.click(overlay.x, overlay.y), after => after.chromeDataset?.prototypePlaybackOverlayDestinationId === 'player-overlay');
    const overlayClose = await pointerFor('player-overlay');await view('player-canvas-overlay-close', () => current.mouse.click(overlayClose.x, overlayClose.y), after => after.chromeDataset?.prototypePlaybackOverlayCount === '0');
    await reveal();await current.locator('#prototype-playback-restart').click();await frame('player-a');
    const scroll = await pointerFor('player-internal-link');await current.mouse.move(scroll.x, scroll.y);
    await view('player-native-overflow-wheel', () => current.mouse.wheel(0, 230), after => !!after.chromeDataset?.prototypePlaybackManualScrollOffset);
    await reveal();await current.locator('#prototype-playback-restart').click();await capture('player-native-overflow-restart');
  });

  await group('actual fullscreen initiation/result, exit and explicitly declared refusal', async () => {
    await reveal();const before = await observe();const count = before.evidence.fullscreen.length;
    await current.locator('#prototype-playback-fullscreen').click();
    const actual = await eventually(() => observe(), after => after.evidence.fullscreen.length > count && after.evidence.fullscreen.at(-1).state !== 'started', 'Actual fullscreen completion');
    const receipt = actual.evidence.fullscreen.at(-1);assert.ok(['browser-resolved','browser-rejected'].includes(receipt.state));
    await capture('player-fullscreen-browser-result', { actualFullscreenReceipt: receipt });invariant(before, actual, 'Fullscreen');
    if (actual.fullscreen) { await current.locator('#prototype-playback-fullscreen').click();await eventually(() => observe(), after => !after.fullscreen, 'Fullscreen exit');await capture('player-fullscreen-exited'); }
    capabilities.push({ family: 'Fullscreen', observed: receipt.state, activation: receipt.activation, qualification: 'Headless Chromium only; no OS/browser universal activation claim' });
    await current.evaluate(() => { window.__playerQaProviders.fullscreenReject = true; });await focusCanvas();await current.keyboard.press('f');
    const refused = await eventually(() => observe(), after => after.evidence.fullscreen.at(-1)?.state === 'declared-rejection', 'Declared fullscreen refusal');assert.equal(refused.fullscreen, null);
    await capture('player-fullscreen-declared-refusal');await current.evaluate(() => { window.__playerQaProviders.fullscreenReject = false; });
  });

  await group('same-window Design presentation, close/exit and actual title editor routing', async () => {
    await open({ surface: 'design' });const presented = await capture('player-design-same-window-present');assert.ok(presented.appClass.includes('prototype-playback-active'));
    await menu('title');assert.equal(await current.locator('[data-prototype-playback-title-action="open-editor"]').textContent(), 'Open in editor');
    await current.locator('[data-prototype-playback-title-action="open-editor"]').click();await eventually(() => observe(), after => !after.appClass.includes('prototype-playback-active'), 'Same-window exit to Design');
    await settle(current);await capture('player-design-exited-to-editor');assert.ok(await visible('#inspector-present-primary'));
    await open({});await menu('title');const editorHref = await current.locator('[data-prototype-playback-title-action="open-editor"]').getAttribute('href');
    await current.locator('[data-prototype-playback-title-action="open-editor"]').click();await current.waitForURL(url => url.pathname.startsWith('/design/'));await settle(current);
    assert.equal(new URL(current.url()).searchParams.has('prototype-flow-session'), false);await capture('player-proto-open-editor', { observedEditorHref: editorHref });
    await open({});await reveal();await current.locator('#prototype-playback-exit').click();await current.waitForURL(`${origin}/files/`);assert.equal(await visible('[data-player-qa-files-target]'), true);
    await shot('player-exit-files-target');effects.push({ kind: 'actual-exit-navigation', url: current.url(), qualification: 'Bounded Files navigation sink' });
    await open({});
  });

  await group('viewport resize and no-preset anonymous Flow route lifecycle', async () => {
    const before = await observe();await current.setViewportSize({ width: 980, height: 720 });await settle(current);const after = await capture('player-viewport-small');invariant(before, after, 'Viewport resize');
    assert.notDeepEqual(after.state.viewport, before.state.viewport);await current.setViewportSize({ width: 1440, height: 1000 });await settle(current);await capture('player-viewport-restored');
    await open({ start: 'player-other' });assert.equal(await visible('#prototype-playback-device-trigger'), false);await capture('player-no-device-other-page');
    for (const mode of ['responsive','fixed']) await view(`player-no-device-content-${mode}`, async () => { await menu('options');await current.locator(`[data-prototype-playback-content-scaling="${mode}"]`).click(); }, after => new URL(after.url).searchParams.get('content-scaling') === mode);
    await open({ start: 'player-anonymous', extra: { 'show-proto-sidebar': 1 } });await capture('player-anonymous-start-flow-sidebar');
    assert.equal(await current.locator('[data-prototype-playback-flow-start]').count(), 0);assert.equal(await visible('#prototype-playback-flow-sidebar-toggle'), false);
    assert.equal(await current.locator('#prototype-playback-chrome').getAttribute('data-prototype-playback-frame-id'), 'player-anonymous');
    await current.reload();await settle(current);await frame('player-anonymous');await capture('player-reload-native-route');
  });

  await group('Inline parent real route/nonce, child paint/ready and complete parent/child records', async () => {
    await open({ surface: 'design', start: null });
    // A same-tab native reload session can restore Player even without a Flow
    // query. Return through its actual Editor action before clicking Layers;
    // changing the URL alone is not a completed playback exit.
    if ((await observe()).appClass.includes('prototype-playback-active')) {
      await view('inline-design-restored-session-exit', async () => { await menu('title');await current.locator('[data-prototype-playback-title-action="open-editor"]').click(); }, after => !after.appClass.includes('prototype-playback-active'));
    }
    await current.locator('#sidebar-panel .layer-row[data-node-id="player-a"]').click();await settle(current);
    await current.locator('#inspector-present-trigger').click();await current.locator('[data-prototype-view-mode="preview"]').click();
    await current.locator('#prototype-inline-preview:not([hidden])').waitFor({ state: 'visible' });
    await eventually(() => observe(), after => after.inlineDataset?.prototypePreviewLoadState === 'ready', 'Actual child native paint ready', 30000);
    const inline = await capture('inline-preview-ready');const href = new URL(inline.child.href);
    assert.equal(href.pathname, '/design/');assert.equal(href.searchParams.get('prototype-flow-session-mode'), 'preview');assert.equal(href.searchParams.get('prototype-flow-session'), 'player-a');
    const nonce = href.searchParams.get('prototype-flow-preview-nonce');
    if (expectPreviewNonce) assert.match(nonce, /^preview-/);
    else capabilities.push({ family: 'Baseline Inline protocol', nonce: nonce || null, oldNonceRejectionSupported: !!nonce,
      qualification: 'Frozen Code production-4 has no nonce field; baseline loading/navigation/retry are still real native user flows' });
    assert.equal(inline.child.frameId, 'player-a');
    assert.equal(await current.locator('#prototype-inline-preview').getAttribute('data-prototype-inline-preview-react'), expectReact ? 'true' : null);
    const child = current.frames().find(candidate => candidate.url() === inline.child.href);assert.ok(child);await settle(child);const childState = await observe(child);
    assert.deepEqual(childState.records, inline.records);await capture('inline-child-ready', {}, child);
    await current.evaluate(() => { const iframe = document.getElementById('prototype-inline-preview-frame');window.__playerQaInlineIdentity = { iframe, window: iframe.contentWindow, nonce: new URL(iframe.src).searchParams.get('prototype-flow-preview-nonce') }; });
  });

  await group('Inline previous/next/restart, iframe no-rekey, drag/controls exclusion and CSS resize', async () => {
    await current.locator('#prototype-inline-preview-next').click();await eventually(() => observe(), after => after.child?.frameId === 'player-b', 'Inline actual child next');await capture('inline-next');
    await current.locator('#prototype-inline-preview-previous').click();await eventually(() => observe(), after => after.child?.frameId === 'player-a', 'Inline actual child previous');await capture('inline-previous');
    await current.locator('#prototype-inline-preview-restart').click();await capture('inline-restart');
    assert.equal(await current.evaluate(() => { const held = window.__playerQaInlineIdentity, iframe = document.getElementById('prototype-inline-preview-frame');return held.iframe === iframe && held.window === iframe.contentWindow; }), true);
    const before = await observe(), toolbar = await current.locator('#prototype-inline-preview-toolbar').boundingBox(), spacer = await current.locator('.prototype-inline-preview__spacer').boundingBox();assert.ok(toolbar && spacer);
    await current.mouse.move(spacer.x + spacer.width / 2, toolbar.y + toolbar.height / 2);await current.mouse.down();await current.mouse.move(spacer.x + spacer.width / 2 - 80, toolbar.y + toolbar.height / 2 + 45, { steps: 8 });await current.mouse.up();
    const dragged = await capture('inline-dragged');invariant(before, dragged, 'Inline drag');assert.notDeepEqual(dragged.elements['#prototype-inline-preview'].rect, before.elements['#prototype-inline-preview'].rect);
    assert.equal(dragged.state.localDrag, null);assert.equal(dragged.state.nodeDrag, null);
    assert.equal(await current.evaluate(() => window.__playerQaInlineIdentity.iframe === document.getElementById('prototype-inline-preview-frame')), true);
    const box = await current.locator('#prototype-inline-preview').boundingBox();assert.ok(box);assert.equal(dragged.elements['#prototype-inline-preview'].style.resize, 'both');
    await current.mouse.move(box.x + box.width - 3, box.y + box.height - 3);await current.mouse.down();await current.mouse.move(box.x + box.width + 40, box.y + box.height + 30, { steps: 8 });await current.mouse.up();
    const resized = await capture('inline-css-resized');assert.ok(resized.elements['#prototype-inline-preview'].rect.width !== box.width || resized.elements['#prototype-inline-preview'].rect.height !== box.height, 'Actual CSS grip resized');invariant(before, resized, 'CSS resize');
    await current.setViewportSize({ width: 1280, height: 850 });await capture('inline-viewport-resized');await current.setViewportSize({ width: 1440, height: 1000 });
    assert.equal(await current.evaluate(() => { const held = window.__playerQaInlineIdentity, iframe = document.getElementById('prototype-inline-preview-frame');return held.iframe === iframe && held.window === iframe.contentWindow; }), true);
  });

  await group('Inline real window focus loss while dragging, qualified browser lifecycle signal', async () => {
    const before = await observe(), toolbar = await current.locator('#prototype-inline-preview-toolbar').boundingBox(), spacer = await current.locator('.prototype-inline-preview__spacer').boundingBox();assert.ok(toolbar && spacer);
    const start = { x: spacer.x + spacer.width / 2, y: toolbar.y + toolbar.height / 2 };
    await current.mouse.move(start.x, start.y);await current.mouse.down();await current.mouse.move(start.x - 14, start.y + 10);
    const active = await observe();assert.match(active.elements['#prototype-inline-preview'].attributes.class, /\bis-dragging\b/, 'Actual native drag is active before window loss');
    const auxiliary = await newOwned();await auxiliary.goto(`${origin}/files/`);await auxiliary.bringToFront();
    await current.bringToFront();const lost = await observe();
    const signal = lost.evidence.environment.slice(active.evidence.environment.length).some(entry => entry.type === 'blur' || entry.visibility === 'hidden');
    if (signal) assert.doesNotMatch(lost.elements['#prototype-inline-preview'].attributes.class, /\bis-dragging\b/, 'Window loss cancels before mouseup');
    await current.mouse.up();const after = await capture('inline-browser-focus-loss', { previousEnvironment: active.evidence.environment, observationBeforeMouseUp: lost });
    invariant(before, after, 'Native browser focus loss');
    capabilities.push({ family: 'Inline window loss', nativeBrowserSignalObserved: signal,
      qualification: signal ? 'Actual owned Chromium tab focus transition' : 'Headless tab activation did not expose a blur/hidden signal; no window-loss acceptance claim' });await auxiliary.close();
  });

  await group('Inline focus trap, child Escape, close restore and presentation new tab', async () => {
    await current.locator('#prototype-inline-preview-close').focus();await current.keyboard.press('Tab');
    assert.ok(await current.evaluate(() => document.getElementById('prototype-inline-preview').contains(document.activeElement)));
    await current.keyboard.press('Shift+Tab');assert.ok(await current.evaluate(() => document.getElementById('prototype-inline-preview').contains(document.activeElement)));
    const popupPromise = context.waitForEvent('page');await current.locator('#prototype-inline-preview-present').click();const popup = await popupPromise;ownedPages.add(popup);
    await popup.waitForURL(url => url.pathname.startsWith('/proto/') && url.searchParams.get('prototype-flow-session-mode') === 'present');await settle(popup);await frame('player-a', popup);await capture('inline-present-new-tab', {}, popup);await popup.close();
    await current.locator('#prototype-inline-preview-close').click();assert.equal(await visible('#prototype-inline-preview'), false);
    await eventually(() => current.evaluate(() => document.activeElement?.id), value => value === 'inspector-present-trigger', 'Inline exact invoking trigger focus restoration');await capture('inline-closed-button');
    await current.locator('#inspector-present-trigger').click();await current.locator('[data-prototype-view-mode="preview"]').click();
    await eventually(() => observe(), after => after.inlineDataset?.prototypePreviewLoadState === 'ready', 'Second inline child ready', 30000);
    const childHref = (await observe()).child.href, child = current.frames().find(candidate => candidate.url() === childHref);assert.ok(child);
    await child.locator('body').focus();
    // Playwright Frames have no keyboard object. A locator press sends the real
    // key through the current child document and its native keyboard owner.
    await child.locator('body').press('Escape');
    await eventually(() => visible('#prototype-inline-preview'), value => value === false, 'Child native Escape closes parent');await capture('inline-closed-child-escape');
  });

  await group('Inline actual loader failure, Restart retry/new nonce and old-nonce rejection', async () => {
    controls.childManifestFailures = 1;
    await current.locator('#inspector-present-trigger').click();await current.locator('[data-prototype-view-mode="preview"]').click();
    const failed = baselineChildLoaderErrorGap
      ? await eventually(() => observe(), after => after.child?.bodyClass?.includes('viewer-loading-error') && after.child.loadError.trim(), 'Actual baseline child loader failure', 30000)
      : await eventually(() => observe(), after => after.inlineDataset?.prototypePreviewLoadState === 'error', 'Native child loader failure', 30000);
    if (baselineChildLoaderErrorGap) capabilities.push({ family: 'Immutable native pre-bootstrap child loader failure', actualChildError: failed.child.loadError,
      parentPhase: failed.inlineDataset?.prototypePreviewLoadState, acceptedParentError: failed.inlineDataset?.prototypePreviewLoadState === 'error',
      pendingDefect: failed.inlineDataset?.prototypePreviewLoadState !== 'error', qualification: 'Legacy loader fails before native Preview controller installation; native-candidate and React require actual parent error observation' });
    await capture('inline-child-loader-error');const oldHref = new URL(failed.child.href), oldNonce = oldHref.searchParams.get('prototype-flow-preview-nonce');
    if (expectPreviewNonce) assert.ok(oldNonce);
    await current.locator('#prototype-inline-preview-restart').click();
    const retried = await eventually(() => observe(), after => after.inlineDataset?.prototypePreviewLoadState === 'ready', 'Actual inline retry ready', 30000);
    const newNonce = new URL(retried.child.href).searchParams.get('prototype-flow-preview-nonce');
    if (expectPreviewNonce) { assert.ok(newNonce);assert.notEqual(newNonce, oldNonce); }
    await capture('inline-retry-ready-new-nonce', { oldNonce: oldNonce || null, newNonce: newNonce || null });
    if (!oldNonce || !newNonce) {
      assert.equal(expectPreviewNonce, false, 'Only immutable baseline may lack the nonce protocol');
      await capture('inline-old-nonce-unsupported-baseline', { protocolCapability: 'absent', negativeProbeAcceptance: false,
        qualification: 'No native nonce exists; no fake successful message or old-nonce rejection is synthesized' });
      await current.locator('#prototype-inline-preview-close').click();return;
    }
    const child = current.frames().find(candidate => candidate.url() === retried.child.href);assert.ok(child);
    const before = await observe();
    await child.evaluate(({ nonce }) => parent.postMessage({ type: 'figmig:prototype-flow-preview-load-state', status: 'error', nodeId: 'player-a', nonce, error: 'Old nonce must not replace ready' }, location.origin), { nonce: oldNonce });
    await child.evaluate(({ nonce }) => parent.postMessage({ type: 'figmig:prototype-flow-preview-state', nodeId: 'player-a', nonce, frameId: 'player-c', previousEnabled: false, nextEnabled: false }, location.origin), { nonce: oldNonce });
    await current.evaluate(({ nonce }) => document.getElementById('prototype-inline-preview-frame').contentWindow.postMessage({ type: 'figmig:prototype-flow-preview-command', nodeId: 'player-a', nonce, command: 'next' }, location.origin), { nonce: oldNonce });
    await current.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const rejected = await capture('inline-old-nonce-rejected', { negativeProbe: { oldNonce, newNonce, kinds: ['load','state','command'] } });
    assert.equal(rejected.inlineDataset.prototypePreviewLoadState, 'ready');assert.equal(rejected.child.frameId, before.child.frameId);invariant(before, rejected, 'Old nonce protocol inputs');
    await current.locator('#prototype-inline-preview-close').click();
  });

  await group('parent Page transition Inline lifecycle and complete authoring invariants', async () => {
    await current.locator('#inspector-present-trigger').click();await current.locator('[data-prototype-view-mode="preview"]').click();
    await eventually(() => observe(), after => after.inlineDataset?.prototypePreviewLoadState === 'ready', 'Page retirement initial ready', 30000);
    const before = await observe();await current.locator('[data-page-id="player-other-page"]').click();await settle(current);
    const after = await capture('inline-page-transition-observed');assert.equal(after.state.pageId, 'player-other-page');
    const hidden = after.elements['#prototype-inline-preview'].hidden;
    if (expectReact) assert.equal(hidden, true, 'React cutover must retire the old Page opening');
    else {
      capabilities.push({ family: 'Native Inline Page retirement', observedHidden: hidden, accepted: hidden,
        pendingDefect: !hidden, nonceProtocolRequired: expectPreviewNonce,
        qualification: hidden ? 'Literal native Page transition observed; no React replacement acceptance'
          : 'Native opening remained visible after Page transition; pending lifecycle defect, independent of repaired nonce protocol' });
    }
    if (!hidden) {
      await current.locator('#prototype-inline-preview-close').click();
    }
    invariant(before, after, 'Page retirement');
    await current.reload();await settle(current);await capture('inline-reload-closed');assert.equal(await visible('#prototype-inline-preview'), false);
  });

  await group('Inline native no-device and custom geometry via actual Page/Layer/Preview entrances', async () => {
    for (const [pageId, nodeId, expectedMode] of [['player-other-page','player-other','presentation'],['player-custom-page','player-custom','custom']]) {
      if ((await observe()).state.pageId !== pageId) { await current.locator(`[data-page-id="${pageId}"]`).click();await settle(current); }
      await current.locator(`#sidebar-panel .layer-row[data-node-id="${nodeId}"]`).click();await current.locator('#inspector-present-trigger').click();await current.locator('[data-prototype-view-mode="preview"]').click();
      const ready = await eventually(() => observe(), after => after.inlineDataset?.prototypePreviewLoadState === 'ready', `Inline ${expectedMode} child ready`, 30000);
      assert.equal(ready.inlineDataset.prototypeDevicePreviewMode, expectedMode);assert.equal(ready.elements['#prototype-inline-preview-device-frame'].hidden, true);
      await capture(`inline-geometry-${expectedMode}`);await current.locator('#prototype-inline-preview-close').click();
    }
  });

  await group('real native offline failure/no-document, cancellation and private cached-document attempt', async () => {
    current = await newOwned();await open({}, current);await advanced();await current.locator('[data-prototype-playback-advanced-option="offline"]').click();
    const terminal = await eventually(() => observe(), after => after.elements['#prototype-playback-offline-status']?.hidden === false
      && after.elements['#prototype-playback-offline-status'].attributes['data-status'] === 'error', 'Actual native offline failure', 30000);
    assert.match(terminal.elements['#prototype-playback-offline-status'].text, /Could not download prototype/);
    await capture('player-offline-no-document-observed');
    capabilities.push({ family: 'Offline no-document', success: false, actualNativeFailure: true, diagnostic: terminal.offline, observedText: terminal.elements['#prototype-playback-offline-status'].text });
    await current.locator('#prototype-playback-offline-status-close').click();await capture('player-offline-error-closed');
    current = await newOwned();await open({ doc: true }, current);
    await eventually(() => observe(), after => after.offline?.cacheReady === true || after.offline?.lastError, 'Actual offline bootstrap cache attempt', 30000);
    await advanced();await current.locator('[data-prototype-playback-advanced-option="offline"]').click();
    // Observe before the real Close input, without a slow PNG capture consuming
    // the native success delay. A completed request has no actionable Close.
    const pending = await observe(), closeObserved = pending.elements['#prototype-playback-offline-status'].hidden === false;
    if (closeObserved) await current.locator('#prototype-playback-offline-status-close').click();
    await current.waitForTimeout(900);
    const cancelled = await capture('player-offline-native-request-closed', { phaseAtClose: pending.elements['#prototype-playback-offline-status'].text,
      requestObservationBeforeClose: pending, actualCloseInvoked: closeObserved,
      qualification: closeObserved ? 'Actual visible status Close input before the later native completion observation' : 'Native request already completed before Close was observable; no cancellation proof claimed' });
    assert.equal(cancelled.elements['#prototype-playback-offline-status'].hidden, true);invariant(pending, cancelled, 'Offline current request close');
    await advanced();
    if (await current.locator('[data-prototype-playback-advanced-option="offline"]').getAttribute('aria-checked') === 'true') {
      await current.locator('[data-prototype-playback-advanced-option="offline"]').click();await advanced();
    }
    await current.locator('[data-prototype-playback-advanced-option="offline"]').click();
    const attempt = await eventually(() => observe(), after => {
      const status = after.elements['#prototype-playback-offline-status'];return status?.hidden === false && status.attributes['data-status'] === 'error'
        || after.offline?.shellReady === true && after.offline?.cacheReady === true && after.offline?.assetsReady === true && after.offline?.cacheDurable === true && status?.hidden === true;
    }, 'Actual offline terminal/cache readiness', 30000);
    const available = attempt.offline.shellReady === true && attempt.offline.cacheReady === true && attempt.offline.assetsReady === true && attempt.offline.cacheDurable === true && attempt.elements['#prototype-playback-offline-status'].hidden;
    await capture('player-offline-document-terminal', { actualAvailableOffline: available });
    capabilities.push({ family: 'Offline cached document', success: available, actualNativeAttempt: true, diagnostic: attempt.offline,
      qualification: 'Private native IndexedDB/service-worker attempt; does not certify OS durability, live backend or arbitrary production cache completeness' });
    if (available) {
      await context.setOffline(true);await current.reload();await settle(current);await frame('player-a');await capture('player-offline-real-network-disabled-reload');
      assert.equal((await observe()).offline.restored, true);await context.setOffline(false);
    } else await current.locator('#prototype-playback-offline-status-close').click();
  });

  await group('readonly loader access and actual HTTP revocation, no fake permission setter', async () => {
    assert.equal((await observe()).state.localDrag, null);await capture('player-viewer-role-document');
    controls.documentStatus = 403;current = await newOwned();await current.goto(editorPlayerReactQaHref(origin, { doc: true }));
    await current.waitForFunction(() => document.body.classList.contains('viewer-loading-error') || document.getElementById('viewer-loading-error')?.textContent?.trim(), null, { timeout: 30000 });
    const revoked = await capture('player-access-http-revoked');assert.equal(revoked.frameId, '');assert.ok(revoked.bootError.trim());
    assert.ok(!revoked.bodyClass.includes('viewer-ready'));controls.documentStatus = 0;
    capabilities.push({ family: 'Access revocation', actualLoaderHttpStatus: 403, readonlyNativeOwner: true, qualification: 'Loader transition only; no live ACL/realtime revocation claim' });
  });

  await group('standalone native loader error and recovered clean bootstrap', async () => {
    controls.manifestFailure = true;current = await newOwned();await current.goto(editorPlayerReactQaHref(origin));
    await current.waitForFunction(() => document.body.classList.contains('viewer-loading-error'), null, { timeout: 30000 });
    const failed = await capture('player-loader-manifest-error');assert.equal(failed.frameId, '');assert.ok(failed.bootError.trim());
    controls.manifestFailure = false;await current.reload();await settle(current);await frame('player-a');await capture('player-loader-recovered');
  });
  for (const target of ownedPages) if (!target.isClosed() && new URL(target.url()).origin === origin) {
    const observed = await observe(target);assert.deepEqual(observed.evidence.sockets, [], 'No realtime socket connection attempts');
  }
  capabilities.push({ family: 'Authoring/records', noAuthoredMutationExpected: true, completeUnknownRecords: true, clocksAndHistory: 'literal full capture',
    qualification: 'Player presentation/runtime state only; no engine rewrite or latency/Figma launch acceptance inferred' });
  await emit();await emitArtifact('player-coverage.json', JSON.stringify({ groups: checks, outcomes: outcomes.map(outcome => outcome.name), capabilities,
    explicitLimits: ['No live backend, realtime peers, arbitrary imported media/gamepad or OS fullscreen guarantee',
      'No Player download control exists; runner collects every actual browser download event and bytes without inventing an export button',
      'Untrusted old-nonce messages and declared provider failures are negative probes, not successful command acknowledgements',
      'Full PNGs, complete raw scenes, records, history, URLs, clocks and IDs are preserved without normalization'] }, null, 2));
}
