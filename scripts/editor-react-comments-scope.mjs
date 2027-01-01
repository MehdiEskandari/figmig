import assert from 'node:assert/strict';
import { validateCommentsUploadsScope } from './editor-react-comments-uploads.mjs';
import { COMMENTS_FIXTURE_SESSION } from './editor-react-comments-capture.mjs';

// The isolated fixture has no identity provider. These fake JWT-shaped values
// exercise the existing storage/access notifications and subject parser only.
const token = (subject, revision) => `${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub: subject, revision })).toString('base64url')}.private-fixture`;

export async function checkCommentsActorScope({ page, visit, newComposer, settle, capture, checks, base, pixel }) {
  await visit('account');
  const privateScope = await page.evaluate(key => ({
    marker: sessionStorage.getItem(key), installed: !!window.__editorCommentsFixture,
    role: window.__editorCommentsFixture?.role,
  }), COMMENTS_FIXTURE_SESSION);
  validateCommentsUploadsScope({ href: page.url(), base, ...privateScope });
  const composer = page.locator('[data-comment-compose-input="true"]');
  const updateIdentity = async (subject, revision, eventType) => {
    await page.evaluate(({ accessToken, eventType }) => {
      const key = 'figma.viewer.auth', oldValue = sessionStorage.getItem(key);
      const newValue = JSON.stringify({ access_token: accessToken, expires_at: Date.now() + 3600000 });
      sessionStorage.setItem(key, newValue);
      if (eventType === 'storage') window.dispatchEvent(new StorageEvent('storage', {
        key, oldValue, newValue, storageArea: sessionStorage, url: location.href,
      }));
      else window.dispatchEvent(new CustomEvent('figma:session-access-changed', {
        detail: { role: 'owner', mode: 'edit', canEdit: true },
      }));
    }, { accessToken: token(subject, revision), eventType });
    await settle();
  };

  await updateIdentity('comments-owner', 1, 'access');
  await newComposer(); await composer.fill('Same actor refresh keeps this unsent draft');
  await composer.press('End'); await composer.press('ArrowLeft');
  const before = await composer.evaluate(input => ({ value: input.value, start: input.selectionStart,
    end: input.selectionEnd, focused: input === document.activeElement }));
  await updateIdentity('comments-owner', 2, 'storage');
  assert.deepEqual(await composer.evaluate(input => ({ value: input.value, start: input.selectionStart,
    end: input.selectionEnd, focused: input === document.activeElement })), before);
  checks.push('Actual Comments draft/caret/focus survives same-subject token refresh through the native storage observer; identity provider remains fixture-only');

  const key = `POST ${base}/assets`;
  await page.evaluate(key => window.__editorCommentsFixture.holds.push(key), key);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'),
    page.locator('[data-comment-compose-action="attach"]').click()]);
  await chooser.setFiles({ name: 'retired-actor.png', mimeType: 'image/png', buffer: pixel });
  await page.waitForFunction(key => window.__editorCommentsFixture.held.some(item => item.key === key), key);
  await updateIdentity('comments-replacement', 1, 'storage');
  await composer.waitFor({ state: 'hidden' });
  await updateIdentity('comments-owner', 3, 'access');
  assert.equal(await composer.count(), 0, 'Actor ABA must never restore the prior draft');
  await newComposer(); await composer.fill('New actor session owns this replacement draft');
  await page.evaluate(key => window.__editorCommentsFixture.release(key), key);
  await settle();
  assert.equal(await composer.inputValue(), 'New actor session owns this replacement draft');
  assert.equal(await page.locator('.comment-compose-attachment img').count(), 0);
  assert.equal(await page.locator('#viewer-comments-panel [role="alert"]').count(), 0);
  assert.equal(await page.evaluate(base => window.__editorCommentsFixture.calls.filter(call =>
    call.path === `${base}/comments` && call.method === 'POST').length, base), 0);
  await capture('comments-actor-retired-upload');
  checks.push('Native auth storage/access actor ABA removes an unsent Comments draft and fences its held upload from the newer draft without creating a comment; no app store or command injection');
}
