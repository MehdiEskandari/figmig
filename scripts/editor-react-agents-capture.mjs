import assert from 'node:assert/strict';

export const AGENTS_FIXTURE_NAME = 'Agents migration fixture';
export const AGENTS_FIXTURE_MARKER = 'editor-agents-v1';
export const AGENTS_FIXTURE_SESSION = 'figmig:editor-agents-fixture:v1';
export const AGENTS_SETUP_TABS = Object.freeze(['claude', 'codex', 'cursor', 'xcode', 'vscode', 'gemini', 'kiro', 'other']);

export function createAgentsFixture() {
  const nodes = [];
  const add = (id, parentId, name, type, x, y, width, height, fill) => {
    const parent = nodes.find(node => node.id === parentId), worldX = (parent?.x || 0) + x, worldY = (parent?.y || 0) + y;
    nodes.push({ id, parentId, pageId: parent?.pageId || parentId, name, type, kind: type,
      visible: true, opacity: 1, x: worldX, y: worldY, width, height, localWidth: width, localHeight: height,
      localTransform: { m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y },
      absoluteTransform: { m00: 1, m01: 0, m02: worldX, m10: 0, m11: 1, m12: worldY },
      fills: [{ type: 'SOLID', color: fill, opacity: 1 }], sort_index: nodes.filter(node => node.parentId === parentId).length });
  };
  // frame-a/frame-b also satisfy the shared base editor runner's real selection checks.
  add('frame-a', 'page-1', 'frame-a', 'FRAME', 0, 0, 300, 200, '#576EB4');
  add('agents-card-mark', 'frame-a', 'Safe shape <fixture> & فارسی', 'RECTANGLE', 30, 30, 80, 60, '#FFFFFF');
  add('frame-b', 'page-1', 'frame-b', 'FRAME', 500, 400, 300, 200, '#BD6E4B');
  add('agents-other-frame', 'agents-other-page', 'Other page frame', 'FRAME', 0, 0, 200, 150, '#478D73');
  for (const node of nodes) node.childCount = nodes.filter(child => child.parentId === node.id).length;
  return { schemaVersion: 1, sourceFile: AGENTS_FIXTURE_NAME,
    meta: { file_name: AGENTS_FIXTURE_NAME, migration_fixture: AGENTS_FIXTURE_MARKER },
    pages: [['page-1', 'Canvas'], ['agents-other-page', 'Other page']].map(([id, name], sort_index) => ({
      id, name, sort_index, nodeCount: nodes.filter(node => node.pageId === id).length,
      topLevelIds: nodes.filter(node => node.parentId === id).map(node => node.id), bounds: { x: 0, y: 0, w: 850, h: 650 },
    })), nodes, tree: null, imageMap: {}, fontFaceCss: '', installedFontFamilies: ['Arial'], embeddedFontFamilies: [] };
}

export function createAgentsThreads(now = Date.now()) {
  return [
    { id: 'fixture-older', title: 'Older design', createdAt: now - 600000, updatedAt: now - 600000,
      messages: [{ id: 'older-message', role: 'assistant', text: 'Needle preview from an older chat', createdAt: now - 600000 }] },
    { id: 'fixture-latest', title: 'Latest <safe> & فارسی', createdAt: now - 120000, updatedAt: now - 120000,
      messages: [{ id: 'latest-user', role: 'user', text: 'Literal <script>fixture</script>', createdAt: now - 120000 },
        { id: 'latest-assistant', role: 'assistant', text: 'Fixture answer & second line\nRetained text', createdAt: now - 120000 }] },
  ];
}

export async function assertAgentsFixture(page) {
  assert.ok(process.env.FIGMIG_EDITOR_AGENTS_CAPTURE === '1' || process.env.FIGMIG_EDITOR_FOCUS_CHECK === 'agents',
    'Set FIGMIG_EDITOR_AGENTS_CAPTURE=1 or FIGMIG_EDITOR_FOCUS_CHECK=agents explicitly');
  const url = new URL(page.url());
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname), 'Agents checks require the private loopback runner');
  assert.equal(url.protocol, 'http:'); assert.equal(url.pathname, '/design/'); assert.equal(url.searchParams.get('audit'), '1');
  const manifestPath = url.searchParams.get('manifest');
  assert.ok(['/fixture.json', '/agents-fixture.json'].includes(manifestPath), 'Use only the private Agents manifest route');
  for (const key of ['doc', 'branch-id', 'version-id']) assert.equal(url.searchParams.has(key), false, `Unexpected ${key} context`);
  const response = await page.request.get(new URL(manifestPath, url).href); assert.ok(response.ok());
  const fixture = await response.json();
  assert.equal(fixture.sourceFile, AGENTS_FIXTURE_NAME); assert.equal(fixture.meta?.migration_fixture, AGENTS_FIXTURE_MARKER);
  return { url, fixture };
}

// Runs before scripts only while this helper's same-origin session marker is
// present. This provides fake service/clipboard boundaries, never viewer state
// or UI commands. The native Connect button invokes the actual public API.
export function installAgentsFixtureServices({ marker, sessionKey }) {
  const url = new URL(location.href);
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
      || url.pathname !== '/design/' || url.searchParams.get('audit') !== '1'
      || !['/fixture.json', '/agents-fixture.json'].includes(url.searchParams.get('manifest'))
      || ['doc', 'branch-id', 'version-id'].some(key => url.searchParams.has(key))
      || sessionStorage.getItem(sessionKey) !== marker) return;
  window.FIGMIG_ENABLE_CODEX_BRIDGE = false;
  const fixture = window.__editorAgentsFixture = { clipboard: [], calls: [], statusCalls: 0,
    connectOnRequest: false, replyMode: 'held', statusMode: 'offline', replies: [], statuses: [], signals: [] };
  const status = () => {
    fixture.statusCalls++;
    if (fixture.statusMode === 'ready') return Promise.resolve({ ready: true });
    if (fixture.statusMode === 'held') return new Promise((resolve, reject) => fixture.statuses.push({ resolve, reject }));
    return Promise.reject(new Error('Fixture bridge is offline. No external service was contacted.'));
  };
  const bridge = { status, send(request, options = {}) {
    fixture.calls.push({ prompt: request.prompt, mode: request.mode, model: request.model, effort: request.effort, method: request.method, phase: request.phase || '' });
    fixture.signals.push(options.signal);
    if (fixture.replyMode === 'error') return Promise.reject(new Error('Fixture reply failed.'));
    return new Promise((resolve, reject) => fixture.replies.push({ resolve, reject }));
  } };
  // status-only cannot qualify as an Agents bridge: native needs send/run/chat.
  window.FigmigCodexBridge = { status };
  window.addEventListener('figmig:codex-connect-request', () => {
    if (fixture.connectOnRequest) window.FigmigAgents.connect(bridge);
  });
  fixture.readySetup = () => { fixture.statusMode = 'ready'; window.FigmigCodexBridge = bridge; };
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
    writeText: async value => { fixture.clipboard.push(String(value)); },
    readText: async () => fixture.clipboard.at(-1) || '',
  } });
  // There is deliberately no live microphone provider in this fixture.
  Object.defineProperty(window, 'SpeechRecognition', { configurable: true, value: undefined });
  Object.defineProperty(window, 'webkitSpeechRecognition', { configurable: true, value: undefined });
}

export async function captureAgents({ page, checks, shot, expectReact = false }) {
  const { url } = await assertAgentsFixture(page), originalUrl = url.href;
  const originalStorage = await page.evaluate(() => ({ local: Object.entries(localStorage), session: Object.entries(sessionStorage) }));
  const manifestUrl = new URL(url.searchParams.get('manifest'), url).href;
  const chatKey = `figma-viewer:agent-chats:v1:${manifestUrl}`;
  const sidebar = page.locator('#agents-sidebar'), draft = page.locator('[data-agents-draft]');
  const setup = page.locator('#agent-setup-modal-root'), make = page.locator('#make-workspace-root');
  const focusIs = locator => locator.evaluate(element => element === document.activeElement);
  const settle = async () => {
    await page.locator('#viewer-loading-skeleton').waitFor({ state: 'hidden', timeout: 45000 });
    await page.waitForFunction(() => { const viewport = document.getElementById('viewport');
      return viewport && viewport.getAttribute('aria-busy') !== 'true' && !viewport.classList.contains('is-page-switch-settling'); }, null, { timeout: 45000 });
    await page.evaluate(async () => { await document.fonts.ready; await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
  };
  const capture = async name => { await settle(); await shot(name); };
  const agents = async () => { await page.locator('.sidebar-left-rail [data-sidebar-mode="agents"]').click(); await sidebar.waitFor(); await settle();
    if (expectReact) assert.equal(await page.locator('[data-editor-agents="react"]').count(), 1); };
  const file = async () => { await page.locator('.sidebar-left-rail [data-sidebar-mode="file"]').click(); await settle(); };
  const openSetup = async () => {
    await file(); await page.locator('[data-inspector-tab="design"]').click();
    await page.locator('.viewer-canvas-focus-target[role="application"]').focus(); await page.keyboard.press('Escape');
    await page.locator('[data-design-page-agents-action="setup"]').click(); await setup.waitFor();
    if (expectReact) assert.equal(await page.locator('[data-editor-agent-setup="react"]').count(), 1);
  };
  const modeMenu = async () => { await page.locator('[data-agents-action="toggle-mode-menu"]').click(); await page.locator('.agents-mode-menu').waitFor(); await settle(); };
  const openMake = async () => {
    await file();
    const row = page.locator('.layer-row[data-node-id="frame-a"]'); await row.waitFor();
    await row.locator('.layer-name').click({ button: 'right' });
    await page.locator('#context-menu [data-context-action="send-to-figma-make"]').click(); await make.waitFor(); await settle();
    if (expectReact) assert.equal(await page.locator('[data-editor-make="react"]').count(), 1);
  };
  const assertReturn = async () => {
    if (expectReact) { await settle(); assert.equal(await focusIs(page.locator('[data-design-page-agents-action="setup"]')), true); }
  };
  let failure, phase = 'fixture preparation';
  try {
    await page.addInitScript(installAgentsFixtureServices, { marker: AGENTS_FIXTURE_MARKER, sessionKey: AGENTS_FIXTURE_SESSION });
    // Navigation flushes the old editor's pagehide writes before fixture state.
    await page.goto(manifestUrl);
    await page.evaluate(({ sessionKey, marker }) => {
      localStorage.clear(); sessionStorage.clear(); sessionStorage.setItem(sessionKey, marker);
      localStorage.setItem('figmig:agents:mode:v1', 'standard');
    }, { sessionKey: AGENTS_FIXTURE_SESSION, marker: AGENTS_FIXTURE_MARKER });
    url.hash = 'page=page-1'; url.searchParams.set('restore-local-scene', '0');
    await page.goto(url.href); await settle(); await agents();
    phase = 'empty and new chat';
    assert.equal(await page.locator('[data-agents-view="chats"]').count(), 1);
    assert.match(await page.locator('.agents-empty-list').innerText(), /No chats yet/); await capture('agents-chats-empty');
    await page.locator('[data-agents-action="new-chat"]').click(); await draft.waitFor(); await settle();
    assert.equal(await focusIs(draft), true); assert.equal(await page.locator('.agents-send-button').isDisabled(), true);
    await capture('agents-new-chat-disconnected');
    const starter = page.locator('[data-agents-starter]').first(), starterText = await starter.getAttribute('data-agents-starter');
    await starter.click(); await settle(); assert.equal(await draft.inputValue(), starterText); assert.equal(await focusIs(draft), true);
    await page.locator('[data-agents-action="connect"]').click(); await page.locator('.agents-error').waitFor();
    assert.match(await page.locator('.agents-error').innerText(), /No Codex bridge/); await capture('agents-connect-offline');
    await page.locator('[data-agents-action="dictate"]').click();
    assert.match(await page.locator('.agents-error').innerText(), /Dictation is not available/);
    await draft.fill('First line'); await draft.press('End'); await draft.press('Shift+Enter'); await draft.press('b');
    assert.equal(await draft.inputValue(), 'First line\nb');
    assert.equal(await page.evaluate(() => window.__editorAgentsFixture.calls.length), 0);
    checks.push('Agents real rail, empty/new chat, starter draft, disconnected error and unsupported Dictate preserve native UI; Shift+Enter edits without a service request');

    phase = 'preferences and context';
    await modeMenu(); await capture('agents-mode-menu');
    for (const section of ['method', 'model', 'effort']) {
      await page.locator(`[data-agents-settings-section="${section}"]`).click();
      await capture(`agents-${section}-options`);
      const option = page.locator(`[data-agents-${section}]`).last(), value = await option.getAttribute(`data-agents-${section}`);
      await option.click(); assert.equal(await page.evaluate(key => localStorage.getItem(key), `figmig:agents:${section}:v1`), value);
    }
    await page.locator('[data-agents-mode="instant"]').click();
    assert.match(await page.locator('[data-agents-action="toggle-mode-menu"]').getAttribute('aria-label'), /Professional & Fast/);
    await modeMenu(); await page.locator('[data-agents-mode="standard"]').click();
    await modeMenu();
    if (expectReact) {
      assert.equal(await page.evaluate(() => !!document.activeElement?.closest('[data-agents-action="toggle-mode-menu"],.agents-mode-menu')), true,
        'React toggle must retain natural focus on its trigger/menu before Escape');
    } else {
      // Native render replaces the clicked trigger, leaving body focused. Its
      // delegated Escape handler only owns keys from inside the sidebar. Test
      // that supported native path without masking React focus retention.
      await page.locator('[data-agents-mode="standard"]').focus();
      checks.push('NATIVE-UNAVAILABLE: natural Agents mode-toggle focus is lost by native markup replacement; baseline Escape uses an explicitly focused visible menu item');
    }
    await page.keyboard.press('Escape'); await settle();
    assert.equal(await page.locator('.agents-mode-menu').count(), 0); assert.equal(await focusIs(draft), true);
    await page.locator('[data-agents-action="toggle-context"]').click(); await capture('agents-context-menu');
    await page.locator('[data-agents-context="selection"]').click(); assert.equal(await page.locator('.agents-library-menu').count(), 0);
    checks.push('Agents native mode/method/model/effort controls persist actual option values; Escape restores draft focus and context choices retain their existing dismiss-only behavior');

    // These are separately identified fixture-service transactions. All input,
    // submission and transcript persistence still go through native UI owners.
    phase = 'fixture service transactions';
    await page.evaluate(() => { window.__editorAgentsFixture.connectOnRequest = true; });
    await page.locator('[data-agents-action="connect"]').click();
    assert.equal(await page.locator('[data-agents-action="connect"]').count(), 0);
    await draft.fill('Fixture held request'); await draft.press('Enter');
    await page.locator('.agents-message.is-pending').waitFor();
    assert.equal(await page.locator('.agents-send-button').isDisabled(), true);
    await draft.fill('Duplicate should not submit'); await draft.press('Enter');
    assert.equal(await page.evaluate(() => window.__editorAgentsFixture.calls.length), 1);
    await capture('agents-fixture-reply-pending');
    await page.evaluate(() => window.__editorAgentsFixture.replies.shift().resolve({ text: 'Literal <script>fixture</script> & پاسخ', mode: 'standard' }));
    await page.locator('.agents-message.is-pending').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('.agents-message.is-agent .agents-message-bubble').last().innerText(), 'Literal <script>fixture</script> & پاسخ');
    assert.equal(await page.locator('.agents-message-bubble script').count(), 0); await capture('agents-fixture-reply-complete');
    await page.evaluate(() => { window.__editorAgentsFixture.replyMode = 'error'; });
    await draft.fill('Fixture failure request'); await draft.press('Enter'); await page.locator('.agents-error').waitFor();
    assert.equal(await page.locator('.agents-error').innerText(), 'Fixture reply failed.'); await capture('agents-fixture-reply-error');
    const persisted = await page.evaluate(key => JSON.parse(localStorage.getItem(key) || '[]'), chatKey);
    assert.equal(persisted.length, 1); assert.equal(persisted[0].messages.filter(message => message.role === 'user').length, 2);
    assert.equal(persisted[0].messages.filter(message => message.role === 'assistant').length, 1);
    checks.push('Fixture-only fake service: real Enter sends exactly once while held, exposes pending/failure, escapes reply text and persists two user messages plus one assistant reply; no external service or canvas actions were invoked');

    phase = 'persisted chats and search';
    await page.goto(manifestUrl);
    await page.evaluate(({ key, threads }) => localStorage.setItem(key, JSON.stringify(threads)), { key: chatKey, threads: createAgentsThreads() });
    await page.goto(url.href); await settle(); await agents();
    assert.deepEqual(await page.locator('[data-agents-thread]').evaluateAll(rows => rows.map(row => row.dataset.agentsThread)), ['fixture-latest', 'fixture-older']);
    await capture('agents-chats-saved');
    const search = page.locator('[data-agents-search]'); await search.fill('Needle preview'); await settle();
    assert.deepEqual(await page.locator('[data-agents-thread]').evaluateAll(rows => rows.map(row => row.dataset.agentsThread)), ['fixture-older']);
    assert.equal(await focusIs(search), true); await capture('agents-chats-search');
    await search.fill('no-fixture-chat'); assert.match(await page.locator('.agents-empty-list').innerText(), /No chats found/); await capture('agents-chats-search-empty');
    await search.fill(''); await page.locator('[data-agents-thread="fixture-latest"]').click();
    assert.equal(await page.locator('.agents-message.is-user .agents-message-bubble').innerText(), 'Literal <script>fixture</script>');
    await capture('agents-saved-thread'); await page.locator('[data-agents-action="back"]').click();
    assert.equal(await page.locator('[data-agents-view="chats"]').count(), 1);
    checks.push('Agents actual persisted-chat hydration sorts by update time, searches title/last preview, keeps input focus, renders no-results and escaped transcripts, and returns through Back');

    phase = 'setup offline tabs and navigation';
    await openSetup(); await page.locator('.agent-setup-connection.is-offline').waitFor();
    assert.equal(await setup.locator('[role="dialog"]').getAttribute('aria-modal'), 'true');
    for (const tab of AGENTS_SETUP_TABS) {
      await page.locator(`[data-agent-setup-tab="${tab}"]`).click();
      assert.equal(await page.locator('#agent-setup-panel').getAttribute('aria-labelledby'), `agent-setup-${tab}-tab`);
      assert.equal(await page.locator(`[data-agent-setup-tab="${tab}"]`).getAttribute('aria-selected'), 'true');
      await capture(`agents-setup-${tab}`);
    }
    await page.keyboard.press('Home'); await settle(); assert.equal(await focusIs(page.locator('[data-agent-setup-tab="claude"]')), true);
    await page.keyboard.press('ArrowUp'); await settle(); assert.equal(await focusIs(page.locator('[data-agent-setup-tab="other"]')), true);
    await page.keyboard.press('ArrowDown'); await settle(); assert.equal(await focusIs(page.locator('[data-agent-setup-tab="claude"]')), true);
    await page.keyboard.press('End'); await settle(); assert.equal(await focusIs(page.locator('[data-agent-setup-tab="other"]')), true);
    const copy = page.locator('[data-agent-setup-copy]').first(), copyValue = await copy.getAttribute('data-agent-setup-copy');
    await copy.click(); assert.equal(await page.evaluate(() => window.__editorAgentsFixture.clipboard.at(-1)), copyValue);
    const learnMore = setup.locator('a'); assert.equal(await learnMore.getAttribute('target'), '_blank'); assert.equal(await learnMore.getAttribute('rel'), 'noreferrer');
    if (expectReact) {
      await setup.locator('[data-agent-setup-action="done"]').focus(); await page.keyboard.press('Tab');
      assert.equal(await focusIs(setup.locator('[data-agent-setup-action="close"]')), true);
    }
    await page.keyboard.press('Escape'); await setup.waitFor({ state: 'hidden' }); await assertReturn();
    for (const action of ['done', 'close', 'backdrop']) {
      await openSetup(); await page.locator('.agent-setup-connection.is-offline').waitFor();
      await setup.locator(`[data-agent-setup-action="${action}"]`).click(action === 'backdrop' ? { position: { x: 2, y: 2 } } : {});
      await setup.waitFor({ state: 'hidden' }); await assertReturn();
    }
    checks.push('Setup real inspector entry captures all eight native provider tabs, offline state, vertical wrap/Home/End, clipboard command, link attributes, Escape, Done, Close and backdrop dismissal');

    phase = 'fixture setup status transactions';
    await page.evaluate(() => { window.__editorAgentsFixture.statusMode = 'held'; });
    await openSetup(); await page.locator('.agent-setup-connection.is-checking').waitFor();
    assert.equal(await page.locator('[data-agent-setup-action="retry"]').isDisabled(), true); await capture('agents-setup-checking');
    await page.locator('[data-agent-setup-action="close"]').click();
    await page.evaluate(() => window.__editorAgentsFixture.statuses.shift().resolve({ ready: true }));
    await settle(); assert.equal(await setup.isVisible(), false); assert.equal(await page.evaluate(() => window.FigmigAgents.isConnected()), false);
    await page.evaluate(() => { window.__editorAgentsFixture.statusMode = 'offline'; });
    await openSetup(); await page.locator('.agent-setup-connection.is-offline').waitFor();
    await page.evaluate(() => window.__editorAgentsFixture.readySetup());
    await page.locator('[data-agent-setup-action="retry"]').click(); await page.locator('.agent-setup-connection.is-ready').waitFor();
    await capture('agents-setup-ready'); await page.locator('[data-agent-setup-action="open-agents"]').click();
    await setup.waitFor({ state: 'hidden' }); await draft.waitFor(); await settle(); assert.equal(await focusIs(draft), true);
    checks.push('Fixture-only status: closing a held setup request prevents late connection/reopen; Retry reaches Ready through the real bridge contract, and Open Agents closes setup and focuses a new chat');

    phase = 'Make context entry and generated resource';
    await openMake(); await settle();
    const makeOwnsFocus = await focusIs(page.locator('[data-make-input]'));
    if (expectReact) {
      assert.equal(makeOwnsFocus, true, 'React Make launch must keep natural input focus after the context-menu handoff');
    } else if (!makeOwnsFocus) {
      // The native Make controller focuses synchronously, but the Layers
      // context-menu close then queues a canvas focus RAF. Keep this observed
      // baseline gap; subsequent steps use real Make buttons, with no forced
      // input focus. The replacement must fix that ownership handoff.
      checks.push('NATIVE-UNAVAILABLE: Make context launch loses its input focus to the legacy context-menu canvas-return callback; React must retain natural input focus');
    }
    assert.equal(await page.locator('[data-make-preview]').getAttribute('sandbox'), 'allow-scripts'); await capture('agents-make-preview');
    await page.locator('[data-make-view="code"]').click();
    const initialHtml = await page.locator('.make-workspace-output pre code').innerText();
    assert.match(initialHtml, /<!doctype html>/); assert.match(initialHtml, /<svg/); await capture('agents-make-code');
    await page.locator('[data-make-copy]').click();
    assert.equal(await page.evaluate(() => window.__editorAgentsFixture.clipboard.at(-1)), initialHtml);
    await page.locator('[data-make-suggestion="Add hover feedback and a click toggle interaction"]').click();
    await page.locator('[data-make-preview]').waitFor();
    const artifact = page.frameLocator('[data-make-preview]').locator('.prototype-artifact'); await artifact.waitFor();
    await artifact.click(); assert.match(await artifact.getAttribute('class'), /is-active/);
    await artifact.evaluate(async element => {
      await Promise.all(element.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {})));
    });
    await capture('agents-make-interaction');
    await page.locator('[data-make-input]').fill('Make this responsive on a dark background');
    await page.locator('[data-make-form] button[type="submit"]').click();
    await page.locator('[data-make-view="code"]').click();
    const generated = await page.locator('.make-workspace-output pre code').innerText();
    assert.match(generated, /width:min\(92vw, 960px\)/); assert.match(generated, /background:#111318/);
    assert.equal(await page.locator('.make-workspace-message.is-user').count(), 2); await capture('agents-make-generated-code');
    await page.locator('[data-make-input]').fill('Retained Make draft'); await page.locator('[data-make-close]').click();
    await make.waitFor({ state: 'hidden' }); await settle();
    assert.equal(await focusIs(page.locator('.viewer-canvas-focus-target[role="application"]')), true);
    await openMake(); assert.equal(await page.locator('[data-make-input]').inputValue(), 'Retained Make draft');
    assert.equal(await page.locator('.make-workspace-output pre code').innerText(), generated);
    assert.equal(await page.locator('.make-workspace-message.is-user').count(), 2);
    if (expectReact) assert.equal(await focusIs(page.locator('[data-make-input]')), true);
    else if (!await focusIs(page.locator('[data-make-input]'))) {
      checks.push('NATIVE-UNAVAILABLE: settled same-source Make reopen also loses focus to the context-menu canvas callback; baseline Escape uses a real click into its input');
      await page.locator('[data-make-input]').click();
    }
    await page.keyboard.press('Escape'); await make.waitFor({ state: 'hidden' });
    // Exercise the separate retained Prototype inspector launch command too.
    await page.locator('[data-inspector-tab="prototype"]').click(); await page.locator('[data-prototype-make-action]').click();
    await make.waitFor(); await page.locator('[data-make-close]').click(); await make.waitFor({ state: 'hidden' });
    checks.push('Make real frame context and Prototype launch commands preserve sandboxed generated preview/code, Copy HTML, actual iframe click interaction, typed prompt generation and same-source close/reopen reuse');
    if (expectReact) {
      checks.push('React-only setup acceptance: one replacement root, modal Tab containment and trigger focus restoration after every dismissal');
      phase = 'React Make source lifetime';
      await page.locator('[data-inspector-tab="design"]').click();
      const otherName = page.locator('.layer-row[data-node-id="frame-b"] .layer-name');
      await otherName.dblclick();
      const otherRename = page.locator('.layer-row[data-node-id="frame-b"] [data-layer-rename-input]');
      await otherRename.fill('Unrelated frame edit'); await otherRename.press('Enter'); await settle();
      await openMake();
      assert.equal(await page.locator('[data-make-input]').inputValue(), 'Retained Make draft');
      assert.equal(await page.locator('.make-workspace-output pre code').innerText(), generated);
      assert.equal(await page.locator('.make-workspace-message.is-user').count(), 2);
      await page.locator('[data-make-close]').click(); await make.waitFor({ state: 'hidden' });
      const sourceName = page.locator('.layer-row[data-node-id="frame-a"] .layer-name');
      await sourceName.dblclick();
      const sourceRename = page.locator('.layer-row[data-node-id="frame-a"] [data-layer-rename-input]');
      await sourceRename.fill('Updated Make source'); await sourceRename.press('Enter'); await settle();
      await openMake(); assert.equal(await page.locator('[data-make-input]').inputValue(), '');
      assert.equal(await page.locator('.make-workspace-message.is-user').count(), 0);
      await page.locator('[data-make-view="code"]').click();
      assert.match(await page.locator('.make-workspace-output pre code').innerText(), /Updated Make source/);
      await page.locator('[data-make-close]').click(); await make.waitFor({ state: 'hidden' });
      await sourceName.dblclick(); await sourceRename.fill('frame-a'); await sourceRename.press('Enter'); await settle();
      checks.push('React Make retains its generated resource and draft after an unrelated frame rename, but replaces stale content after an actual source rename through native Layers commands');
      phase = 'React held reply and newer chat';
      await agents(); await page.locator('[data-agents-action="new-chat"]').click(); await draft.waitFor();
      await draft.fill('Same scope older request'); await draft.press('Enter');
      await page.locator('.agents-message.is-pending').waitFor();
      const olderThreadId = await page.evaluate(() => window.FigmigAgents.getSnapshot().activeThreadId);
      assert.ok(olderThreadId);
      await page.locator('[data-agents-action="new-chat"]').click();
      await draft.fill('Keep my newer draft');
      await page.evaluate(() => window.__editorAgentsFixture.replies.shift().resolve({ text: 'Older thread reply', mode: 'standard' }));
      await page.locator('.agents-message.is-pending').waitFor({ state: 'hidden' }); await settle();
      assert.equal(await draft.inputValue(), 'Keep my newer draft'); assert.equal(await focusIs(draft), true);
      assert.equal(await page.locator('.agents-error').count(), 0);
      const newer = await page.evaluate(() => window.FigmigAgents.getSnapshot());
      assert.equal(newer.activeThreadId, '');
      assert.equal(newer.threads.find(thread => thread.id === olderThreadId)?.messages.at(-1)?.text, 'Older thread reply');
      checks.push('React real New chat during a held fixture reply preserves the newer draft and focus while persisting the older reply only in its original same-scope thread');

      phase = 'React cancelled fixture dictation';
      await page.evaluate(() => {
        const fixture = window.__editorAgentsFixture;
        fixture.recognitions = [];
        // Session-scoped fake provider; no microphone is requested or opened.
        window.SpeechRecognition = class {
          start() { fixture.recognitions.push(this); }
          abort() { this.aborted = true; }
        };
      });
      await page.locator('[data-agents-action="dictate"]').click();
      await page.waitForFunction(() => window.__editorAgentsFixture.recognitions.length === 1);
      await page.evaluate(() => {
        const fixture = window.__editorAgentsFixture;
        fixture.queuedSpeechResult = fixture.recognitions[0].onresult;
      });
      await page.locator('[data-agents-action="new-chat"]').click(); await draft.fill('Keep this after cancelled speech');
      assert.equal(await page.evaluate(() => window.__editorAgentsFixture.recognitions[0].aborted), true);
      await page.evaluate(() => window.__editorAgentsFixture.queuedSpeechResult({ results: [[{ transcript: 'Retired speech must not replace draft' }]] }));
      await settle(); assert.equal(await draft.inputValue(), 'Keep this after cancelled speech');
      assert.equal(await focusIs(draft), true); assert.equal(await page.locator('.agents-error').count(), 0);
      await page.locator('[data-agents-action="dictate"]').click();
      await page.waitForFunction(() => window.__editorAgentsFixture.recognitions.length === 2);
      await page.evaluate(() => window.__editorAgentsFixture.recognitions[1].onresult({ results: [[{ transcript: 'Current fixture dictation' }]] }));
      await page.waitForFunction(() => document.querySelector('[data-agents-draft]')?.value === 'Current fixture dictation');
      checks.push('Fixture-only speech provider: real Dictate aborts on New chat, rejects an already queued late result without draft/error/focus damage, and accepts a fresh current result without live microphone access');

      phase = 'React held reply across page retirement';
      await draft.fill('Retire this page request'); await draft.press('Enter');
      await page.locator('.agents-message.is-pending').waitFor();
      const beforeRetirement = await page.evaluate(key => ({ calls: window.__editorAgentsFixture.calls.length,
        transcript: localStorage.getItem(key), threads: window.FigmigAgents.getSnapshot().threads }), chatKey);
      await file(); await page.locator('#page-tabs [data-page-id="agents-other-page"]').click(); await settle();
      assert.equal(await page.locator('#page-tabs [aria-current="page"]').getAttribute('data-page-id'), 'agents-other-page');
      assert.equal(await page.evaluate(() => window.__editorAgentsFixture.signals.at(-1)?.aborted), true);
      // Return to the identical page and selection before delivering the old
      // response. Native selection checks alone must not mask a lifetime bug.
      await page.locator('#page-tabs [data-page-id="page-1"]').click(); await settle();
      await page.locator('.layer-row[data-node-id="frame-a"] .layer-name').click(); await settle();
      await agents(); await page.locator('[data-agents-action="new-chat"]').click(); await draft.fill('New page draft stays');
      // The fake transport deliberately ignores AbortSignal and still delivers
      // a real native rename operation, so the adapter's lifetime guard is tested.
      await page.evaluate(() => window.__editorAgentsFixture.replies.shift().resolve({ text: 'Retired reply', mode: 'instant',
        actions: [{ type: 'rename_selection', targetId: 'frame-a', value: 'Must not apply' }] }));
      await settle();
      assert.equal(await draft.inputValue(), 'New page draft stays'); assert.equal(await focusIs(draft), true);
      assert.equal(await page.locator('.agents-error').count(), 0);
      const afterRetirement = await page.evaluate(key => ({ calls: window.__editorAgentsFixture.calls.length,
        transcript: localStorage.getItem(key), threads: window.FigmigAgents.getSnapshot().threads }), chatKey);
      assert.deepEqual(afterRetirement, beforeRetirement, 'Retired request cannot append, persist, or launch visual repair');
      await file(); await page.locator('#page-tabs [data-page-id="page-1"]').click(); await settle();
      assert.equal(await page.locator('.layer-row[data-node-id="frame-a"] .layer-name').innerText(), 'frame-a');
      checks.push('React actual page round-trip and restored selection abort a held fixture request; even an abort-ignoring accepted instant rename cannot mutate the source, append/persist a reply, start visual repair or steal the newer draft/focus');

      phase = 'React native instant action and visual repair';
      await page.locator('.layer-row[data-node-id="frame-a"] .layer-name').click();
      await agents(); await page.locator('[data-agents-action="new-chat"]').click();
      await modeMenu(); await page.locator('[data-agents-mode="instant"]').click();
      await draft.fill('Fixture instant rename with one visual repair'); await draft.press('Enter');
      await page.waitForFunction(() => window.__editorAgentsFixture.replies.length === 1);
      await page.evaluate(() => window.__editorAgentsFixture.replies.shift().resolve({ text: 'Initial design edit', mode: 'instant',
        actions: [{ type: 'rename_selection', targetId: 'frame-a', value: 'Initial agent rename' }] }));
      await page.waitForFunction(() => window.__editorAgentsFixture.replies.length === 1 && window.__editorAgentsFixture.calls.at(-1)?.phase === 'visual-review');
      await page.evaluate(() => window.__editorAgentsFixture.replies.shift().resolve({ text: 'Refine the fixture label', mode: 'instant', reviewStatus: 'repair',
        actions: [{ type: 'rename_selection', targetId: 'frame-a', value: 'Repaired agent name' }] }));
      await page.waitForFunction(() => window.__editorAgentsFixture.replies.length === 1 && window.__editorAgentsFixture.calls.at(-1)?.phase === 'visual-review');
      await page.evaluate(() => window.__editorAgentsFixture.replies.shift().resolve({ text: 'Fixture visual review complete', mode: 'instant', reviewStatus: 'pass', actions: [] }));
      await page.locator('.agents-message.is-pending').waitFor({ state: 'hidden' }); await settle();
      assert.match(await page.locator('.agents-message.is-agent .agents-message-bubble').last().innerText(), /passed after 1 automatic repair pass/);
      const pipelineCalls = await page.evaluate(() => window.__editorAgentsFixture.calls.slice(-3));
      assert.deepEqual(pipelineCalls.map(call => call.phase), ['', 'visual-review', 'visual-review']);
      await file();
      assert.equal(await sourceName.innerText(), 'Repaired agent name');
      const canvas = page.locator('.viewer-canvas-focus-target[role="application"]'); await canvas.focus();
      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z'); await settle();
      assert.equal(await sourceName.innerText(), 'frame-a', 'One Undo must retire both the initial edit and its automatic repair');
      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Shift+z' : 'Control+Shift+z'); await settle();
      assert.equal(await sourceName.innerText(), 'Repaired agent name');
      checks.push('Fixture-only instant pipeline executes real native rename, screenshot review and one repair, persists the reviewed reply, and restores the entire transaction through one Undo/Redo; no live agent quality claim');

      phase = 'React instant repair with interleaved user history';
      await agents(); await page.locator('[data-agents-action="new-chat"]').click();
      await draft.fill('Keep interleaved user history independent'); await draft.press('Enter');
      await page.waitForFunction(() => window.__editorAgentsFixture.replies.length === 1);
      await page.evaluate(() => window.__editorAgentsFixture.replies.shift().resolve({ text: 'Second initial edit', mode: 'instant',
        actions: [{ type: 'rename_selection', targetId: 'frame-a', value: 'Second agent edit' }] }));
      await page.waitForFunction(() => window.__editorAgentsFixture.replies.length === 1 && window.__editorAgentsFixture.calls.at(-1)?.phase === 'visual-review');
      await file(); await sourceName.dblclick(); await sourceRename.fill('User interleaved edit'); await sourceRename.press('Enter'); await settle();
      await agents();
      await page.evaluate(() => window.__editorAgentsFixture.replies.shift().resolve({ text: 'Separate subsequent repair', mode: 'instant', reviewStatus: 'repair',
        actions: [{ type: 'rename_selection', targetId: 'frame-a', value: 'Repair after user edit' }] }));
      await page.waitForFunction(() => window.__editorAgentsFixture.replies.length === 1 && window.__editorAgentsFixture.calls.at(-1)?.phase === 'visual-review');
      await page.evaluate(() => window.__editorAgentsFixture.replies.shift().resolve({ text: 'Fixture interleave review complete', mode: 'instant', reviewStatus: 'pass', actions: [] }));
      await page.locator('.agents-message.is-pending').waitFor({ state: 'hidden' }); await file(); await canvas.focus();
      assert.equal(await sourceName.innerText(), 'Repair after user edit');
      for (const name of ['User interleaved edit', 'Second agent edit', 'Repaired agent name']) {
        await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z'); await settle();
        assert.equal(await sourceName.innerText(), name, 'User history must stay independent from asynchronous repair');
      }
      for (const name of ['Second agent edit', 'User interleaved edit', 'Repair after user edit']) {
        await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Shift+z' : 'Control+Shift+z'); await settle();
        assert.equal(await sourceName.innerText(), name);
      }
      checks.push('An actual user Layers rename between held visual review and native repair stays independent: three Undo/Redo steps preserve initial agent edit, user edit and later repair in exact order');
    }
  } catch (error) {
    failure = error; console.error('Agents fixture phase:', phase);
    try { console.error('Agents failure focus:', await page.evaluate(() => document.activeElement?.outerHTML?.slice(0, 600) || 'none')); } catch { /* Keep the original failure. */ }
    try { await shot('agents-failure'); } catch { /* Keep the original failure. */ }
  } finally {
    try {
      await page.goto(manifestUrl);
      await page.evaluate(({ local, session }) => {
        localStorage.clear(); sessionStorage.clear();
        for (const [key, value] of local) localStorage.setItem(key, value);
        for (const [key, value] of session) sessionStorage.setItem(key, value);
      }, originalStorage);
      await page.goto(originalUrl); await settle();
    } catch (error) { failure ||= error; }
  }
  if (failure) throw failure;
  checks.push('Agents helper restores original URL and both storage areas after an inert same-origin handoff; fake service/clipboard providers remain limited to the fixture session');
}
