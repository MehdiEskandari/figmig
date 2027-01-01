import { captureAccountFixture, restoreAccountFixture } from './files-react-account-fixture.mjs';
import path from 'node:path';
import assert from 'node:assert/strict';
export function contentOwners() { return [
  {owner_user_id:'former-a',display_name:'Zara Designer',email:'zara@example.test',files_count:4,latest_updated_at:'2026-09-02T12:00:00Z'},
  {owner_user_id:'former-b',display_name:'Arman Product',email:'arman@example.test',files_count:1,latest_updated_at:'2026-09-01T12:00:00Z'},
]; }
export function contentProjects() { return [
  {project_id:'react-project',name:'Product',files_count:3,latest_updated_at:'2026-09-02T12:00:00Z',archived:false},
  {project_id:'project-empty',name:'Archive',files_count:0,latest_updated_at:null,archived:true},
]; }
export function createContentFixture() {
  const state={enabled:false,empty:false,hostile:false,fail:'',hold:'',pending:new Map()},requests=[];
  return {state,requests,release(){for(const resolve of state.pending.values())resolve();state.pending.clear();state.hold='';},async response(url,method){
    if(!state.enabled||method!=='GET')return null;
    const match=/^\/v1\/workspaces\/([^/]+)\/admin\/(unassigned-drafts|connected-projects)$/.exec(url.pathname);if(!match)return null;
    const id=decodeURIComponent(match[1]),endpoint=match[2];requests.push({id,endpoint});
    if(state.hold===endpoint)await new Promise(resolve=>state.pending.set(`${id}/${endpoint}`,resolve));
    if(state.fail==='denied')return{status:403,data:{message:'Denied'}};
    if(state.fail===endpoint){state.fail='';return{status:503,data:{message:'Content fixture unavailable'}};}
    return{data:endpoint==='unassigned-drafts'?{owners:state.empty?[]:contentOwners().map(row=>state.hostile?{...row,display_name:'<img src=x> Former member'}:row)}:{projects:state.empty?[]:contentProjects()}};
  }};
}
export async function captureContent({page,fixture,artifactDir}) {
  fixture.state.enabled=true;const original=await page.evaluate(()=>apiWorkspaceId),viewport=page.viewportSize();await page.setViewportSize({width:1280,height:1200});
  for(const theme of ['dark','light'])for(const empty of [false,true]){
    fixture.state.empty=empty;
    await page.evaluate(({id,theme})=>{window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: id });applyThemeMode(theme);if(window.FigmigFilesReact.setContentTab)window.FigmigFilesReact.setContentTab('drafts');else activeAdminContentTab='drafts';setAdminPage('content');},{id:`react-content-${theme}-${empty}`,theme});
    await page.locator('.admin-content-panel--drafts').waitFor();await page.waitForLoadState('networkidle');
    await page.locator('#files-grid').screenshot({path:path.join(artifactDir,`content-drafts-${empty?'empty':'populated'}-${theme}.png`),animations:'disabled'});
    await page.locator('[data-admin-content-tab="projects"]').click();await page.locator('.admin-content-panel--projects').waitFor();await page.waitForLoadState('networkidle');
    await page.locator('#files-grid').screenshot({path:path.join(artifactDir,`content-projects-${empty?'empty':'populated'}-${theme}.png`),animations:'disabled'});
  }
  await page.evaluate(id=>{window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: id });setPageRoute('recents');applyThemeMode('dark');},original);await page.setViewportSize(viewport);fixture.state.empty=false;fixture.state.enabled=false;
}

export async function checkContent({page,context,origin,fixture,artifactDir,record}) {
  fixture.state.enabled=true;const grid=page.locator('#files-grid'),original=await page.evaluate(()=>({id:apiWorkspaceId,plan:apiWorkspaces.find(row=>row.id===apiWorkspaceId).plan}));
  const calls=endpoint=>fixture.requests.filter(row=>row.id===original.id&&row.endpoint===endpoint);
  await page.evaluate(()=>{window.FigmigFilesReact.updateFilesWorkspace({ id: apiWorkspaces.find(row=>row.id===apiWorkspaceId).id, plan: 'professional' });syncWorkspaceRow();});await page.locator('[data-sidebar-route="admin"]').click();await page.locator('[data-admin-page="content"]').click();await grid.locator('[data-content-row="former-a"]').waitFor();
  assert.equal(await grid.getAttribute('data-surface'),'workspace-content');assert.equal(calls('unassigned-drafts').length,1);assert.equal(calls('connected-projects').length,0);assert.equal(await grid.getByRole('columnheader',{name:'Removed',exact:true}).count(),0);
  const search=grid.getByRole('searchbox',{name:'Search unassigned drafts'});await search.fill('ARMAN@');assert.equal(await grid.locator('[data-content-row]').count(),1);assert.equal(await grid.locator('[data-content-row="former-b"]').count(),1);await search.fill('no results');await grid.getByText('No matching results',{exact:true}).waitFor();await search.fill('');
  await grid.locator('[data-content-sort="name"]').click();assert.deepEqual(await grid.locator('[data-content-row]').evaluateAll(nodes=>nodes.map(node=>node.dataset.contentRow)),['former-b','former-a']);assert.equal(await grid.getByRole('columnheader',{name:'Name'}).getAttribute('aria-sort'),'ascending');await search.fill('zara');await search.evaluate(node=>{window.__contentSearch=node;});await page.evaluate(()=>renderCards());assert.equal(await search.evaluate(node=>node===window.__contentSearch&&node===document.activeElement),true);assert.equal(await search.inputValue(),'zara');
  record('Content opens from the real admin navigation, lazily reads draft owners and provides working email/name search, empty search feedback and accessible stable sorting');

  const row=grid.locator('[data-content-row="former-a"]');await row.evaluate(node=>{window.__contentRow=node;});fixture.state.hold='unassigned-drafts';const refresh=page.waitForRequest(req=>req.url().endsWith('/admin/unassigned-drafts'));await grid.locator('[data-content-refresh]').click();await refresh;await grid.locator('[data-content-refresh]').evaluate(node=>node.click());await search.focus();fixture.release();await page.waitForFunction(()=>document.querySelector('[data-content-refresh]')?.getAttribute('aria-disabled')==='false');assert.equal(calls('unassigned-drafts').length,2);assert.equal(await row.evaluate(node=>node===window.__contentRow),true);assert.equal(await search.evaluate(node=>node===document.activeElement),true);
  await grid.getByRole('tab',{name:'Unassigned drafts',exact:true}).focus();await page.keyboard.press('ArrowRight');await grid.locator('[data-content-row="react-project"]').waitFor();assert.equal(calls('connected-projects').length,1);assert.equal(await grid.getByRole('tabpanel',{name:'Connected projects',exact:true}).getAttribute('id'),'content-panel-projects');assert.equal(await grid.locator('[data-content-row="project-empty"]').getByText('No activity yet',{exact:true}).count(),1);
  const projectSearch=grid.getByRole('searchbox',{name:'Search connected projects'});await projectSearch.fill('Product');await grid.getByRole('tab',{name:'Connected projects',exact:true}).focus();await page.keyboard.press('Home');assert.equal(await search.inputValue(),'zara');await page.keyboard.press('End');assert.equal(await projectSearch.inputValue(),'Product');assert.equal(calls('connected-projects').length,1);
  record('Content refresh deduplicates reads without replacing keyed rows or input focus, and keyboard tabs retain independent queries, sort and cached resource data');

  const projectLink=grid.getByRole('link',{name:'Product',exact:true});assert.equal(await projectLink.getAttribute('href'),'#project/react-project');await projectLink.click();await page.waitForFunction(()=>activePageRoute==='project'&&activeProjectDetailId==='react-project'&&!filesRouteLoading);await page.locator('.project-detail-shell').waitFor();await page.goBack();await grid.locator('[data-content-row="react-project"]').waitFor();await page.waitForLoadState('networkidle');assert.equal(await projectSearch.inputValue(),'Product');assert.equal(calls('connected-projects').length,2);
  record('Connected project links reach the existing project route and browser Back restores Content while revalidating its cached resource');

  fixture.state.fail='connected-projects';await grid.locator('[data-content-refresh]').click();await grid.locator('[data-admin-retry="content-projects"]').waitFor();assert.equal(await grid.getByText('No projects in this workspace yet',{exact:true}).count(),0);await grid.locator('[data-admin-retry="content-projects"]').click();await grid.locator('[data-content-row="react-project"]').waitFor();
  fixture.state.fail='unassigned-drafts';await page.evaluate(()=>{window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: 'react-content-retry' });setAdminPage('content');});await grid.locator('[data-admin-retry="content-drafts"]').waitFor();await grid.locator('[data-admin-retry="content-drafts"]').click();await grid.locator('[data-content-row="former-a"]').waitFor();
  fixture.state.fail='denied';await grid.locator('[data-content-refresh]').click();await grid.getByText('You don’t have access',{exact:true}).waitFor();assert.equal(await grid.locator('[data-content-row]').count(),0);await grid.getByRole('tab',{name:'Connected projects',exact:true}).click();await grid.getByText('You don’t have access',{exact:true}).waitFor();assert.equal(await grid.locator('.admin-content-spinner').count(),0);
  fixture.state.fail='';fixture.state.empty=true;await page.evaluate(()=>{window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: 'react-content-empty' });setAdminPage('content');});await grid.getByText('No unassigned drafts',{exact:true}).waitFor();await grid.getByRole('tab',{name:'Connected projects',exact:true}).click();await grid.getByText('No projects in this workspace yet',{exact:true}).waitFor();fixture.state.empty=false;
  record('Both Content resources retry failures, distinguish empty responses and permission denial, and never strand denied access on a loading skeleton');

  fixture.state.hostile=true;await page.evaluate(()=>{window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: 'react-content-hostile' });setAdminPage('content');});await grid.getByText('<img src=x> Former member',{exact:true}).first().waitFor();assert.equal(await grid.locator('img[src="x"]').count(),0);assert.equal(await grid.getByRole('button',{name:/More actions|Learn more/}).count(),0);fixture.state.hostile=false;
  fixture.state.hold='unassigned-drafts';const old=page.waitForRequest(req=>req.url().includes('/react-content-old/admin/unassigned-drafts'));await page.evaluate(()=>{window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: 'react-content-old' });setAdminPage('content');});await old;await page.evaluate(()=>{window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: 'react-content-next' });setAdminPage('content');});fixture.release();await grid.locator('[data-content-row="former-a"]').waitFor();
  fixture.state.hold='connected-projects';const privateRead=page.waitForRequest(req=>req.url().endsWith('/admin/connected-projects'));await grid.getByRole('tab',{name:'Connected projects',exact:true}).click();await privateRead;const accountFixture = await captureAccountFixture(page);
  await page.evaluate(() => { saveAccounts([{user_id:'other-content-account',active:true,access_token:'react-fixture-token',expires_at:Date.now()+3600000}]);});fixture.release();await grid.getByText('Select a workspace to view its content.',{exact:true}).waitFor();assert.equal(await grid.locator('[data-content-row]').count(),0);
  await restoreAccountFixture(page, accountFixture, { workspaceId: original.id });
  await page.evaluate(() => setAdminPage('content'));await grid.locator('[data-content-row="former-a"]').waitFor();
  record('Content renders server names as text, removes inactive actions and prevents delayed workspace/account data from becoming visible in the replacement scope');

  const viewport=page.viewportSize();await page.setViewportSize({width:400,height:900});assert.equal(await grid.locator('.workspace-content-page').evaluate(node=>node.getBoundingClientRect().right<=innerWidth),true);assert.equal(await grid.locator('.admin-info-banner').evaluate(node=>node.getBoundingClientRect().right<=innerWidth),true);const scroller=grid.locator('.content-table-scroll');assert.equal(await scroller.evaluate(node=>node.scrollWidth>node.clientWidth),true);await scroller.focus();await page.keyboard.press('ArrowRight');await page.waitForFunction(()=>document.querySelector('.content-table-scroll')?.scrollLeft>0);await scroller.evaluate(node=>node.scrollTo({left:0,behavior:'instant'}));await page.waitForFunction(()=>document.querySelector('.content-table-scroll')?.scrollLeft===0);await page.screenshot({path:path.join(artifactDir,'content-narrow.png'),animations:'disabled'});await page.setViewportSize(viewport);
  const direct=await context.newPage(),errors=[];direct.on('pageerror',error=>errors.push(error.message));direct.setDefaultTimeout(10000);await direct.goto(`${origin}/files/#admin/content`);await direct.locator('[data-content-row="former-a"]').waitFor();await direct.reload();await direct.locator('[data-content-row="former-a"]').waitFor();assert.deepEqual(errors,[]);await direct.close();
  await page.evaluate(({id,plan})=>{window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: id });window.FigmigFilesReact.updateFilesWorkspace({ id: apiWorkspaces.find(row=>row.id===id).id, plan: plan });setPageRoute('recents');syncWorkspaceRow();},original);fixture.state.enabled=false;
  record('Content fits a narrow viewport with keyboard-scrollable columns, and direct hashes and reload bootstrap the React page');
}
