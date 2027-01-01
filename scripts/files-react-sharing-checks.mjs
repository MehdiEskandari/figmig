import assert from 'node:assert/strict';
import path from 'node:path';
export function createSharingFixture() {
  return {
    members: [{ user_id: 'sharing-member', email: 'roya@example.test', display_name: 'Roya Design', role: 'editor' }],
    links: [{ id: 'existing-link', role: 'editor', enabled: true }],
    failLoad: 0, failMutation: 0, failEmails: new Map(), holdMutation: null, holdLoad: null, created: 0,
    response(url, method, body) {
      const projectMembers = url.pathname === '/v1/projects/react-project/members';
      const memberRow = url.pathname.startsWith('/v1/projects/react-project/members/');
      const links = url.pathname === '/v1/workspaces/react-workspace/invite-links';
      const workspaceInvite = url.pathname === '/v1/workspaces/react-workspace/invite';
      if (!projectMembers && !memberRow && !links && !workspaceInvite) return null;
      const respond = () => {
        if (method === 'GET') {
          if (this.failLoad) { const status = this.failLoad; this.failLoad = 0; return { status, data: {} }; }
          return { data: projectMembers ? { members: this.members.map(m => ({ ...m })) } : { links: this.links.map(({ share_url, ...link }) => link) } };
        }
        if (this.failMutation) { const status = this.failMutation; this.failMutation = 0; return { status, data: {} }; }
        if (body?.email && this.failEmails.has(body.email)) return { status: this.failEmails.get(body.email), data: {} };
        if (projectMembers && method === 'POST') {
          const member = { user_id: `member-${body.email.split('@')[0]}`, email: body.email, display_name: body.email.split('@')[0], role: body.role };
          this.members = [...this.members.filter(m => m.user_id !== member.user_id), member]; return { data: member };
        }
        if (memberRow) {
          const id = decodeURIComponent(url.pathname.split('/').at(-1));
          this.members = method === 'DELETE' ? this.members.filter(m => m.user_id !== id) : this.members.map(m => m.user_id === id ? { ...m, role: body.role } : m); return { data: {} };
        }
        if (links && method === 'POST') {
          this.created++;
          const link = { id: `new-link-${this.created}`, role: body.role, enabled: true, share_url: `${url.origin}/files/#invite=fmwi_${'A'.repeat(42)}${this.created % 10}` };
          this.links = [...this.links.filter(l => l.role !== body.role), link]; return { data: link };
        }
        if (links && method === 'PATCH') { this.links = []; return { data: {} }; }
        if (workspaceInvite) return { data: body.email.startsWith('pending') ? { kind: 'pending', accept_url: `${url.origin}/files/#invite=fmwi_${'B'.repeat(43)}` } : { kind: 'member' } };
        return { status: 501, data: {} };
      };
      const hold = method === 'GET' ? this.holdLoad : this.holdMutation;
      return hold ? hold.then(respond) : respond();
    },
  };
}

export async function checkSharing({ page, fixture, record, mutations, artifactDir }) {
  await page.evaluate(() => {
    window.FigmigFilesReact.updateFilesWorkspace({ id: apiWorkspaces.find(ws => ws.id === apiWorkspaceId).id, your_role: 'owner' });
    window.__sharingOriginalClipboard = navigator.clipboard;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async value => { if (window.__sharingCopyFail) throw new Error('Fixture clipboard denied'); window.__sharingCopied = value; } } });
  });
  const open = page.locator('[data-all-projects-share]'); const close = page.locator('[data-close-all-projects-share]');
  const dialog = page.locator('.all-projects-share-modal'); const email = page.getByRole('textbox', { name: 'Email addresses', exact: true });
  const invite = page.locator('[data-project-share-invite], [data-all-projects-share-invite]');
  const settled = async () => { await page.waitForFunction(() => ![...document.querySelectorAll('.sharing-note')].some(el => el.textContent === 'Loading…')); };
  const count = (method, suffix) => mutations.filter(item => item.key === `${method} /v1/${suffix}`).length;
  const capture = async name => { for (const theme of ['dark', 'light']) { await page.evaluate(theme => applyThemeMode(theme), theme); await dialog.screenshot({ path: path.join(artifactDir, `sharing-${name}-${theme}.png`), animations: 'disabled' }); } await page.evaluate(() => applyThemeMode('dark')); };
  await page.locator('.sidebar-link[data-sidebar-route="all-projects"]').click();
  await page.waitForFunction(() => !filesRouteLoading);
  await page.locator('[data-project-id="react-project"]').click(); await page.waitForFunction(() => !filesRouteLoading);
  fixture.failLoad = 503; await open.click(); await page.locator('[data-sharing-retry]').waitFor();
  assert.equal(await page.locator('.files-app').evaluate(node => node.inert), true);
  await page.locator('[data-sharing-retry]').click(); await page.locator('[data-project-member="sharing-member"]').waitFor();
  await page.locator('[data-project-share-access]').click(); assert.match(await page.locator('#project-workspace-access').textContent(), /inherit project access/);
  await email.fill('Retained draft'); await page.evaluate(() => { window.__sharingEmailNode = document.activeElement; renderCards(); syncPageChrome(); });
  assert.equal(await email.inputValue(), 'Retained draft'); assert.equal(await page.evaluate(() => document.activeElement === window.__sharingEmailNode), true);
  await email.fill(''); await capture('project');
  await close.click(); assert.equal(await open.evaluate(node => node === document.activeElement), true);
  record('React sharing loads real project members with retry, explains inherited access and preserves drafts/focus across collection updates');

  await open.click(); await settled();
  let before = count('POST', 'projects/react-project/members'); await email.fill('invalid-address'); await email.press('Enter');
  await page.getByText('Enter valid email addresses separated by commas.', { exact: true }).waitFor(); assert.equal(count('POST', 'projects/react-project/members'), before);
  fixture.failEmails.set('missing@example.test', 404);
  await email.fill('added@example.test, missing@example.test, ADDED@example.test'); await invite.click();
  await page.locator('[data-invite-result="failed"]').waitFor();
  assert.equal(await email.inputValue(), 'missing@example.test'); assert.equal(count('POST', 'projects/react-project/members'), before + 2);
  await page.locator('[data-project-member="member-added"]').waitFor();
  assert.match(await page.locator('[data-invite-result="failed"]').textContent(), /registered account/);
  await capture('project-partial');
  fixture.failEmails.delete('missing@example.test'); await invite.click(); await page.locator('[data-project-member="member-missing"]').waitFor();
  await page.waitForFunction(() => document.querySelector('[aria-label="Email addresses"]').value === '');
  assert.equal(count('POST', 'projects/react-project/members'), before + 3);
  record('Project invitations validate/deduplicate emails, retain failed recipients, retry only remaining addresses and update the member roster');

  const role = page.getByLabel('Role for roya@example.test', { exact: true });
  fixture.failMutation = 403; await role.focus(); await role.selectOption('viewer'); await page.getByText('You no longer have permission to manage sharing here.', { exact: true }).waitFor();
  assert.equal(await role.inputValue(), 'editor'); assert.equal(await role.evaluate(node => node === document.activeElement), true);
  const roleResponse = page.waitForResponse('**/v1/projects/react-project/members/sharing-member');
  await role.selectOption('viewer'); await roleResponse; await page.waitForFunction(() => document.querySelector('[aria-label="Role for roya@example.test"]').value === 'viewer');
  const remove = page.getByRole('button', { name: 'Remove roya@example.test', exact: true });
  before = count('DELETE', 'projects/react-project/members/sharing-member'); await remove.click(); await page.locator('.project-share-remove-confirm').getByText('Cancel', { exact: true }).click();
  assert.equal(count('DELETE', 'projects/react-project/members/sharing-member'), before);
  assert.equal(await remove.evaluate(node => node === document.activeElement), true);
  await remove.click(); fixture.failMutation = 503; await page.locator('[data-confirm-remove-member="sharing-member"]').click();
  await page.getByText('The request failed. Try again.', { exact: true }).waitFor(); assert.equal(await page.locator('[data-project-member="sharing-member"]').count(), 1);
  await page.locator('[data-confirm-remove-member="sharing-member"]').click(); await page.locator('[data-project-member="sharing-member"]').waitFor({ state: 'detached' });
  assert.equal(count('DELETE', 'projects/react-project/members/sharing-member'), before + 2);
  assert.equal(await email.evaluate(node => node === document.activeElement), true);
  record('Project member roles use PATCH with rollback on denial; removal requires confirmation, retries after failure and restores usable focus');

  let release; fixture.holdMutation = new Promise(resolve => { release = resolve; });
  before = count('POST', 'projects/react-project/members');
  const pendingResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/v1/projects/react-project/members' && response.request().method() === 'POST');
  await email.fill('first@example.test, second@example.test'); await email.press('Enter');
  await page.waitForFunction(() => document.querySelector('[data-project-share-invite]').textContent === 'Inviting…'); await email.press('Enter');
  assert.equal(count('POST', 'projects/react-project/members'), before + 1);
  await close.click(); await open.click(); await settled(); await email.fill('New dialog draft');
  release(); fixture.holdMutation = null; await pendingResponse;
  await page.waitForTimeout(40);
  assert.equal(await email.inputValue(), 'New dialog draft'); assert.equal(count('POST', 'projects/react-project/members'), before + 1);
  assert.equal(await page.locator('[data-project-member="member-first"]').count(), 0);
  await close.click();
  await page.evaluate(() => { window.FigmigFilesReact.updateFilesWorkspace({ id: apiWorkspaces.find(ws => ws.id === apiWorkspaceId).id, your_role: 'viewer' }); });
  await open.click(); await settled(); assert.equal(await email.isDisabled(), true); assert.equal(await dialog.locator('.sharing-role-select').count(), 1); // invitation role is disabled; member roles are plain text
  assert.equal(await dialog.locator('[aria-label^="Remove "]').count(), 0);
  await page.locator('[data-project-share-copy]').click(); await page.waitForFunction(() => window.__sharingCopied?.includes('#project/react-project'));
  await page.keyboard.press('Escape');
  record('Sharing deduplicates pending submits, stops a closed batch, fences reopened drafts and gives viewers read-only project access');

  await page.evaluate(() => { window.FigmigFilesReact.updateFilesWorkspace({ id: apiWorkspaces.find(ws => ws.id === apiWorkspaceId).id, your_role: 'owner' }); });
  await page.locator('.sidebar-link[data-sidebar-route="all-projects"]').click(); await page.waitForFunction(() => !filesRouteLoading);
  await open.click(); await settled(); await capture('workspace');
  const copy = page.locator('[data-all-projects-share-copy]'); const permission = page.locator('[data-all-projects-share-permission-toggle]');
  before = count('POST', 'workspaces/react-workspace/invite-links'); await copy.click(); await page.locator('[data-app-dialog-confirm]').waitFor();
  assert.equal(await page.locator('#files-sharing-root').evaluate(node => node.inert), true);
  await page.keyboard.press('Escape'); assert.equal(count('POST', 'workspaces/react-workspace/invite-links'), before);
  assert.equal(await email.inputValue(), '');
  await copy.click(); await page.locator('[data-app-dialog-confirm]').click(); await page.getByText('New invite link ready to copy.', { exact: true }).waitFor();
  assert.equal(count('POST', 'workspaces/react-workspace/invite-links'), before + 1);
  await page.evaluate(() => { window.__sharingCopyFail = true; }); await copy.click(); await page.getByText('Could not copy the link. Try again.', { exact: true }).waitFor();
  await page.evaluate(() => { window.__sharingCopyFail = false; }); await copy.click(); await page.getByText('Link copied.', { exact: true }).waitFor();
  assert.match(await page.evaluate(() => window.__sharingCopied), /\/files\/#invite=fmwi_/);
  assert.equal(await page.evaluate(() => /fmwi_/.test(JSON.stringify({ ...localStorage, ...sessionStorage }))), false);
  await permission.click(); await page.keyboard.press('Home'); await page.keyboard.press('Enter'); assert.match(await permission.textContent(), /can view/);
  assert.equal(await permission.evaluate(node => node === document.activeElement), true);
  await copy.click(); await page.getByText('New invite link ready to copy.', { exact: true }).waitFor();
  assert.equal(mutations.filter(m => m.key === 'POST /v1/workspaces/react-workspace/invite-links').at(-1).body.role, 'viewer');
  await capture('workspace-link');
  const gear = page.locator('[data-all-projects-share-settings-toggle]'); await gear.click(); await page.keyboard.press('Escape');
  assert.equal(await gear.evaluate(node => node === document.activeElement), true); assert.equal(await dialog.count(), 1);
  await gear.click(); await page.locator('[data-all-projects-share-settings-action="reset"]').click();
  await page.locator('[data-app-dialog-confirm]').waitFor(); await page.keyboard.press('Escape');
  assert.equal(await gear.evaluate(node => node === document.activeElement), true);
  fixture.failMutation = 503; await gear.click(); await page.locator('[data-all-projects-share-settings-action="disable"]').click(); await page.getByText('The request failed. Try again.', { exact: true }).waitFor();
  assert.equal(await copy.textContent(), 'Copy link');
  await gear.click(); await page.locator('[data-all-projects-share-settings-action="disable"]').click(); await page.getByText('Invite links turned off.', { exact: true }).waitFor();
  assert.equal(await copy.textContent(), 'Create link');
  record('Workspace invite links load without secrets, require rotation confirmation, copy only valid fragments and support keyboard role/settings menus with disable retry');

  fixture.failEmails.set('retry@example.test', 409); await email.fill('pending@example.test, retry@example.test'); await invite.click(); await page.locator('[data-invite-result="failed"]').waitFor();
  await page.getByRole('button', { name: 'Copy invitation for pending@example.test' }).waitFor(); assert.equal(await email.inputValue(), 'retry@example.test');
  fixture.failEmails.delete('retry@example.test'); await invite.click(); await page.waitForFunction(() => document.querySelector('[aria-label="Email addresses"]').value === '');
  await page.getByRole('button', { name: 'Copy invitation for pending@example.test' }).click();
  await page.getByText('Link copied.', { exact: true }).waitFor(); assert.match(await page.evaluate(() => window.__sharingCopied), /B{43}$/);
  assert.equal(mutations.filter(m => m.key === 'POST /v1/workspaces/react-workspace/invite').at(-1).body.role, 'viewer');
  await close.click(); assert.equal(await page.locator('.all-projects-share-modal').count(), 0);
  assert.equal(await page.locator('#files-sharing-root').textContent(), '');
  await page.evaluate(() => { window.FigmigFilesReact.updateFilesWorkspace({ id: apiWorkspaces.find(ws => ws.id === apiWorkspaceId).id, your_role: 'editor' }); });
  await open.click(); await settled(); assert.equal(await email.isDisabled(), true); assert.equal(await copy.isDisabled(), true);
  await close.click(); await page.evaluate(() => { window.FigmigFilesReact.updateFilesWorkspace({ id: apiWorkspaces.find(ws => ws.id === apiWorkspaceId).id, your_role: 'owner' }); Object.defineProperty(navigator, 'clipboard', { configurable: true, value: window.__sharingOriginalClipboard }); });
  await page.locator('[data-sidebar-route="recents"]').click(); await page.waitForFunction(() => !filesRouteLoading && document.querySelectorAll('article.file-card').length === 3);
  record('Team email invitations preserve pending links across partial retries, use the selected role and clear dialog secrets on close; non-admins cannot mutate team sharing');
}
