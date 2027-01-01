import { captureAccountFixture, restoreAccountFixture } from './files-react-account-fixture.mjs';
import path from 'node:path';
import assert from 'node:assert/strict';

export function seatMembers(id) {
  return [
    { workspace_id: id, user_id: 'seat-owner', display_name: 'Mina', email: 'mina@example.test', role: 'owner' },
    { workspace_id: id, user_id: 'seat-editor', display_name: 'Sam', email: 'sam@example.test', role: 'editor' },
    { workspace_id: id, user_id: 'seat-viewer', display_name: 'Alex', email: 'alex@example.test', role: 'viewer' },
  ];
}
export function createSeatDialogFixture() {
  const state = { enabled: false, fail: '', hold: '', empty: false, paginate: false, checkoutUrl: 'https://checkout.stripe.com/c/pay/fixture-seat-checkout', pending: new Map(), members: new Map() }, requests = [];
  return { state, requests,
    release() { for (const resolve of state.pending.values()) resolve(); state.pending.clear(); state.hold = ''; },
    async response(url, method, body) {
      if (!state.enabled) return null;
      const match = /^\/v1\/workspaces\/([^/]+)\/(members(?:\/[^/]+)?|seat-requests)$/.exec(url.pathname);
      const checkout = url.pathname === '/v1/billing/checkout';
      if (!checkout && (!match || (match[2] === 'seat-requests' && method !== 'POST'))) return null;
      const id = checkout ? body.workspace_id : decodeURIComponent(match[1]), endpoint = checkout ? 'checkout' : match[2];
      requests.push({ id, endpoint, method, body, search: url.search });
      if (state.hold === endpoint) await new Promise(resolve => state.pending.set(`${id}/${endpoint}`, resolve));
      if (state.fail === endpoint) { state.fail = ''; return { status: 503, data: { message: 'Fixture unavailable <img src=x>' } }; }
      if (checkout) return { data: { checkout_url: state.checkoutUrl, session_id: 'cs_fixture' } };
      if (endpoint === 'seat-requests') return { status: 201, data: { id: 'submitted-seat-request', workspace_id: id, user_id: 'react-user', requested_role: body.requested_role, source: body.source, status: 'pending', expires_at: '2030-01-04T12:00:00Z', created_at: '2030-01-01T12:00:00Z' } };
      if (!state.members.has(id)) state.members.set(id, seatMembers(id));
      const members = state.members.get(id);
      if (method === 'PATCH') { const member = members.find(row => row.user_id === endpoint.split('/')[1]); member.role = body.role; return { data: member }; }
      if (method === 'DELETE') { state.members.set(id, members.filter(row => row.user_id !== endpoint.split('/')[1])); return { data: {} }; }
      return { data: { members: state.empty ? [] : state.paginate ? url.searchParams.has('cursor') ? members.slice(1) : members.slice(0,1) : members, ...(state.paginate && !url.searchParams.has('cursor') ? { next_cursor: 'next/page+one' } : {}) } };
    },
  };
}
export async function captureSeatDialogs({ page, fixture, artifactDir }) {
  fixture.state.enabled = true;
  for (const theme of ['dark', 'light']) {
    await page.evaluate(theme => { applyThemeMode(theme); openAddSeatsModal(profileButton, { seats: { assigned: 14, total: 10 } }); }, theme);
    await page.screenshot({ clip: await page.locator('.add-seats-layer .project-settings-modal').boundingBox(), path: path.join(artifactDir, `seat-add-${theme}.png`), animations: 'disabled' });
    await page.locator('[data-close-add-seats]').last().click();
    await page.evaluate(() => openManageSeatsModal(profileButton));
    await page.locator('.manage-seats-layer').getByText('Sam', { exact: true }).waitFor();
    await page.waitForLoadState('networkidle');
    await page.screenshot({ clip: await page.locator('.manage-seats-layer .project-settings-modal').boundingBox(), path: path.join(artifactDir, `seat-manage-${theme}.png`), animations: 'disabled' });
    await page.locator('[data-close-manage-seats]').last().click();
    await page.evaluate(() => openSeatRequestModal(profileButton));
    await page.screenshot({ clip: await page.locator('.seat-request-layer .project-settings-modal').boundingBox(), path: path.join(artifactDir, `seat-request-${theme}.png`), animations: 'disabled' });
    await page.locator('[data-close-seat-request]').last().click();
  }
  fixture.state.enabled = false;
  await page.evaluate(() => applyThemeMode('dark'));
}

export async function checkSeatDialogs({ page, context, origin, fixture, artifactDir, record }) {
  fixture.state.enabled = true; fixture.state.members.clear();
  const original = await page.evaluate(() => apiWorkspaceId), opener = page.locator('.profile-button');
  const add = page.locator('.add-seats-layer'), manage = page.locator('.manage-seats-layer'), requestDialog = page.locator('.seat-request-layer');
  const writes = endpoint => fixture.requests.filter(row => row.method !== 'GET' && row.endpoint === endpoint);
  await page.evaluate(() => openAddSeatsModal(profileButton, { seats: { assigned: 15, total: 10 } }));
  assert.equal(await add.getAttribute('data-renderer'), 'react');
  const count = add.locator('[data-seats-count-input]'); assert.equal(await count.inputValue(), '5'); assert.equal(await count.evaluate(node => document.activeElement === node), true);
  await count.evaluate(node => { window.__seatCount = node; });
  await add.getByRole('radio', { name: 'Team', exact: true }).check();
  await count.fill('0'); await count.press('Enter'); assert.equal(writes('checkout').length, 0); assert.equal(await count.evaluate(node => node.validity.rangeUnderflow), true);
  await count.fill('1.5'); await count.press('Enter'); assert.equal(writes('checkout').length, 0);
  await count.fill('12'); fixture.state.fail = 'checkout'; fixture.state.hold = 'checkout';
  const checkout = page.waitForRequest(req => req.url().endsWith('/v1/billing/checkout'));
  await count.press('Enter'); await checkout; assert.equal(await add.locator('[data-add-seats-checkout]').getAttribute('aria-disabled'), 'true');
  await add.locator('[data-add-seats-checkout]').evaluate(node => node.click()); assert.equal(writes('checkout').length, 1);
  assert.equal(await count.evaluate(node => window.__seatCount === node), true); fixture.release(); await add.getByRole('alert').waitFor();
  assert.equal(await add.getByRole('alert').textContent(), 'Billing not configured on this server'); assert.equal(await count.inputValue(), '12');
  assert.deepEqual(writes('checkout')[0].body, { workspace_id: original, plan: 'team', seats: 12, success_url: `${origin}/files/?billing=success`, cancel_url: `${origin}/files/?billing=cancelled` });
  fixture.state.checkoutUrl = 'javascript:alert(1)'; await add.locator('[data-add-seats-checkout]').click(); await add.getByText('Checkout response contains an unsafe URL', { exact: true }).waitFor();
  await add.locator('[data-close-add-seats]').last().focus(); await page.keyboard.press('Escape'); await add.waitFor({ state: 'hidden' });
  assert.equal(await opener.evaluate(node => node === document.activeElement), true); assert.equal(await page.locator('.files-app').evaluate(node => node.inert), false);
  await page.evaluate(() => openAddSeatsModal(profileButton)); assert.equal(await add.getByRole('radio', { name:'Team', exact:true }).isChecked(), true); assert.equal(await count.inputValue(),'1');
  await add.click({ position:{x:5,y:5} }); await add.waitFor({state:'hidden'});
  record('React seat checkout validates whole counts, preserves keyed form inputs and plan, deduplicates Enter/click, reports billing failure and rejects unsafe redirects');

  fixture.state.checkoutUrl = 'https://checkout.stripe.com/c/pay/fixture-seat-checkout';
  const checkoutUrl = fixture.state.checkoutUrl;
  await context.route(checkoutUrl, route => route.fulfill({ contentType:'text/html', body:'<!doctype html><title>Fixture checkout</title><h1>Fixture checkout</h1>' }));
  const hosted = await context.newPage(); hosted.setDefaultTimeout(10000); const hostedErrors=[]; hosted.on('pageerror',error=>hostedErrors.push(error.message));
  await hosted.goto(`${origin}/files/`); await hosted.locator('article.file-card').first().waitFor(); await hosted.evaluate(()=>openAddSeatsModal(profileButton));
  await hosted.locator('[data-seats-count-input]').fill('3'); await hosted.locator('[data-add-seats-checkout]').click(); await hosted.waitForURL(checkoutUrl); await hosted.getByRole('heading',{name:'Fixture checkout'}).waitFor();
  assert.equal(writes('checkout').at(-1).body.seats,3); assert.deepEqual(hostedErrors,[]); await hosted.close(); await context.unroute(checkoutUrl);
  record('A confirmed HTTPS checkout response hands the selected workspace, plan and quantity to the hosted page; the test destination is intercepted locally');

  fixture.state.paginate=true; fixture.state.fail='members';
  await page.evaluate(()=>openManageSeatsModal(profileButton)); await manage.locator('[data-seat-members-retry]').waitFor(); assert.equal(await manage.getByText('No members yet.',{exact:true}).count(),0);
  await manage.locator('[data-seat-members-retry]').click(); await manage.locator('[data-seat-member="seat-viewer"]').waitFor();
  assert.equal(await manage.locator('[data-seat-member]').count(),3); assert.equal(await manage.locator('[data-manage-seats-role="seat-owner"]').count(),0); assert.equal(await manage.locator('[data-manage-seats-remove="seat-owner"]').isDisabled(),true);
  assert.ok(fixture.requests.some(row=>row.search==='?cursor=next%2Fpage%2Bone')); fixture.state.paginate=false;
  await manage.evaluate(node=>{window.__seatManage=node;}); await manage.locator('[data-seat-member="seat-editor"]').evaluate(node=>{window.__seatMember=node;});
  fixture.state.fail='members/seat-editor'; await manage.locator('[data-manage-seats-role="seat-editor"]').selectOption('admin'); await manage.getByRole('alert').waitFor();
  assert.equal(await manage.locator('[data-manage-seats-role="seat-editor"]').inputValue(),'editor'); assert.equal(await manage.locator('img[src="x"]').count(),0);
  fixture.state.hold='members/seat-editor'; const roleWrite=page.waitForRequest(req=>req.method()==='PATCH'&&req.url().endsWith('/members/seat-editor'));
  await manage.locator('[data-manage-seats-role="seat-editor"]').selectOption('admin'); await roleWrite;
  assert.equal(await manage.locator('[data-manage-seats-role="seat-viewer"]').isDisabled(),true); assert.equal(await manage.locator('[data-manage-seats-role="seat-editor"]').inputValue(),'editor');
  fixture.release(); await page.waitForFunction(()=>document.querySelector('[data-manage-seats-role="seat-editor"]')?.value==='admin');
  assert.equal(await manage.locator('[data-seat-member="seat-editor"]').evaluate(node=>node===window.__seatMember),true); assert.deepEqual(writes('members/seat-editor').map(row=>row.body),[{role:'admin'},{role:'admin'}]);
  record('Manage seats retries failed reads, follows all member pages, labels owners correctly and retains keyed rows and confirmed roles through failed and serialized updates');

  const remove=manage.locator('[data-manage-seats-remove="seat-viewer"]'); await remove.click(); await page.getByRole('dialog',{name:'Remove member?'}).waitFor();
  assert.equal(await page.locator('#files-seat-dialog-root').evaluate(node=>node.inert),true); await page.getByRole('button',{name:'Cancel',exact:true}).click();
  await page.waitForFunction(()=>document.activeElement?.getAttribute('data-manage-seats-remove')==='seat-viewer');
  assert.equal(await manage.evaluate(node=>node===window.__seatManage),true); assert.equal(await page.locator('.files-app').evaluate(node=>node.inert),true); assert.equal(writes('members/seat-viewer').length,0);
  fixture.state.fail='members/seat-viewer'; await remove.click(); await page.locator('[data-app-dialog-confirm]').click(); await manage.getByRole('alert').waitFor();
  assert.equal(await manage.locator('[data-seat-member="seat-viewer"]').count(),1);
  await remove.click(); await page.locator('[data-app-dialog-confirm]').click(); await manage.locator('[data-seat-member="seat-viewer"]').waitFor({state:'hidden'});
  assert.equal(writes('members/seat-viewer').length,2); assert.equal(await manage.locator('[data-close-manage-seats]').first().evaluate(node=>node===document.activeElement),true);
  await page.keyboard.press('Escape'); await manage.waitFor({state:'hidden'}); assert.equal(await opener.evaluate(node=>node===document.activeElement),true);
  record('Nested member removal keeps the same parent DOM and focus isolation, cancels without a write, preserves failed rows for retry and removes only confirmed members');

  const originalRole=await page.evaluate(()=>apiWorkspaces.find(row=>row.id===apiWorkspaceId).your_role);
  await page.evaluate(()=>{window.FigmigFilesReact.updateFilesWorkspace({ id: apiWorkspaces.find(row=>row.id===apiWorkspaceId).id, your_role: 'viewer' });syncWorkspaceRow();});
  await page.locator('[data-floating-panel="workspace"]').click(); await page.locator('[data-workspace-action="request-seat"]').click();
  await requestDialog.waitFor(); const note=requestDialog.locator('[data-seat-request-note-input]'); assert.equal(await note.evaluate(node=>node===document.activeElement),true);
  await note.evaluate(node=>{window.__seatNote=node;}); await requestDialog.getByRole('radio',{name:'Admin Manage members, billing, and settings',exact:true}).check(); await note.fill('  Review access  ');
  fixture.state.fail='seat-requests'; await requestDialog.locator('[data-seat-request-submit]').click(); await requestDialog.getByRole('alert').waitFor();
  assert.equal(await note.inputValue(),'  Review access  '); assert.equal(await note.evaluate(node=>node===window.__seatNote),true); assert.equal(await requestDialog.locator('img[src="x"]').count(),0);
  fixture.state.hold='seat-requests'; const submission=page.waitForRequest(req=>req.method()==='POST'&&req.url().endsWith('/seat-requests'));
  await requestDialog.locator('[data-seat-request-submit]').click(); await submission; await requestDialog.locator('[data-seat-request-submit]').evaluate(node=>node.click());
  assert.equal(writes('seat-requests').length,2); fixture.release(); await requestDialog.waitFor({state:'hidden'});
  assert.deepEqual(writes('seat-requests').at(-1).body,{requested_role:'admin',source:'dashboard',note:'Review access'});
  assert.equal(await page.locator('[data-floating-panel="workspace"]').evaluate(node=>node===document.activeElement),true);
  await page.evaluate(role=>{window.FigmigFilesReact.updateFilesWorkspace({ id: apiWorkspaces.find(row=>row.id===apiWorkspaceId).id, your_role: role });syncWorkspaceRow();openSeatRequestModal(profileButton,'edit-access');},originalRole);
  assert.equal(await note.inputValue(),''); await requestDialog.locator('[data-seat-request-submit]').click(); await requestDialog.waitFor({state:'hidden'}); assert.equal(writes('seat-requests').at(-1).body.source,'edit-access');assert.equal('note' in writes('seat-requests').at(-1).body,false);
  record('Viewers reach seat requests through their workspace menu; controlled role/note drafts survive retry, serialize submission and preserve source while clearing on close');

  fixture.state.hold='members'; const membersRead=page.waitForRequest(req=>req.method()==='GET'&&req.url().endsWith('/members'));
  await page.evaluate(()=>openManageSeatsModal(profileButton)); await membersRead; await page.evaluate(()=>{window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: 'react-seat-other' });}); fixture.release(); await manage.getByText('Your workspace or account changed. Reopen this dialog.',{exact:true}).waitFor(); assert.equal(await manage.locator('[data-seat-member]').count(),0); await page.keyboard.press('Escape');
  await page.evaluate(id=>{window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: id });openAddSeatsModal(profileButton);},original); fixture.state.hold='checkout'; const late=page.waitForRequest(req=>req.url().endsWith('/v1/billing/checkout'));await add.locator('[data-add-seats-checkout]').click();await late;
  const accountFixture = await captureAccountFixture(page);
  await page.evaluate(() => { saveAccounts([{user_id:'seat-other-account',active:true,access_token:'react-fixture-token',expires_at:Date.now()+3600000}]);});fixture.release();await add.getByText('Your workspace or account changed. Reopen this dialog.',{exact:true}).waitFor();assert.ok(page.url().startsWith(origin));await page.keyboard.press('Escape');
  await restoreAccountFixture(page, accountFixture);
  await page.evaluate(() => openAddSeatsModal(profileButton));fixture.state.hold='checkout';const abandoned=page.waitForRequest(req=>req.url().endsWith('/v1/billing/checkout'));await add.locator('[data-add-seats-checkout]').click();await abandoned;await page.keyboard.press('Escape');await page.evaluate(()=>openSeatRequestModal(profileButton));fixture.release();await page.waitForLoadState('networkidle');assert.equal(await requestDialog.count(),1);assert.ok(page.url().startsWith(origin));await page.keyboard.press('Escape');
  record('Late member and checkout responses are fenced after workspace/account changes or dialog replacement and cannot leak rows, overwrite a new form or navigate');

  const viewport=page.viewportSize();await page.setViewportSize({width:400,height:700});fixture.state.members.set(original,seatMembers(original));await page.evaluate(()=>openManageSeatsModal(profileButton));await manage.locator('[data-seat-member="seat-viewer"]').waitFor();
  assert.equal(await manage.locator('.project-settings-modal').evaluate(node=>node.scrollWidth<=node.clientWidth&&node.getBoundingClientRect().right<=innerWidth),true);await manage.locator('[data-manage-seats-remove="seat-viewer"]').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(artifactDir,'seat-manage-narrow.png'),animations:'disabled'});await page.keyboard.press('Escape');
  fixture.state.empty=true;await page.evaluate(()=>openManageSeatsModal(profileButton));await manage.getByText('No members yet.',{exact:true}).waitFor();await page.keyboard.press('Escape');fixture.state.empty=false;await page.setViewportSize(viewport);fixture.state.enabled=false;
  record('Seat dialogs keep member actions reachable on narrow screens, render a real empty response and release their modal state after dismissal');
}
