import { captureAccountFixture, restoreAccountFixture } from './files-react-account-fixture.mjs';
import path from 'node:path';
import assert from 'node:assert/strict';
export const registryPackage = (id='package-a') => ({id,name:'@workspace/design-system',latest_version:'2.4.1',description:'Shared components',updated_at:'2026-09-01T12:00:00Z'});
export const registryPlugin = (id='plugin-a') => ({id,name:'Color tools',version:'1.2.3',manifest_url:'https://plugins.example.test/color.json',enabled:true,permissions:['selection:read'],installed_at:'2026-09-01T12:00:00Z'});
export function createRegistryFixture() {
  const state={enabled:false,empty:false,fail:'',hold:'',nextId:2,pending:new Map(),plugins:new Map()},requests=[];
  return {state,requests,release(){for(const resolve of state.pending.values())resolve();state.pending.clear();state.hold='';},async response(url,method,body){
    if(!state.enabled)return null;
    const match=/^\/v1\/workspaces\/([^/]+)\/(admin\/npm-packages|plugins(?:\/[^/]+)?)$/.exec(url.pathname);
    if(!match)return null;
    const id=decodeURIComponent(match[1]),endpoint=match[2],key=`${method} ${endpoint}`;requests.push({id,endpoint,method,body});
    if(state.hold===key)await new Promise(resolve=>state.pending.set(`${id}/${key}`,resolve));
    if(state.fail===key){state.fail='';return{status:503,data:{message:'Registry fixture unavailable'}};}
    if(state.fail==='denied')return{status:403,data:{message:'No access'}};
    if(endpoint==='admin/npm-packages')return{data:{packages:state.empty?[]:[registryPackage()]}};
    if(!state.plugins.has(id))state.plugins.set(id,state.empty?[]:[registryPlugin()]);
    const list=state.plugins.get(id);
    if(method==='POST'){const row={...registryPlugin(`plugin-${state.nextId++}`),...body};list.unshift(row);return{status:201,data:row};}
    if(method==='PATCH'){const row=list.find(item=>item.id===endpoint.split('/')[1]);Object.assign(row,body);return{data:row};}
    if(method==='DELETE'){state.plugins.set(id,list.filter(item=>item.id!==endpoint.split('/')[1]));return{data:{}};}
    return{data:{plugins:list}};
  }};
}
export async function captureRegistry({page,fixture,artifactDir}) {
  fixture.state.enabled=true;const original=await page.evaluate(()=>apiWorkspaceId),viewport=page.viewportSize();await page.setViewportSize({width:1280,height:1200});
  for(const theme of ['dark','light'])for(const empty of [false,true]){
    fixture.state.empty=empty;
    await page.evaluate(({id,theme})=>{window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: id });if(!apiWorkspaces.some(row=>row.id===id))window.FigmigFilesReact.replaceFilesWorkspaces([...apiWorkspaces, {id,name:'Registry workspace',your_role:'owner',plan:'professional'}]);applyThemeMode(theme);setAdminPage('npm-registry');},{id:`react-registry-${theme}-${empty}`,theme});
    await page.locator('.admin-plugins-section').waitFor();await page.waitForLoadState('networkidle');
    await page.locator('#files-grid').screenshot({path:path.join(artifactDir,`registry-${empty?'empty':'populated'}-${theme}.png`),animations:'disabled'});
  }
  await page.evaluate(id=>{window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: id });window.FigmigFilesReact.replaceFilesWorkspaces(apiWorkspaces.filter(row=>!row.id.startsWith('react-registry-')));setPageRoute('recents');applyThemeMode('dark');},original);await page.setViewportSize(viewport);fixture.state.empty=false;fixture.state.enabled=false;
}

export async function checkRegistry({page,context,origin,fixture,artifactDir,record}) {
  fixture.state.enabled=true;const grid=page.locator('#files-grid'),original=await page.evaluate(()=>({id:apiWorkspaceId,plan:apiWorkspaces.find(row=>row.id===apiWorkspaceId).plan}));
  const calls=(method,endpoint)=>fixture.requests.filter(row=>row.id===original.id&&row.method===method&&row.endpoint===endpoint);
  await page.evaluate(()=>{window.FigmigFilesReact.updateFilesWorkspace({ id: apiWorkspaces.find(row=>row.id===apiWorkspaceId).id, plan: 'professional' });syncWorkspaceRow();});await page.locator('[data-sidebar-route="admin"]').click();await page.locator('[data-admin-page="npm-registry"]').click();await grid.locator('[data-plugin-id="plugin-a"]').waitFor();await grid.locator('[data-registry-package]').waitFor();
  assert.equal(await grid.getAttribute('data-surface'),'workspace-registry');assert.equal(calls('GET','plugins').length,1);assert.equal(calls('GET','admin/npm-packages').length,1);
  const input=grid.getByRole('textbox',{name:'Plugin manifest URL'}),row=grid.locator('[data-plugin-id="plugin-a"]');await input.fill('https://plugins.example.test/new.json');await input.evaluate(node=>{window.__registryInput=node;});await row.evaluate(node=>{window.__registryRow=node;});await page.evaluate(()=>renderCards());assert.equal(await input.inputValue(),'https://plugins.example.test/new.json');assert.equal(await input.evaluate(node=>node===window.__registryInput),true);
  fixture.state.hold='GET plugins';const refresh=page.waitForRequest(req=>req.method()==='GET'&&req.url().endsWith('/plugins'));await grid.locator('[data-registry-refresh]').click();await refresh;await grid.locator('[data-registry-refresh]').evaluate(node=>node.click());await input.focus();fixture.release();await page.waitForFunction(()=>document.querySelector('[data-registry-refresh]')?.getAttribute('aria-disabled')==='false');assert.equal(calls('GET','plugins').length,2);assert.equal(await input.evaluate(node=>node===document.activeElement),true);assert.equal(await row.evaluate(node=>node===window.__registryRow),true);
  record('Registry opens from real navigation with independent typed lists and one request per resource; background render and deduplicated refresh preserve keyed rows, draft and focus');

  await input.fill('javascript:alert(1)');await input.press('Enter');await grid.getByRole('alert').waitFor();assert.equal(calls('POST','plugins').length,0);
  await input.fill('https://plugins.example.test/new.json');fixture.state.fail='POST plugins';await input.press('Enter');await grid.getByText('Registry fixture unavailable',{exact:true}).waitFor();assert.equal(await input.inputValue(),'https://plugins.example.test/new.json');
  fixture.state.hold='POST plugins';const install=page.waitForRequest(req=>req.method()==='POST'&&req.url().endsWith('/plugins'));await input.press('Enter');await install;await grid.locator('[data-admin-plugin-install]').evaluate(node=>node.click());assert.equal(calls('POST','plugins').length,2);fixture.release();await grid.locator('[data-plugin-id="plugin-2"]').waitFor();assert.equal(await input.inputValue(),'');assert.equal(await row.evaluate(node=>node===window.__registryRow),true);assert.deepEqual(calls('POST','plugins').at(-1).body,{name:'Pending…',manifest_url:'https://plugins.example.test/new.json',version:'0.0.0',permissions:[]});
  record('Plugin install validates URLs, retains failed drafts, deduplicates Enter/click and publishes the returned record with the exact JSON payload');

  const toggle=row.getByRole('checkbox',{name:'Enable Color tools'});fixture.state.fail='PATCH plugins/plugin-a';await toggle.click();await grid.getByRole('alert').waitFor();assert.equal(await toggle.isChecked(),true);
  fixture.state.hold='PATCH plugins/plugin-a';const patch=page.waitForRequest(req=>req.method()==='PATCH'&&req.url().endsWith('/plugins/plugin-a'));await toggle.click();await patch;assert.equal(await toggle.isChecked(),true);await toggle.evaluate(node=>node.click());assert.equal(calls('PATCH','plugins/plugin-a').length,2);fixture.release();await page.waitForFunction(()=>document.querySelector('[data-admin-plugin-toggle][data-admin-plugin-id="plugin-a"]')?.checked===false);assert.deepEqual(calls('PATCH','plugins/plugin-a').at(-1).body,{enabled:false});assert.equal(await row.evaluate(node=>node===window.__registryRow),true);
  const link=row.getByRole('link',{name:'Open Color tools'});assert.equal(await link.getAttribute('href'),'/plugins/?manifest=https%3A%2F%2Fplugins.example.test%2Fcolor.json');assert.equal(await link.getAttribute('rel'),'noopener noreferrer');
  record('Plugin toggles retain confirmed values through pending and failed writes, serialize changes and keep the safe plugin-host link and keyed row');

  const remove=row.getByRole('button',{name:'Uninstall Color tools'});await remove.click();const confirm=page.getByRole('dialog',{name:'Uninstall plugin?',exact:true});await confirm.waitFor();assert.equal(await page.locator('.files-app').evaluate(node=>node.inert),true);await page.keyboard.press('Escape');await confirm.waitFor({state:'hidden'});assert.equal(calls('DELETE','plugins/plugin-a').length,0);assert.equal(await remove.evaluate(node=>node===document.activeElement),true);
  await remove.click();await confirm.waitFor();await page.evaluate(()=>setPageRoute('recents'));await confirm.waitFor({state:'hidden'});assert.equal(await page.locator('.files-app').evaluate(node=>node.inert),false);assert.equal(calls('DELETE','plugins/plugin-a').length,0);await page.evaluate(()=>setAdminPage('npm-registry'));await row.waitFor();
  fixture.state.fail='DELETE plugins/plugin-a';await remove.click();await page.locator('[data-app-dialog-confirm]').click();await grid.getByRole('alert').waitFor();assert.equal(await row.count(),1);await remove.click();await page.locator('[data-app-dialog-confirm]').click();await row.waitFor({state:'hidden'});assert.equal(calls('DELETE','plugins/plugin-a').length,2);assert.equal(await input.evaluate(node=>node===document.activeElement),true);
  record('Uninstall confirmation isolates focus, cancellation sends no write, failures keep the row retryable and confirmed removal restores a usable input focus');

  fixture.state.fail='GET admin/npm-packages';await grid.locator('[data-registry-refresh]').click();await grid.locator('[data-admin-retry="registry-packages"]').waitFor();assert.equal(await grid.locator('.admin-npm-empty').count(),0);assert.equal(await grid.locator('[data-plugin-id="plugin-2"]').count(),1);await grid.locator('[data-admin-retry="registry-packages"]').click();await grid.locator('[data-registry-package]').waitFor();
  fixture.state.fail='GET plugins';await grid.locator('[data-registry-refresh]').click();await grid.locator('[data-admin-retry="registry-plugins"]').waitFor();assert.equal(await grid.getByText('No installed plugins.',{exact:true}).count(),0);await grid.locator('[data-admin-retry="registry-plugins"]').click();await grid.locator('[data-plugin-id="plugin-2"]').waitFor();
  fixture.state.fail='denied';await page.evaluate(()=>{window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: 'react-registry-denied' });setAdminPage('npm-registry');});await grid.getByText('You don’t have access',{exact:true}).first().waitFor();await page.waitForLoadState('networkidle');assert.equal(await grid.locator('.admin-content-spinner').count(),0);assert.equal(await grid.locator('[data-admin-plugin-install]').count(),0);
  fixture.state.fail='';fixture.state.empty=true;await page.evaluate(()=>{window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: 'react-registry-empty' });setAdminPage('npm-registry');});await grid.getByText('No installed plugins.',{exact:true}).waitFor();await grid.getByText('No published packages yet',{exact:true}).waitFor();fixture.state.empty=false;
  record('Package and plugin failures retry independently without false empty states; permission denial retires controls and successful empty lists render honest empty states');

  fixture.state.hold='GET plugins';const first=page.waitForRequest(req=>req.url().includes('/react-registry-old/plugins'));await page.evaluate(()=>{window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: 'react-registry-old' });setAdminPage('npm-registry');});await first;await page.evaluate(()=>{window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: 'react-registry-next' });setAdminPage('npm-registry');});fixture.release();await grid.locator('[data-plugin-id="plugin-a"]').waitFor();
  fixture.state.hold='GET plugins';const accountRead=page.waitForRequest(req=>req.url().endsWith('/plugins'));await grid.locator('[data-registry-refresh]').click();await accountRead;const accountFixture = await captureAccountFixture(page);
  await page.evaluate(() => { saveAccounts([{user_id:'other-registry-account',active:true,access_token:'react-fixture-token',expires_at:Date.now()+3600000}]);});fixture.release();await grid.getByText('Select a workspace to view packages and plugins.',{exact:true}).first().waitFor();assert.equal(await grid.locator('[data-plugin-id]').count(),0);
  await restoreAccountFixture(page, accountFixture, { workspaceId: original.id });
  await page.evaluate(() => setAdminPage('npm-registry'));await grid.locator('[data-plugin-id="plugin-2"]').waitFor();await input.fill('https://plugins.example.test/late.json');fixture.state.hold='POST plugins';const late=page.waitForRequest(req=>req.method()==='POST'&&req.url().endsWith('/plugins'));await input.press('Enter');await late;await page.locator('[data-admin-back]').click();fixture.release();await page.locator('article.file-card').first().waitFor();assert.equal(await page.locator('.admin-plugin-row').count(),0);await page.evaluate(()=>setAdminPage('npm-registry'));await grid.locator('[data-plugin-id="plugin-2"]').waitFor();assert.equal(await input.inputValue(),'');
  record('Workspace/account replacement fences delayed registry reads; leaving a pending install rejects late publication and clears the draft while reentry reloads uncertain server state');

  await page.evaluate(()=>{window.FigmigFilesReact.updateFilesWorkspace({ id: apiWorkspaces.find(row=>row.id===apiWorkspaceId).id, your_role: 'viewer' });renderCards();});assert.equal(await grid.locator('[data-admin-plugin-install]').count(),0);assert.equal(await grid.locator('[data-admin-plugin-uninstall]').count(),0);assert.equal(await grid.locator('[data-admin-plugin-toggle]').first().getAttribute('aria-disabled'),'true');await page.evaluate(()=>{window.FigmigFilesReact.updateFilesWorkspace({ id: apiWorkspaces.find(row=>row.id===apiWorkspaceId).id, your_role: 'owner' });renderCards();});await input.waitFor();
  const viewport=page.viewportSize();await page.setViewportSize({width:400,height:900});assert.equal(await grid.locator('.workspace-registry-page').evaluate(node=>node.getBoundingClientRect().right<=innerWidth),true);assert.equal(await grid.locator('[data-admin-plugin-install]').evaluate(node=>node.getBoundingClientRect().right<=innerWidth),true);await page.screenshot({path:path.join(artifactDir,'registry-narrow.png'),animations:'disabled'});await page.setViewportSize(viewport);
  const deep=await context.newPage();deep.setDefaultTimeout(10000);const errors=[];deep.on('pageerror',error=>errors.push(error.message));await deep.goto(`${origin}/files/#admin/npm-registry`);await deep.locator('[data-plugin-id="plugin-2"]').waitFor();await deep.reload();await deep.locator('[data-plugin-id="plugin-2"]').waitFor();assert.deepEqual(errors,[]);await deep.close();
  await page.evaluate(({id,plan})=>{window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: id });window.FigmigFilesReact.updateFilesWorkspace({ id: apiWorkspaces.find(row=>row.id===id).id, plan: plan });setPageRoute('recents');syncWorkspaceRow();},original);fixture.state.enabled=false;
  record('Read-only members cannot change plugins; registry actions fit narrow screens and direct hashes/reload bootstrap the React page');
}
