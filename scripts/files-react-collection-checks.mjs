import assert from 'node:assert/strict';
import path from 'node:path';
export function createCollectionFixture() {
 const state={enabled:false,mode:'normal',queries:[],hold:'',held:[]};
 const document=(id,extra={})=>({id,workspace_id:'react-workspace',name:`Collection ${id}`,your_role:'owner',owner_user_id:'someone-else',tags:[],updated_at:'2026-09-01T00:00:00Z',...extra});
 return {state,release(){state.hold='';state.held.splice(0).forEach(done=>done());},async response(url,method){
  if(!state.enabled||method!=='GET')return null;
  if(state.mode==='shared'&&url.pathname==='/v1/notifications')return {data:{notifications:[{kind:'document_shared',workspace_id:'react-workspace',document_id:'collection-shared'}]}};
  if(state.mode==='shared'&&url.pathname==='/v1/documents/collection-shared')return {data:document('collection-shared')};
  if(url.pathname!=='/v1/documents')return null;
  const mode=state.mode,project=url.searchParams.get('project'),offset=url.searchParams.get('offset');state.queries.push(url.search);
  if(state.hold===project||state.hold==='all')await new Promise(resolve=>state.held.push(resolve));
  if(mode==='broken')return {data:{documents:'invalid'}};
  if(mode==='denied')return {status:403,data:{}};
  if(mode==='empty')return {data:{documents:[],next_offset:null}};
  if(mode==='fallback'||mode==='shared') {
   if(!url.searchParams.has('workspace'))return {status:501,data:{}};
   return {data:{documents:mode==='shared'?[]:[document('collection-local')],next_offset:null}};
  }
  if(mode==='paging'||mode==='paging-error'){
   if(offset&&mode==='paging-error')return {status:503,data:{}};
   return {data:{documents:offset?[document('collection-one',{name:'Stale duplicate'}),document('collection-two')]:[document('collection-one')],next_offset:offset?null:200}};
  }
  return {data:{documents:[document(project==='old-project'?'collection-old':'collection-current',{project_id:project})],next_offset:null}};
 }};
}
export async function checkCollection({page,fixture,artifactDir,record}) {
 const {state}=fixture;state.enabled=true;
 const reload=()=>page.evaluate(()=>loadDocsForActiveRoute());
 const settle=()=>page.waitForFunction(()=>!filesRouteLoading);
 const retry=page.locator('[data-collection-retry]'),more=page.locator('[data-collection-more]');
 await page.evaluate(()=>{
  window.__collectionBefore={route:activePageRoute,tab:activeFilesTab,project:activeProjectDetailId,projectFilter:activeProjectFilterId,org:activeOrgFilterId,query:activeSearchQuery,tag:activeTagFilter};
  const api=window.FigmigFilesReact;
  api.restoreFilesNavigation({...api.getFilesNavigation(),route:'drafts',projectId:null,projectFilterId:null});
  api.selectCollectionFilter('organizations','all-organizations');
  api.selectCollectionTag('');
  api.scheduleCollectionQuery('');
  syncPageChrome();
 });
 await page.waitForFunction(()=>activeOrgFilterId===null&&activeSearchQuery===''&&activeTagFilter===''&&!filesRouteLoading);
 state.mode='broken';await reload();await page.getByRole('alert').filter({hasText:'could not be verified'}).waitFor();assert.equal(await page.locator('.files-empty-state').count(),0);
 await page.locator('#files-grid').screenshot({path:path.join(artifactDir,'collection-error.png'),animations:'disabled'});
 state.mode='empty';await retry.click();await settle();assert.equal(await page.locator('[data-collection-feedback]').count(),0);await page.locator('.files-empty-state').waitFor();
 record('Collection malformed replies show a retryable error distinct from a verified empty folder');
 state.mode='paging';await reload();await more.waitFor();assert.equal(await page.locator('article.file-card').count(),1);await page.locator('#files-grid').screenshot({path:path.join(artifactDir,'collection-pagination.png'),animations:'disabled'});
 state.mode='paging-error';await more.click();await page.getByRole('alert').filter({hasText:'503'}).waitFor();assert.equal(await page.locator('article.file-card').count(),1);state.mode='paging';await retry.click();await page.waitForFunction(()=>fileCards.length===2);assert.equal(await page.evaluate(()=>findCard('collection-one').title),'Collection collection-one');assert.equal(await more.count(),0);
 record('Load more retains existing cards on failure, retries the same page and merges duplicate IDs without overwriting confirmed metadata');
 state.mode='denied';await reload();assert.equal(await page.locator('article.file-card').count(),0);await page.getByRole('alert').filter({hasText:'no longer have access'}).waitFor();state.mode='normal';await retry.click();await settle();await page.locator('[data-card-id="collection-current"]').waitFor();
 record('Access denial retires collection data and an explicit retry can recover current access');
 state.mode='normal';state.hold='old-project';await page.evaluate(()=>{window.FigmigFilesReact.restoreFilesNavigation({ ...window.FigmigFilesReact.getFilesNavigation(), route: 'project' });window.FigmigFilesReact.restoreFilesNavigation({ ...window.FigmigFilesReact.getFilesNavigation(), projectId: 'old-project' });void loadDocsForActiveRoute();});await page.waitForFunction(()=>filesRouteLoading);await page.evaluate(()=>{window.FigmigFilesReact.restoreFilesNavigation({ ...window.FigmigFilesReact.getFilesNavigation(), projectId: 'current-project' });return loadDocsForActiveRoute();});fixture.release();await page.waitForLoadState('networkidle');assert.deepEqual(await page.evaluate(()=>fileCards.map(row=>row.id)),['collection-current']);await page.locator('.project-detail-file-card[data-card-id="collection-current"]').waitFor();
 record('A delayed old project response cannot replace current project cards or revive a retired loading state');
 state.mode='fallback';await page.evaluate(()=>{window.FigmigFilesReact.restoreFilesNavigation({ ...window.FigmigFilesReact.getFilesNavigation(), route: 'recents' });window.FigmigFilesReact.restoreFilesNavigation({ ...window.FigmigFilesReact.getFilesNavigation(), projectId: null });window.FigmigFilesReact.restoreFilesNavigation({ ...window.FigmigFilesReact.getFilesNavigation(), tab: 'recently-viewed' });syncPageChrome();return loadDocsForActiveRoute();});await page.getByRole('status').filter({hasText:'global list is unavailable'}).waitFor();await page.locator('[data-card-id="collection-local"]').waitFor();assert.ok(state.queries.some(query=>query.includes('workspace=react-workspace')&&query.includes('recent=true')));state.mode='normal';await retry.click();await settle();assert.equal(await page.locator('[data-collection-feedback]').count(),0);
 record('A workspace fallback clearly labels incomplete recent results and Retry returns to the global route');
 state.mode='shared';await page.evaluate(()=>{window.FigmigFilesReact.restoreFilesNavigation({ ...window.FigmigFilesReact.getFilesNavigation(), tab: 'shared-files' });syncTabButtons();return loadDocsForActiveRoute();});await page.locator('[data-card-id="collection-shared"]').waitFor();await page.getByRole('status').filter({hasText:'available workspaces'}).waitFor();
 record('Shared compatibility discovery reads notification references and renders confirmed documents with a visible fallback status');
 state.enabled=false;
 await page.evaluate(()=>{
  const before=window.__collectionBefore,api=window.FigmigFilesReact;
  api.restoreFilesNavigation({...api.getFilesNavigation(),route:before.route,tab:before.tab,projectId:before.project,projectFilterId:before.projectFilter});
  api.selectCollectionFilter('organizations',before.org||'all-organizations');
  api.selectCollectionTag(before.tag);
  api.scheduleCollectionQuery(before.query);
  syncPageChrome();
 });
 // Search remains a debounced public command; do not load with the old query
 // or leave an outstanding query transition for the next workflow.
 await page.waitForFunction(()=>{const before=window.__collectionBefore;return activeOrgFilterId===before.org&&activeSearchQuery===before.query&&activeTagFilter===before.tag&&!filesRouteLoading;});
 await reload();await settle();
}
