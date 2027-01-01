import { captureAccountFixture, restoreAccountFixture } from './files-react-account-fixture.mjs';
import path from 'node:path';
import assert from 'node:assert/strict';
export function createUpgradeFixture() {
  const state = { enabled: false, status: 200, url: 'https://checkout.stripe.com/c/pay/upgrade-fixture', hold: false, pending: new Set() }, requests = [];
  return { state, requests, release() { for(const resolve of state.pending)resolve();state.pending.clear();state.hold=false; }, async response(url,method,body) {
    if(!state.enabled || url.pathname!=='/v1/billing/checkout' || method!=='POST')return null;
    requests.push(body);if(state.hold)await new Promise(resolve=>state.pending.add(resolve));
    return { status:state.status, data:{checkout_url:state.url,message:'Upgrade fixture failure'} };
  } };
}
export async function captureUpgrade({page,artifactDir}) {
  for(const theme of ['dark','light']) {
    await page.evaluate(theme=>{applyThemeMode(theme);openUpgradeModal(profileButton);},theme);
    await page.locator('[data-upgrade-action="professional"]').waitFor();
    await page.locator('.files-upgrade-modal-surface').screenshot({path:path.join(artifactDir,`upgrade-plans-${theme}.png`),animations:'disabled'});
    await page.locator('[data-upgrade-action="professional"]').click();
    await page.locator('[data-upgrade-checkout]').waitFor();
    await page.locator('.files-upgrade-modal-surface').screenshot({path:path.join(artifactDir,`upgrade-seats-${theme}.png`),animations:'disabled'});
    await page.keyboard.press('Escape');
  }
  await page.evaluate(()=>applyThemeMode('dark'));
}
export async function checkUpgrade({page,context,origin,fixture,artifactDir,record}) {
  fixture.state.enabled=true;
  const dialog=page.getByRole('dialog',{name:'Choose a plan for your workspace'}),count=dialog.getByRole('spinbutton',{name:'Seat count'}),submit=dialog.locator('[data-upgrade-checkout]');
  const original=await page.evaluate(()=>({id:apiWorkspaceId,workspaces:apiWorkspaces}));
  await page.evaluate(()=>openUpgradeModal(profileButton));await dialog.waitFor();
  assert.equal(await page.locator('.upgrade-react-layer').getAttribute('data-renderer'),'react');assert.equal(await page.locator('.files-app').evaluate(n=>n.inert),true);
  assert.equal(await dialog.locator('[data-upgrade-billing]').count(),0);assert.deepEqual(await dialog.locator('.upgrade-plan-title').allTextContents(),['Professional','Team','Enterprise']);
  await dialog.locator('[data-upgrade-action="team"]').click();await count.fill('12');await count.evaluate(node=>{window.__upgradeInput=node;});
  await page.evaluate(()=>{renderCards();syncWorkspaceRow();});assert.equal(await count.inputValue(),'12');assert.equal(await count.evaluate(node=>node===window.__upgradeInput&&node===document.activeElement),true);
  await dialog.getByRole('button',{name:'Back to plans'}).click();await dialog.locator('[data-upgrade-action="enterprise"]').click();assert.equal(await count.inputValue(),'12');
  for(const value of ['0','1001','1.5']) {await count.fill(value);await count.press('Enter');await dialog.getByRole('alert').filter({hasText:'whole number'}).waitFor();}
  assert.equal(fixture.requests.length,0);await count.fill('9');await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});assert.equal(await page.locator('.profile-button').evaluate(node=>node===document.activeElement),true);
  record('React upgrade presents supported plans, retains keyed quantity drafts through refresh/back, validates seats and restores its opener with modal isolation');

  await page.evaluate(()=>openUpgradeModal(profileButton,{plan:'professional'}));await count.fill('9');fixture.state.status=503;await submit.click();await dialog.getByRole('alert').filter({hasText:'Billing not configured'}).waitFor();assert.equal(await count.inputValue(),'9');
  fixture.state.status=403;await submit.click();await dialog.getByRole('alert').filter({hasText:'Admin access'}).waitFor();
  fixture.state.status=200;fixture.state.url='javascript:alert(1)';await submit.click();await dialog.getByRole('alert').filter({hasText:'unsafe URL'}).waitFor();assert.ok(page.url().startsWith(origin));
  fixture.state.url='https://checkout.stripe.com/c/pay/upgrade-fixture';fixture.state.hold=true;const held=page.waitForRequest(req=>req.url().endsWith('/v1/billing/checkout'));await submit.click();await held;const before=fixture.requests.length;await submit.evaluate(node=>{node.click();node.click();});assert.equal(fixture.requests.length,before);assert.equal(await count.getAttribute('readonly'),'');assert.equal(await submit.getAttribute('aria-busy'),'true');
  await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});await page.evaluate(()=>openUpgradeModal(profileButton,{plan:'team'}));fixture.release();await page.waitForLoadState('networkidle');assert.equal(await count.inputValue(),'1');assert.ok(page.url().startsWith(origin));await page.keyboard.press('Escape');
  record('Upgrade retains failed forms, rejects unsafe checkout URLs, serializes pending submissions and cancels late navigation when its dialog is replaced');

  await page.evaluate(()=>{window.FigmigFilesReact.updateFilesWorkspace({ id: apiWorkspaces.find(row=>row.id===apiWorkspaceId).id, your_role: 'viewer' });openUpgradeModal(profileButton,{plan:'team'});});const noWrites=fixture.requests.length;assert.equal(await submit.getAttribute('aria-disabled'),'true');await submit.evaluate(node=>node.click());await dialog.getByRole('alert').filter({hasText:'Admin access'}).waitFor();assert.equal(fixture.requests.length,noWrites);await page.keyboard.press('Escape');
  await page.evaluate(()=>{window.FigmigFilesReact.updateFilesWorkspace({ id: apiWorkspaces.find(row=>row.id===apiWorkspaceId).id, your_role: 'owner' });openUpgradeModal(profileButton,{plan:'team'});});fixture.state.hold=true;const revoke=page.waitForRequest(req=>req.url().endsWith('/v1/billing/checkout'));await submit.click();await revoke;await page.evaluate(()=>{window.FigmigFilesReact.updateFilesWorkspace({ id: apiWorkspaces.find(row=>row.id===apiWorkspaceId).id, your_role: 'viewer' });syncWorkspaceRow();});fixture.release();await dialog.getByRole('alert').filter({hasText:'Admin access'}).waitFor();assert.ok(page.url().startsWith(origin));await page.keyboard.press('Escape');
  await page.evaluate(()=>{window.FigmigFilesReact.updateFilesWorkspace({ id: apiWorkspaces.find(row=>row.id===apiWorkspaceId).id, your_role: 'owner' });openUpgradeModal(profileButton,{plan:'team'});});fixture.state.hold=true;const scope=page.waitForRequest(req=>req.url().endsWith('/v1/billing/checkout'));await submit.click();await scope;await page.evaluate(()=>{window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: 'upgrade-other' });syncWorkspaceRow();});await dialog.waitFor({state:'hidden'});fixture.release();await page.waitForLoadState('networkidle');assert.ok(page.url().startsWith(origin));
  await page.evaluate(data=>{window.FigmigFilesReact.replaceFilesWorkspaces(data.workspaces);window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: data.id });syncWorkspaceRow();openUpgradeModal(profileButton,{plan:'team'});},original);
  fixture.state.hold=true;const account=page.waitForRequest(req=>req.url().endsWith('/v1/billing/checkout'));await submit.click();await account;
  const accountFixture = await captureAccountFixture(page);
  await page.evaluate(() => { saveAccounts([{user_id:'upgrade-other-account',active:true,access_token:'react-fixture-token',expires_at:Date.now()+3600000}]);});fixture.release();await dialog.waitFor({state:'hidden'});assert.ok(page.url().startsWith(origin));await restoreAccountFixture(page, accountFixture);
  record('Upgrade gates viewer writes and fences role revocation, workspace replacement and account changes before a delayed checkout can navigate');

  const destination=fixture.state.url,checkoutHandler=route=>route.fulfill({status:200,contentType:'text/html',body:'<title>Fixture checkout</title>Checkout destination intercepted locally'});
  await context.route(destination,checkoutHandler);await page.evaluate(()=>openUpgradeModal(profileButton,{plan:'enterprise'}));await count.fill('17');await submit.click();await page.waitForURL(destination);assert.deepEqual(fixture.requests.at(-1),{workspace_id:original.id,plan:'enterprise',seats:17,success_url:`${origin}/files/?billing=success`,cancel_url:`${origin}/files/?billing=cancelled`});
  await page.goto(`${origin}/files/`);await page.locator('.file-card').first().waitFor();await context.unroute(destination,checkoutHandler);
  record('Confirmed upgrade sends the selected tier and actual seat quantity with exact return URLs and navigates to an intercepted hosted checkout');

  await page.goto(`${origin}/files/?upgradeModal=1&upgradePlan=organization&upgradeBilling=monthly`);await dialog.waitFor();assert.equal(await submit.getAttribute('data-upgrade-checkout'),'enterprise');assert.match(await dialog.locator('.upgrade-workspace-name').innerText(),/Migration workspace/);await page.reload();await dialog.waitFor();assert.equal(await submit.getAttribute('data-upgrade-checkout'),'enterprise');
  const viewport=page.viewportSize();await page.setViewportSize({width:400,height:700});await dialog.screenshot({path:path.join(artifactDir,'upgrade-narrow.png'),animations:'disabled'});const bounds=await dialog.boundingBox();assert.ok(bounds.x>=0&&bounds.x+bounds.width<=400&&bounds.y>=0&&bounds.y+bounds.height<=700);await submit.focus();await page.keyboard.press('Tab');assert.equal(await dialog.locator('[data-close-upgrade-modal]').evaluate(node=>node===document.activeElement),true);await page.keyboard.press('Escape');assert.equal(await page.locator('.files-app').evaluate(node=>node.inert),false);await page.setViewportSize(viewport);
  await page.goto(`${origin}/files/`);await page.locator('.file-card').first().waitFor();fixture.state.enabled=false;
  record('Existing upgrade deep links wait for workspace bootstrap, map Organization to Enterprise, survive reload and keep narrow-screen controls and keyboard focus reachable');
}
