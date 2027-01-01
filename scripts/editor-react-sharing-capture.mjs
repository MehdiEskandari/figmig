import assert from 'node:assert/strict';
import { prototypePresentFrameHref } from '../apps/viewer_app/viewer-app/prototype-flow-preview.js';

export const SHARING_FIXTURE_NAME = 'Sharing migration fixture';
export const SHARING_FIXTURE_MARKER = 'editor-sharing-v1';
export const SHARING_FIXTURE_SESSION = 'figmig:editor-sharing-fixture:v1';
export const SHARING_FIXTURE_DOCUMENT = '00000000-0000-4000-8000-000000000e51';
export const SHARING_FIXTURE_WORKSPACE = '00000000-0000-4000-8000-000000000e52';

export function createSharingFixture() {
  const transform = (x, y) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y });
  const nodes = [['frame-a', 'page-1', 0, 0, '#526CA9'], ['frame-b', 'page-1', 500, 400, '#B86644'], ['sharing-other-frame', 'sharing-other-page', 0, 0, '#44785B']].map(([id, pageId, x, y, color]) => ({
    id, pageId, parentId: pageId, type: 'FRAME', kind: 'FRAME', name: id, x, y, width: 300, height: 200,
    localWidth: 300, localHeight: 200, localTransform: transform(x, y), absoluteTransform: transform(x, y),
    visible: true, opacity: 1, childCount: 0, fills: [{ type: 'SOLID', color, opacity: 1 }],
  }));
  return { schemaVersion: 1, sourceFile: SHARING_FIXTURE_NAME,
    meta: { file_name: SHARING_FIXTURE_NAME, migration_fixture: SHARING_FIXTURE_MARKER },
    pages: [['page-1', 'Canvas'], ['sharing-other-page', 'Other page']].map(([id, name], sort_index) => ({ id, name, sort_index,
      topLevelIds: nodes.filter(node => node.pageId === id).map(node => node.id), nodeCount: nodes.filter(node => node.pageId === id).length,
      bounds: { x: 0, y: 0, w: 850, h: 650 } })), nodes, tree: null, imageMap: {}, fontFaceCss: '',
    installedFontFamilies: ['Arial'], embeddedFontFamilies: [] };
}

export function sharingFixturePresentHref(href, fixture) {
  // This is the same URL builder used by the real Present action. Merely
  // opening /proto/ with node-id creates the player shell without playback.
  const target = fixture.nodes.find(node => node.id === 'frame-a');
  const presentHref = prototypePresentFrameHref(href, target);
  assert.ok(presentHref, 'Sharing fixture needs a real presentable frame');
  return presentHref;
}

export async function assertSharingFixture(page) {
  assert.ok(process.env.FIGMIG_EDITOR_SHARING_CAPTURE === '1' || process.env.FIGMIG_EDITOR_FOCUS_CHECK === 'sharing',
    'Set FIGMIG_EDITOR_SHARING_CAPTURE=1 or FIGMIG_EDITOR_FOCUS_CHECK=sharing explicitly');
  const url = new URL(page.url());
  assert.equal(url.protocol, 'http:'); assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname));
  assert.equal(url.pathname, '/design/'); assert.equal(url.searchParams.get('audit'), '1');
  assert.ok(['/fixture.json', '/sharing-fixture.json'].includes(url.searchParams.get('manifest')));
  for (const key of ['doc', 'branch-id', 'version-id', 'share']) assert.equal(url.searchParams.has(key), false, `Unexpected ${key} context`);
  const response = await page.request.get(new URL(url.searchParams.get('manifest'), url).href); assert.ok(response.ok());
  const fixture = await response.json(); assert.equal(fixture.sourceFile, SHARING_FIXTURE_NAME); assert.equal(fixture.meta?.migration_fixture, SHARING_FIXTURE_MARKER);
  return { url, fixture };
}

export async function waitForSharingEditorReady(page) {
  await page.waitForFunction(() => {
    const skeleton = document.getElementById('viewer-loading-skeleton');
    return document.body.classList.contains('viewer-loading-error') || !!skeleton?.hidden;
  }, null, { timeout: 45000 });
  const error = await page.evaluate(() => document.body.classList.contains('viewer-loading-error')
    ? document.getElementById('viewer-loading-error')?.textContent?.trim() || 'Unknown viewer bootstrap error' : '');
  assert.equal(error, '', `Sharing fixture bootstrap failed: ${error}`);
}

// Fake transport only. No editor state, native command or DOM owner is replaced.
// The standard document loader consumes this document/session/API boundary.
// Unknown API calls fail closed; no fixture fetch can reach a live service.
export function installSharingFixtureServices({ marker, sessionKey, documentId, workspaceId, manifestPath, fixtureName }) {
  const url = new URL(location.href);
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    || !['/design/', '/proto/'].includes(url.pathname) || url.searchParams.get('audit') !== '1'
    || !['/fixture.json', '/sharing-fixture.json'].includes(manifestPath)
    || url.searchParams.get('manifest') !== manifestPath || url.searchParams.get('doc') !== documentId
    || !/^00000000-0000-4000-8000-000000000e51$/.test(documentId)
    || workspaceId !== '00000000-0000-4000-8000-000000000e52'
    || ['branch-id', 'version-id', 'share'].some(key => url.searchParams.has(key))
    || sessionStorage.getItem(sessionKey) !== marker) return;
  window.FIGMA_API_BASE = url.origin;
  const role = sessionStorage.getItem(`${sessionKey}:role`) || 'owner';
  const fixture = window.__editorSharingFixture = {
    calls: [], unexpected: [], clipboard: [], held: [], holds: [], failures: {},
    role, workspaceRole: 'owner', publicEnabled: true, projectId: null,
    members: [
      { principal_id: 'fixture-owner', display_name: 'Fixture Owner', email: 'owner@example.test', role: 'owner' },
      { principal_id: 'fixture-member', display_name: 'Member <safe> & فارسی', email: 'member@example.test', role: 'viewer' },
    ],
    requests: [
      { id: 'fixture-request-a', requester_display_name: 'Ada <safe>', requester_email: 'ada@example.test', status: 'pending' },
      { id: 'fixture-request-b', requester_display_name: 'Bea', requester_email: 'bea@example.test', status: 'pending' },
    ], tokens: [],
    projects: [
      { id: 'fixture-project-a', name: 'Design <safe> & فارسی', parent_name: 'Private fixture', starred: true },
      { id: 'fixture-project-b', name: 'Research', parent_name: 'Private fixture' },
      { id: 'fixture-project-archived', name: 'Archived', archived: true },
    ],
    comments: [{ id: 'fixture-comment', document_id: documentId, author_user_id: 'fixture-owner', author_display_name: 'Fixture Owner',
      body: 'Fixture comment with reply', page_id: 'page-1', node_id: 'frame-a', anchor_offset_x: 100, anchor_offset_y: 80,
      position_x: 100, position_y: 80, created_at: '2026-01-01T12:00:00Z', updated_at: '2026-01-01T12:00:00Z', resolved_at: null, reactions: {} },
    { id: 'fixture-comment-reply', parent_id: 'fixture-comment', document_id: documentId, author_user_id: 'fixture-owner',
      author_display_name: 'Fixture Owner', body: 'Fixture reply', page_id: 'page-1', position_x: 100, position_y: 80,
      created_at: '2026-01-01T12:01:00Z', updated_at: '2026-01-01T12:01:00Z', resolved_at: null, reactions: {} }],
    release(key, status) { const entries = fixture.held.filter(item => item.key === key); fixture.held = fixture.held.filter(item => item.key !== key);
      fixture.holds = fixture.holds.filter(item => item !== key); for (const entry of entries) entry.resolve(status ? response(status, {}) : entry.finish()); },
  };
  const response = (status, body) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const base = `/v1/documents/${documentId}`, workspace = `/v1/workspaces/${workspaceId}`;
  const actor = role === 'owner' ? 'fixture-owner' : 'fixture-editor';
  const documentRecord = () => ({ id: documentId, workspace_id: workspaceId, project_id: fixture.projectId,
    owner_user_id: 'fixture-owner', name: fixtureName, your_role: fixture.role, schema_version: 1,
    manifest_url: new URL(manifestPath, url).href, kind: 'design', document_revision: 1 });
  function dispatch(path, method, body) {
    if (path === base && method === 'GET') return response(200, documentRecord());
    if (path === base && method === 'PATCH') { fixture.projectId = body.project_id ?? null; return response(200, documentRecord()); }
    if (path === '/v1/me') return response(200, { id: actor, display_name: role === 'owner' ? 'Fixture Owner' : 'Fixture Editor', email: `${role}@example.test` });
    if (path === '/v1/me/feature-flags') return response(200, { flags: { public_share: fixture.publicEnabled } });
    if (path === '/v1/me/notification-prefs') return response(200, { prefs: {} });
    // The production loader requires this successful POST before reading even
    // a private local manifest. It only checks response.ok; no real job cookie
    // or asset authorization is minted by the fixture response.
    if (path === '/v1/auth/job-assets/session' && method === 'POST') return response(204);
    if (path === `${base}/viewed` && method === 'POST') return response(204);
    if (path === '/v1/comments/fixture-comment/read' && method === 'POST') {
      fixture.comments = fixture.comments.map(comment => ({ ...comment, read_at: '2026-01-01T12:02:00Z' }));
      return response(204);
    }
    // Realtime is deliberately unavailable. Metadata roles remain authoritative;
    // there is no fake successful collaborative session or external socket.
    if (path === `${base}/session`) return response(503, { message: 'Private fixture has no realtime provider.' });
    if (path === `${base}/viewers`) return response(200, { viewers: [] });
    if (path === `${base}/versions`) return response(200, { versions: [] });
    if (path === `${base}/branches`) return response(200, { branches: [] });
    if (path === `${workspace}/members`) return response(200, { members: [] });
    if (path === workspace) return response(200, { id: workspaceId, name: 'Private fixture', your_role: fixture.workspaceRole });
    if (path === `${workspace}/projects`) return response(200, { projects: fixture.projects });
    if (path === `${base}/comments`) return response(200, { comments: fixture.comments });
    if (path === '/v1/comments/fixture-comment' && method === 'DELETE') { fixture.comments = []; return response(204); }
    if (path === '/v1/users/resolve' && method === 'POST') return body.email === 'missing@example.test' ? response(404, {})
      : response(200, { id: 'fixture-invited', display_name: 'Invited <safe>', email: body.email });
    if (path === `${base}/share`) {
      if (method === 'GET') return response(200, { shares: fixture.members });
      if (method === 'POST') { if (fixture.role !== 'owner') return response(403, {});
        const member = fixture.members.find(row => row.principal_id === body.principal_id);
        if (member) member.role = body.role; else fixture.members.push({ principal_id: body.principal_id, display_name: 'Invited <safe>', email: 'invited@example.test', role: body.role });
        return response(200, {}); }
    }
    if (path.startsWith(`${base}/share/`) && method === 'DELETE') { if (fixture.role !== 'owner') return response(403, {});
      fixture.members = fixture.members.filter(row => row.principal_id !== path.split('/').at(-1)); return response(204); }
    if (path === `${base}/edit-requests`) return response(200, { requests: fixture.requests });
    if (path === `${base}/edit-requests/mine`) return response(200, { request: null });
    if (path.startsWith(`${base}/edit-requests/`) && method === 'PATCH') {
      fixture.requests = fixture.requests.filter(row => row.id !== path.split('/').at(-1)); return response(200, {}); }
    if (path === `${base}/share-tokens`) {
      if (method === 'GET') return response(200, { tokens: fixture.tokens });
      if (method === 'POST') { const entry = { id: `fixture-token-${fixture.tokens.length + 1}`, role: body.role, revoked: false };
        fixture.tokens.push(entry); return response(200, { ...entry, token: 'private-fixture-token-never-live' }); }
    }
    if (path.startsWith(`${base}/share-tokens/`) && method === 'DELETE') {
      const entry = fixture.tokens.find(row => row.id === path.split('/').at(-1)); if (entry) entry.revoked = true; return response(204); }
    fixture.unexpected.push({ path, method }); return response(501, { message: 'Unexpected private Sharing fixture API.' });
  }
  const nativeFetch = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const target = new URL(typeof input === 'string' || input instanceof URL ? input : input.url, location.href);
    if (!target.pathname.startsWith('/v1/')) return nativeFetch(input, init);
    const method = String(init.method || input?.method || 'GET').toUpperCase();
    if (target.origin !== url.origin) { fixture.unexpected.push({ path: target.href, method }); return response(501, {}); }
    const key = `${method} ${target.pathname}`; const body = init.body ? JSON.parse(init.body) : {};
    fixture.calls.push({ path: target.pathname, method, body });
    const finish = () => fixture.failures[key] ? response(fixture.failures[key], {}) : dispatch(target.pathname, method, body);
    // Holding the transport intentionally ignores AbortSignal: a response that
    // was already accepted must still be harmless when its UI scope retires.
    if (fixture.holds.includes(key)) return new Promise(resolve => fixture.held.push({ key, resolve, finish }));
    return finish();
  };
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async value => { fixture.clipboard.push(String(value)); }, readText: async () => fixture.clipboard.at(-1) || '' } });
}

export async function captureSharing({ page, checks, shot, expectReact = false }) {
  const { url, fixture } = await assertSharingFixture(page), originalUrl = url.href;
  const originalStorage = await page.evaluate(() => ({ local: Object.entries(localStorage), session: Object.entries(sessionStorage) }));
  const manifestPath = url.searchParams.get('manifest'), manifestUrl = new URL(manifestPath, url).href;
  const settings = { marker: SHARING_FIXTURE_MARKER, sessionKey: SHARING_FIXTURE_SESSION, documentId: SHARING_FIXTURE_DOCUMENT,
    workspaceId: SHARING_FIXTURE_WORKSPACE, manifestPath, fixtureName: SHARING_FIXTURE_NAME };
  const base = `/v1/documents/${SHARING_FIXTURE_DOCUMENT}`, root = page.locator('#share-modal-root');
  const action = name => root.locator(`[data-share-modal-action="${name}"]`);
  const settle = async () => {
    await waitForSharingEditorReady(page);
    await page.waitForFunction(() => { const viewport = document.getElementById('viewport'); return viewport && viewport.getAttribute('aria-busy') !== 'true' && !viewport.classList.contains('is-page-switch-settling'); }, null, { timeout: 45000 });
    await page.evaluate(async () => { await document.fonts.ready; await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
  };
  const capture = async name => { await settle(); await shot(name); };
  const revealPrototypeChrome = async () => {
    // Present starts with hidden chrome. Its native viewport pointermove
    // handler reveals controls only at the top/bottom 56px edge, so move an
    // actual pointer through the viewport before clicking the header control.
    const bounds = await page.locator('#viewport').boundingBox();
    assert.ok(bounds, 'Prototype viewport must have visible geometry');
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + 24);
    await page.waitForFunction(() => {
      const chrome = document.getElementById('prototype-playback-chrome');
      const header = chrome?.querySelector('.prototype-playback-header');
      return chrome?.classList.contains('is-visible') && header
        && getComputedStyle(header).pointerEvents === 'auto' && Number(getComputedStyle(header).opacity) >= 0.99;
    }, null, { timeout: 5000 });
  };
  const open = async () => { await page.locator('#inspector-share-trigger').click(); await root.waitFor(); await settle();
    if (expectReact) assert.equal(await root.locator('[data-editor-sharing="react"]').count(), 1); };
  const close = async () => { await page.keyboard.press('Escape'); await root.waitFor({ state: 'hidden' }); await settle(); };
  const auditService = async () => {
    const unexpected = await page.evaluate(() => window.__editorSharingFixture?.unexpected || []);
    assert.deepEqual(unexpected, [], 'Every visited fixture scope must have only audited API calls');
  };
  const visit = async (role = 'owner', prototype = false) => {
    // An inert response flushes the preceding editor's pagehide persistence
    // before the fixture session and owner are changed.
    await auditService(); await page.goto(manifestUrl);
    await page.evaluate(({ sessionKey, marker, role }) => {
      localStorage.clear(); sessionStorage.clear(); sessionStorage.setItem(sessionKey, marker); sessionStorage.setItem(`${sessionKey}:role`, role);
      sessionStorage.setItem('figma.viewer.auth', JSON.stringify({ access_token: `private-sharing-${role}`, expires_at: Date.now() + 3600000 }));
    }, { ...settings, role });
    const next = new URL(url); next.pathname = '/design/'; next.searchParams.set('doc', SHARING_FIXTURE_DOCUMENT);
    next.searchParams.set('restore-local-scene', '0'); next.hash = 'page=page-1';
    await page.goto(prototype ? sharingFixturePresentHref(next.href, fixture) : next.href); await settle();
    if (prototype) await page.waitForFunction(() => {
      const app = document.querySelector('.app');
      return app?.classList.contains('prototype-player-surface') && app.classList.contains('prototype-playback-active');
    }, null, { timeout: 45000 });
    assert.equal(await page.evaluate(() => !!window.__editorSharingFixture), true, 'Private service installation must precede the actual document loader');
  };
  let failure, phase = 'fixture preparation';
  try {
    await page.addInitScript(installSharingFixtureServices, settings); await visit();
    phase = 'owner loading';
    await page.evaluate(base => window.__editorSharingFixture.holds.push(`GET ${base}/share`), base);
    await open(); await root.getByText('Loading shared access…').waitFor(); await capture('sharing-owner-loading');
    await page.evaluate(base => window.__editorSharingFixture.release(`GET ${base}/share`), base);
    await root.locator('[data-share-row][data-principal-id="fixture-member"]').waitFor();
    await action('audience-settings').waitFor(); await capture('sharing-owner-main');
    assert.equal(await root.locator('[data-share-public-action]').count(), 0, 'Orphan native public-token section has no reachable controls');
    assert.equal(await root.locator('[data-share-invite-input]').count(), 1);
    assert.equal(await root.locator('[data-edit-request-row]').count(), 2);
    assert.match(await root.locator('[data-principal-id="fixture-member"]').innerText(), /Member <safe> & فارسی/);
    checks.push('Fixture owner boot uses real document loader, Share trigger, held ACL loading, escaped members, reviewer requests and reachable audience controls; no external API/realtime provider');

    phase = 'owner invitation and ACL';
    const invite = root.locator('[data-share-invite-input]');
    await invite.fill('missing@example.test'); await invite.press('Enter'); await root.getByText('No Figmig account with that email').waitFor(); await capture('sharing-invite-unknown');
    await invite.fill('invited@example.test'); await invite.press('Enter'); await root.locator('[data-principal-id="fixture-invited"]').waitFor(); await capture('sharing-invite-complete');
    await root.locator('[data-share-role-select="fixture-member"]').selectOption('editor');
    await page.waitForFunction(() => window.__editorSharingFixture.members.find(row => row.principal_id === 'fixture-member').role === 'editor');
    await root.locator('[data-share-remove="fixture-invited"]').click(); await root.locator('[data-principal-id="fixture-invited"]').waitFor({ state: 'hidden' });
    await root.locator('[data-edit-request-id="fixture-request-a"][data-edit-request-action="approve"]').click();
    await root.locator('[data-edit-request-row="fixture-request-a"]').waitFor({ state: 'hidden' });
    await root.locator('[data-edit-request-id="fixture-request-b"][data-edit-request-action="deny"]').click();
    await root.locator('[data-edit-request-row="fixture-request-b"]').waitFor({ state: 'hidden' }); await capture('sharing-requests-complete');
    checks.push('Actual owner controls resolve/invite, change a member role, remove access, approve and deny through fixture-only captured endpoint payloads');

    phase = 'audience settings';
    await action('audience-settings').click(); await root.locator('#share-settings-title').waitFor(); await capture('sharing-settings-invited');
    assert.equal(await root.locator('[data-share-settings-role][value="editor"]').isDisabled(), true);
    assert.equal(await root.locator('[data-share-settings-password]').isDisabled(), true);
    await root.locator('[data-share-settings-audience]').selectOption('anyone'); await capture('sharing-settings-anyone');
    await action('settings-save').click(); await root.locator('#share-modal-title').waitFor();
    assert.equal(await page.evaluate(() => window.__editorSharingFixture.tokens.filter(token => !token.revoked).length), 1);
    await action('audience-settings').click(); await root.locator('[data-share-settings-audience]').selectOption('invited');
    await action('settings-save').click(); await root.locator('#share-modal-title').waitFor();
    assert.equal(await page.evaluate(() => window.__editorSharingFixture.tokens.filter(token => !token.revoked).length), 0);
    checks.push('Reachable audience settings create/revoke only fixture viewer tokens; public Edit and password remain disabled');

    phase = 'copy and non-modal embed';
    await action('copy-link').click(); await capture('sharing-link-copied');
    await action('copy-dev-link').click(); await action('copy-prototype-link').click();
    const links = await page.evaluate(() => window.__editorSharingFixture.clipboard.slice(-3));
    assert.equal(links.length, 3); assert.ok(links.every(link => link.includes(SHARING_FIXTURE_DOCUMENT)));
    await action('embed-code').click(); const textarea = root.locator('[data-share-embed-textarea]'); await textarea.waitFor(); await settle();
    assert.equal(await root.locator('[data-share-modal-shell]').getAttribute('aria-modal'), 'false');
    assert.equal(await textarea.evaluate(element => element === document.activeElement && element.selectionStart === 0 && element.selectionEnd === element.value.length), true);
    await capture('sharing-editor-embed'); await action('embed-copy').click();
    assert.match(await page.evaluate(() => window.__editorSharingFixture.clipboard.at(-1)), /^<iframe[^>]+https:\/\/embed\.figma\.com\//);
    await action('embed-back').click(); await close();
    if (expectReact) assert.equal(await page.locator('#inspector-share-trigger').evaluate(element => element === document.activeElement), true);
    checks.push('Main/Dev/prototype link text and selected embed textarea use the fake clipboard; copied Figma embed text is not proof of hosted embed functionality; Escape returns editor Share focus');

    phase = 'move file';
    await open(); await action('move-file').click(); await root.locator('[data-share-move-project="fixture-project-a"]').waitFor();
    assert.equal(await root.locator('[data-share-modal-shell]').getAttribute('aria-modal'), 'false'); await capture('sharing-move-projects');
    const search = root.locator('[data-share-move-search]'); await search.fill('no match'); await root.getByText('No matching projects.').waitFor(); await capture('sharing-move-empty');
    await search.fill('Research'); await root.locator('[data-share-move-project="fixture-project-b"]').click(); await capture('sharing-move-selected');
    await root.locator('[data-share-move-form] button[type="submit"]').click(); await root.locator('#share-modal-title').waitFor();
    assert.equal(await page.evaluate(() => window.__editorSharingFixture.projectId), 'fixture-project-b'); await close();
    await page.locator('#sidebar-title-menu-trigger').click(); await page.locator('[data-sidebar-project-menu-action="move-file"]').click();
    await root.locator('[data-share-move-project="__drafts__"]').waitFor();
    assert.equal(await root.locator('[data-share-move-project="fixture-project-b"]').count(), 0);
    assert.equal(await root.locator('[data-share-move-project="fixture-project-archived"]').count(), 0); await capture('sharing-move-drafts');
    await root.locator('[data-share-move-project="__drafts__"]').click(); await root.locator('[data-share-move-form] button[type="submit"]').click();
    await root.locator('#share-modal-title').waitFor(); assert.equal(await page.evaluate(() => window.__editorSharingFixture.projectId), null); await close();
    checks.push('Share and Project menu Move launchers use real search/selection; archived/current projects are excluded, destination PATCH and synthetic Drafts null are fixture-owned');

    phase = 'editor role';
    await visit('editor'); await open(); await root.locator('[data-principal-id="fixture-member"]').waitFor(); await action('audience-settings').waitFor();
    assert.equal(await root.locator('[data-share-invite-input],[data-share-role-select],[data-share-remove]').count(), 0);
    assert.equal(await root.locator('[data-edit-request-row]').count(), 2); await capture('sharing-editor-role'); await close();
    checks.push('Actual document metadata editor role permits request review/public settings but hides owner invite/member mutation controls');

    phase = 'prototype sharing';
    await visit('owner', true); await revealPrototypeChrome(); await page.locator('#prototype-playback-share').click(); await root.waitFor(); await settle();
    assert.equal(await root.locator('#share-modal-title').innerText(), 'Share this prototype');
    assert.equal(await root.locator('[data-share-invite-input],[data-edit-request-row]').count(), 0); await capture('sharing-prototype-main');
    await action('copy-link').click(); await root.getByText('Link copied!').waitFor(); await capture('sharing-prototype-copied');
    const checkSharingPlayerKeys = async target => {
      await target.click(); await settle();
      assert.equal(await target.evaluate(element => element === document.activeElement), true, 'Real Share interaction must retain focus in its control');
      const read = () => page.evaluate(() => {
        const chrome = document.getElementById('prototype-playback-chrome'), app = document.querySelector('.app');
        return { frame: chrome?.dataset.prototypePlaybackFrameId || '', frameCount: Number(chrome?.dataset.prototypePlaybackFrameCount || 0),
          active: app?.classList.contains('prototype-playback-active'), comments: app?.classList.contains('prototype-playback-comments-open'),
          hiddenUi: chrome?.classList.contains('is-ui-hidden'),
          scaleModes: [...document.querySelectorAll('[data-prototype-playback-scale-mode]')].map(element => [element.getAttribute('data-prototype-playback-scale-mode'), element.getAttribute('aria-checked')]),
          stageTransform: getComputedStyle(document.getElementById('scene-stage')).transform };
      });
      const before = await read(); assert.equal(before.frame, 'frame-a'); assert.ok(before.frameCount > 1, 'Arrow navigation requires multiple real fixture frames');
      for (const key of ['ArrowLeft', 'ArrowRight', 'r', 'z', 'c']) {
        await page.keyboard.press(key); await settle();
        assert.deepEqual(await read(), before, `${key} in Sharing must not reach the native player capture shortcuts`);
        assert.equal(await root.isVisible(), true);
      }
    };
    if (expectReact) await checkSharingPlayerKeys(action('copy-link'));
    await action('embed-code').click(); await root.locator('[data-share-embed-textarea]').waitFor(); await settle();
    assert.equal(await root.locator('[data-share-modal-shell]').getAttribute('aria-modal'), 'true'); await capture('sharing-prototype-embed');
    if (expectReact) {
      await checkSharingPlayerKeys(root.locator('[data-share-embed-textarea]'));
      await page.keyboard.press('Escape'); await root.waitFor({ state: 'hidden' }); await settle();
      assert.equal(await page.locator('.app').evaluate(element => element.classList.contains('prototype-playback-active')), true, 'Escape closes Sharing while playback remains active');
      await revealPrototypeChrome(); await page.locator('#prototype-playback-share').click(); await root.waitFor(); await settle();
      checks.push('React Sharing button and embed textarea isolate Left/Right/R/Z/C from native player capture; frame, scale, comments and player persist, while Escape dismisses only Sharing');
    } else await action('embed-back').click();
    await action('move-file').click(); await root.waitFor({ state: 'hidden' });
    await revealPrototypeChrome(); await page.locator('#prototype-playback-comment').click(); await settle();
    assert.equal(await root.locator('.prototype-comment-prompt').count(), 0);
    checks.push('Prototype real Share/copy/embed retain their variants; NATIVE-UNAVAILABLE: ordinary Move closes, Comment opens comments, and the unused comment-prompt/Move-tabs branch has no launcher (no hidden state injected)');

    phase = 'canvas comment confirmation';
    // Comments has no normal inspector tab. The actual quick-tool calls
    // openCommentsInspectorPanel; the server row then selects its canvas thread.
    await visit(); await page.locator('[data-quick-tool="comment"]').click();
    const commentsPanel = page.locator('#viewer-comments-shell'); await commentsPanel.waitFor();
    await commentsPanel.locator('[data-vc-select-thread="fixture-comment"]').click(); await settle();
    const thread = page.locator('[data-comment-thread-dialog="fixture-comment"]'); await thread.waitFor();
    assert.equal(await thread.locator('[data-comment-thread-entry]').count(), 2, 'Native thread owns the root and fixture reply');
    await thread.locator('[data-comment-thread-menu-toggle="thread:fixture-comment"]').click();
    await thread.locator('[data-comment-thread-delete-entry="fixture-comment"]').click(); await root.locator('#comment-delete-title').waitFor();
    await capture('sharing-comment-delete'); await action('comment-delete-cancel').click(); await root.waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => window.__editorSharingFixture.comments.length), 2);
    await thread.waitFor();
    await thread.locator('[data-comment-thread-menu-toggle="thread:fixture-comment"]').click();
    await thread.locator('[data-comment-thread-delete-entry="fixture-comment"]').click(); await action('comment-delete-confirm').click();
    await root.waitFor({ state: 'hidden' }); await page.waitForFunction(() => window.__editorSharingFixture.comments.length === 0);
    await thread.waitFor({ state: 'hidden' });
    await commentsPanel.locator('[data-vc-select-thread="fixture-comment"]').waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => window.__editorSharingFixture.calls.filter(call => call.path === '/v1/comments/fixture-comment' && call.method === 'DELETE').length), 1);
    checks.push('Real server-comment row selects its canvas thread; thread Delete opens the shared confirmation, Cancel retains both records and Confirm deletes through the fixture service');

    await auditService();
    if (expectReact) await checkSharingRetirement({ page, root, action, base, open, close, settle, capture, visit, checks });
    await auditService();
  } catch (error) {
    failure = error; console.error('Sharing fixture phase:', phase);
    try { console.error('Sharing fixture diagnostics:', await page.evaluate(() => {
      const appearance = selector => {
        const element = document.querySelector(selector); if (!element) return null;
        const style = getComputedStyle(element), rect = element.getBoundingClientRect();
        return { className: element.className, hidden: element.hidden, opacity: style.opacity,
          pointerEvents: style.pointerEvents, display: style.display, visibility: style.visibility, zIndex: style.zIndex,
          rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
          hit: document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)?.outerHTML?.slice(0, 300) || '' };
      };
      return {
      url: location.href,
      bodyClass: document.body.className, appClass: document.querySelector('.app')?.className || '',
      prototypeChrome: appearance('#prototype-playback-chrome'),
      prototypeHeader: appearance('.prototype-playback-header'), prototypeShare: appearance('#prototype-playback-share'),
      bootstrapError: document.getElementById('viewer-loading-error')?.textContent?.trim() || '',
      loading: document.getElementById('viewer-loading-skeleton')?.getAttribute('aria-label') || '',
      unexpected: window.__editorSharingFixture?.unexpected || [],
      apiCalls: window.__editorSharingFixture?.calls?.slice(-30) || [],
      held: window.__editorSharingFixture?.held?.map(item => item.key) || [],
      focus: document.activeElement?.outerHTML?.slice(0, 500) || '',
    }; })); } catch { /* Navigation may have failed before a document was created. */ }
    try { await shot('sharing-failure'); } catch { /* Preserve primary failure. */ }
  } finally {
    try { await page.goto(manifestUrl); await page.evaluate(({ local, session }) => {
      localStorage.clear(); sessionStorage.clear(); for (const [key, value] of local) localStorage.setItem(key, value);
      for (const [key, value] of session) sessionStorage.setItem(key, value);
    }, originalStorage); await page.goto(originalUrl); await settle(); } catch (error) { failure ||= error; }
  }
  if (failure) throw failure;
  checks.push('Sharing fixture restores URL and both storage areas through an inert handoff; service/session overrides are disabled outside the opted-in fixture document');
}

async function checkSharingRetirement({ page, root, action, base, open, close, settle, capture, visit, checks }) {
  await visit(); await open(); await root.locator('[data-principal-id="fixture-member"]').waitFor();
  await page.evaluate(() => window.__editorSharingFixture.holds.push('POST /v1/users/resolve'));
  await root.locator('[data-share-invite-input]').fill('held@example.test'); await root.locator('[data-share-invite-input]').press('Enter');
  await page.waitForFunction(() => window.__editorSharingFixture.held.some(item => item.key === 'POST /v1/users/resolve'));
  await close(); await open(); await root.locator('[data-share-invite-input]').fill('New session draft');
  const before = await page.evaluate(base => window.__editorSharingFixture.calls.filter(call => call.path === `${base}/share` && call.method === 'POST').length, base);
  await page.evaluate(() => window.__editorSharingFixture.release('POST /v1/users/resolve')); await settle();
  assert.equal(await root.locator('[data-share-invite-input]').inputValue(), 'New session draft');
  assert.equal(await page.evaluate(base => window.__editorSharingFixture.calls.filter(call => call.path === `${base}/share` && call.method === 'POST').length, base), before);
  await capture('sharing-retired-invite'); await close();
  checks.push('React held resolve-user response after real close/reopen cannot issue a grant or erase the new draft; transport deliberately ignores AbortSignal');
  await open(); await action('audience-settings').click(); await root.locator('[data-share-settings-audience]').selectOption('anyone');
  await page.evaluate(base => window.__editorSharingFixture.holds.push(`GET ${base}/share-tokens`), base);
  await action('settings-save').click(); await page.waitForFunction(() => window.__editorSharingFixture.held.length > 0);
  await close(); await page.locator('[data-page-id="sharing-other-page"]').click(); await settle();
  await page.evaluate(base => window.__editorSharingFixture.release(`GET ${base}/share-tokens`), base); await settle();
  assert.equal(await root.isHidden(), true);
  assert.equal(await page.evaluate(() => window.__editorSharingFixture.tokens.filter(token => !token.revoked).length), 0);
  checks.push('React audience save held before canonical-token response is retired by close/page change before any token creation');
}
