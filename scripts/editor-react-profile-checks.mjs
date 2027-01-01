import assert from 'node:assert/strict';

// The real editor and React roots stay mounted. Only the presence transport is
// a local deterministic fixture; no account, backend, or collaborative file is
// changed by these checks.
export async function checkProfileShell({ page, checks, shot }) {
  const trigger = page.locator('#inspector-profile-trigger'), menu = page.locator('#inspector-profile-menu');
  const nested = page.locator('#inspector-profile-peer-menu');
  const open = async () => { if (await menu.isHidden()) await trigger.click(); };
  assert.equal(await page.locator('[data-editor-profile-menu="react"]').count(), 1);
  await page.evaluate(() => {
    const previous = window.FigmaViewerRealtime;
    const calls = [];
    const row = (user_id, display_name, session_id, extra = {}) => ({ user_id, display_name, session_id, active: true, role: 'editor', ...extra });
    const realtime = {
      viewers: [
        row('peer-a', 'Alpha Peer', 'alpha:old', { active: false, last_active: 1 }),
        row('peer-a', 'Alpha Peer', 'alpha:new', { last_active: 2 }),
        row('peer-b', '<img src=x onerror=alert(1)> & Peer', 'beta:first'),
        row('peer-c', 'Charlie Peer', 'charlie:first'), row('peer-d', 'Delta Peer', 'delta:first'),
      ],
      observedUserId: '', spotlight: false, spotlightFollowers: [],
      colorForUserId: () => '#9747ff',
      getObservedUser() { return this.viewers.find(peer => peer.user_id === this.observedUserId) || null; },
      isSpotlightActive() { return this.spotlight; },
      getSpotlightInvite: () => null, getSpotlightRequest: () => null,
      toggleObservedUser(id) {
        calls.push(['follow', id]); this.observedUserId = this.observedUserId === id ? '' : id;
        window.dispatchEvent(new CustomEvent('figma:observed-user-changed'));
      },
      toggleSpotlight() {
        calls.push(['spotlight']); this.spotlight = !this.spotlight;
        window.dispatchEvent(new CustomEvent('figma:spotlight-state-changed'));
      },
      requestSpotlight(id) { calls.push(['ask', id]); },
    };
    const leakedKeyboardKeys = [];
    const trackKeyboard = event => {
      if (event.target.closest?.('[data-editor-profile-menu]')) leakedKeyboardKeys.push(event.key);
    };
    document.addEventListener('keydown', trackKeyboard);
    window.__profileReactFixture = { previous, calls, realtime, leakedKeyboardKeys, trackKeyboard };
    window.FigmaViewerRealtime = realtime;
    window.dispatchEvent(new CustomEvent('figma:realtime-ready'));
    window.dispatchEvent(new CustomEvent('figma:viewers-changed'));
  });
  try {
    await open();
    await page.waitForFunction(() => document.querySelector('[data-profile-participant-status]')?.textContent === '4 users found');
    assert.equal(await page.locator('[data-profile-participant-row][data-user-id="peer-a"]').count(), 1);
    assert.equal(await page.locator('[data-profile-participant-row][data-user-id="peer-a"]').getAttribute('data-session-id'), 'alpha:new');
    assert.equal(await page.locator('.inspector-profile-user-count').innerText(), '1');
    assert.equal(await page.locator('[data-profile-peer-stack] .inspector-profile-peer-follow-target').count(), 3);
    assert.equal(await page.locator('[data-profile-participant-row][data-user-id="peer-b"] .inspector-profile-participant-name').innerText(), '<img src=x onerror=alert(1)> & Peer (editor)');
    assert.equal(await page.locator('[data-editor-profile-menu] img').count(), 0);
    await shot('shell-profile-roster');
    checks.push('multiplayer React roster deduplicates live transport sessions, limits toolbar avatars and renders external identity text safely');

    assert.equal(await page.locator('#inspector-profile-spotlight').evaluate(el => document.activeElement === el), true);
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.locator('[data-profile-participant-follow][data-user-id="peer-a"]').evaluate(el => document.activeElement === el), true);
    await page.keyboard.press('End');
    assert.equal(await page.locator('[data-profile-peer-more][data-user-id="peer-d"]').evaluate(el => document.activeElement === el), true);
    await page.keyboard.press('Home');
    assert.equal(await page.locator('#inspector-profile-spotlight').evaluate(el => document.activeElement === el), true);
    await trigger.focus(); await page.keyboard.press('Escape');
    assert.equal(await menu.isHidden(), true); assert.equal(await trigger.evaluate(el => document.activeElement === el), true);
    await page.keyboard.press('ArrowDown'); await menu.waitFor({ state: 'visible' });
    checks.push('multiplayer keyboard navigation wraps through real controls and Escape also closes when its trigger has focus');

    await page.locator('[data-profile-peer-more][data-user-id="peer-a"]').click(); await nested.waitFor({ state: 'visible' });
    assert.equal(await page.locator('[data-profile-peer-menu-action="ask-spotlight"]').evaluate(el => document.activeElement === el), true);
    await page.keyboard.press('End');
    assert.equal(await page.locator('[data-profile-peer-menu-action="view-profile"]').evaluate(el => document.activeElement === el), true);
    await page.evaluate(() => {
      const realtime = window.__profileReactFixture.realtime;
      realtime.viewers = [realtime.viewers[2], { ...realtime.viewers[1], session_id: 'alpha:replacement', last_active: 3 }, ...realtime.viewers.slice(3)];
      window.dispatchEvent(new CustomEvent('figma:viewers-changed'));
    });
    await page.waitForFunction(() => document.querySelector('[data-profile-peer-more][data-user-id="peer-a"]')?.dataset.sessionId === 'alpha:replacement');
    assert.equal(await page.locator('[data-profile-peer-more][data-user-id="peer-a"]').getAttribute('aria-expanded'), 'true');
    assert.equal(await nested.evaluate(el => el.style.getPropertyValue('--profile-peer-menu-top')), '180px');
    await shot('shell-profile-peer-options');
    await page.keyboard.press('Escape');
    assert.equal(await nested.isHidden(), true); assert.equal(await menu.isVisible(), true);
    assert.equal(await page.locator('[data-profile-peer-more][data-user-id="peer-a"]').evaluate(el => document.activeElement === el), true);
    checks.push('nested peer options retain user identity across reconnect/reordering and Escape restores the owning overflow trigger');

    await page.locator('[data-profile-peer-more][data-user-id="peer-a"]').click();
    await page.locator('[data-profile-peer-menu-action="ask-spotlight"]').click();
    assert.equal(await menu.isHidden(), true);
    assert.deepEqual(await page.evaluate(() => window.__profileReactFixture.calls), [['ask', 'peer-a']]);
    await open();
    const spotlight = page.locator('#inspector-profile-spotlight');
    await spotlight.focus(); await spotlight.press('Enter');
    await page.waitForFunction(() => document.getElementById('inspector-profile-spotlight')?.textContent === 'Stop spotlight');
    assert.equal(await spotlight.getAttribute('aria-pressed'), 'true');
    assert.deepEqual(await page.evaluate(() => window.__profileReactFixture.calls), [['ask', 'peer-a'], ['spotlight']]);
    await spotlight.press(' ');
    await page.waitForFunction(() => document.getElementById('inspector-profile-spotlight')?.textContent === 'Spotlight me');
    assert.deepEqual(await page.evaluate(() => window.__profileReactFixture.calls), [['ask', 'peer-a'], ['spotlight'], ['spotlight']]);
    for (const key of ['ArrowLeft', 'ArrowRight', 'Delete']) await spotlight.press(key);
    assert.equal(await menu.isVisible(), true);
    assert.equal(await spotlight.evaluate(el => document.activeElement === el), true);
    assert.deepEqual(await page.evaluate(() => window.__profileReactFixture.calls), [['ask', 'peer-a'], ['spotlight'], ['spotlight']]);
    assert.deepEqual(await page.evaluate(() => window.__profileReactFixture.leakedKeyboardKeys), []);
    checks.push('Enter and Space activate spotlight exactly once; ArrowLeft/Right and Delete stay inside the menu and no keydown reaches canvas shortcuts');

    await page.keyboard.press('Escape');
    const avatar = page.locator('[data-profile-peer-stack] .inspector-profile-peer-follow-target[data-user-id="peer-a"]');
    await avatar.click();
    await page.waitForFunction(() => document.body.classList.contains('ui-minimized') && document.querySelector('.app')?.classList.contains('is-following-peer'));
    assert.equal(await menu.isHidden(), true);
    assert.match(await page.locator('#spotlight-status-bar').innerText(), /Following Alpha Peer/);
    await avatar.click();
    await page.waitForFunction(() => !document.body.classList.contains('ui-minimized'));
    assert.deepEqual(await page.evaluate(() => window.__profileReactFixture.calls), [['ask', 'peer-a'], ['spotlight'], ['spotlight'], ['follow', 'peer-a'], ['follow', 'peer-a']]);
    checks.push('toolbar peer follow uses the original minimized-canvas workflow and restores the prior UI after unfollow');

    await open(); await page.locator('[data-profile-peer-more][data-user-id="peer-a"]').click();
    await page.evaluate(() => {
      const realtime = window.__profileReactFixture.realtime;
      realtime.viewers = realtime.viewers.filter(peer => peer.user_id !== 'peer-a');
      window.dispatchEvent(new CustomEvent('figma:viewers-changed'));
    });
    await nested.waitFor({ state: 'hidden' });
    assert.equal(await page.locator('[data-profile-peer-more][data-user-id="peer-a"]').count(), 0);
    assert.equal(await page.locator('#inspector-profile-spotlight').evaluate(el => document.activeElement === el), true);
    await page.locator('#viewport').click({ position: { x: 20, y: 100 } });
    assert.equal(await menu.isHidden(), true);
    await open(); await page.locator('#inspector-present-trigger').click(); assert.equal(await menu.isHidden(), true);
    await trigger.click(); assert.equal(await page.locator('#inspector-prototype-menu').isHidden(), true);
    await page.keyboard.press('Escape');
    checks.push('departed peers retire their nested controls; outside clicks and the Prototype menu close profile UI without competing listeners');
  } finally {
    await page.evaluate(() => {
      const fixture = window.__profileReactFixture;
      if (!fixture) return;
      document.removeEventListener('keydown', fixture.trackKeyboard);
      fixture.realtime.observedUserId = ''; fixture.realtime.spotlight = false;
      window.dispatchEvent(new CustomEvent('figma:observed-user-changed'));
      window.FigmaViewerRealtime = fixture.previous;
      delete window.__profileReactFixture;
      window.dispatchEvent(new CustomEvent('figma:realtime-ready'));
      window.dispatchEvent(new CustomEvent('figma:viewers-changed'));
      window.FigmigEditorUI.closeProfileMenu();
    });
  }
}
