import assert from 'node:assert/strict';
import path from 'node:path';
export function createProjectCollectionFixture(){
 const state={enabled:false,mode:'normal',hold:false,held:[],requests:[]};
 return{state,release(){state.hold=false;state.held.splice(0).forEach(done=>done());},async response(url,method){
  if(!state.enabled||method!=='GET'||!/^\/v1\/workspaces\/[^/]+\/projects$/.test(url.pathname))return null;
  const workspace=url.pathname.split('/')[3],archive=url.searchParams.has('include_archived'),mode=state.mode;state.requests.push(url.pathname+url.search);
  if(state.hold)await new Promise(done=>state.held.push(done));
  if(mode==='malformed')return{data:{projects:'invalid'}};
  if(mode==='denied')return{status:403,data:{}};
  if(mode==='fail'||mode==='archive-fail'&&archive)return{status:503,data:{}};
  if(mode==='empty'||mode==='archive-only'&&!archive)return{data:{projects:[]}};
  const row={id:archive?'read-archive':'read-live',workspace_id:workspace,name:archive?'Archived collection project':'Current collection project',archived:archive,archived_at:archive?'2026-09-01T00:00:00Z':null};return{data:{projects:archive?[row,{...row,id:'read-archive-extra',name:'Another archived project'}]:[row]}};
 }};
}
export async function checkProjectCollection({page,fixture,artifactDir,record}){
 const {state}=fixture;await page.evaluate(()=>refreshProjectsForActiveWorkspace());state.enabled=true;
 const refresh=()=>page.evaluate(()=>refreshProjectsForActiveWorkspace());
 const grid=page.locator('#files-grid'),activeError=page.locator('[data-project-collection-feedback="active"]'),archiveError=page.locator('[data-project-collection-feedback="archive"]');
 await page.evaluate(()=>{window.__projectCollectionBefore={workspace:apiWorkspaceId,route:activePageRoute};window.FigmigFilesReact.restoreFilesNavigation({ ...window.FigmigFilesReact.getFilesNavigation(), route: 'all-projects' });window.FigmigFilesReact.resetProjectArchive();syncPageChrome();});
 state.mode='archive-only';await refresh();await page.locator('[data-archived-toggle]').waitFor();assert.equal(await page.locator('[data-project-tile-id]').count(),0);state.hold=true;await page.locator('[data-archived-toggle]').click();await archiveError.getByRole('status').waitFor();assert.equal(await grid.getByText('No archived projects.',{exact:true}).count(),0);fixture.release();await page.locator('[data-project-tile-id="read-archive"]').waitFor();
 record('Archive is reachable when no active projects exist and reports loading before publishing confirmed archive records');
 await page.evaluate(()=>window.FigmigFilesReact.resetProjectArchive());state.mode='archive-fail';await page.evaluate(()=>loadArchivedProjectsForActiveWorkspace());await archiveError.getByRole('alert').waitFor();assert.equal(await page.locator('[data-project-tile-id="read-archive"]').count(),1);
 await page.locator('.all-projects-archived').screenshot({path:path.join(artifactDir,'project-archive-read-error.png'),animations:'disabled'});
 const archiveBounds=await page.locator('.all-projects-archived-grid').boundingBox(),feedbackBounds=await archiveError.boundingBox();assert.ok(feedbackBounds.width>archiveBounds.width*.85,'archive feedback spans its collection instead of a preview tile');
 const first=await page.locator('[data-project-tile-id="read-archive"]').boundingBox(),second=await page.locator('[data-project-tile-id="read-archive-extra"]').boundingBox();assert.ok(second.x>=first.x+first.width || first.x>=second.x+second.width,'desktop archive cards do not overlap regardless of sort order');
 const viewport=page.viewportSize();await page.setViewportSize({width:400,height:800});const narrowFirst=await page.locator('[data-project-tile-id="read-archive"]').boundingBox(),narrowSecond=await page.locator('[data-project-tile-id="read-archive-extra"]').boundingBox();assert.ok(narrowSecond.y>=narrowFirst.y+narrowFirst.height || narrowFirst.y>=narrowSecond.y+narrowSecond.height,'narrow archive cards stack regardless of sort order');assert.ok(await page.locator('.all-projects-archived-grid').evaluate(node=>node.scrollWidth<=node.clientWidth+1));await page.locator('.all-projects-archived').screenshot({path:path.join(artifactDir,'project-archive-read-error-narrow.png'),animations:'disabled'});await page.setViewportSize(viewport);
 record('Archive feedback spans the project collection; multiple cards do not overlap and narrow layouts stack without horizontal overflow');
state.mode='archive-only';await page.locator('[data-project-collection-retry="archive"]').click();await page.waitForFunction(()=>archivedSectionHasBeenFetched && !document.querySelector('[data-project-collection-feedback="archive"]'));
 record('Archive failure keeps confirmed records, shows an explicit error and retries independently');
 state.mode='denied';await refresh();await activeError.getByRole('alert').filter({hasText:'permission'}).waitFor();assert.equal(await page.locator('[data-project-tile-id]').count(),0);assert.equal(await grid.getByText('No active projects in this workspace.',{exact:true}).count(),0);
 await grid.screenshot({path:path.join(artifactDir,'project-active-read-error.png'),animations:'disabled'});state.mode='empty';await page.locator('[data-project-collection-retry="active"]').click();await page.waitForFunction(()=>!document.querySelector('[data-project-collection-retry="active"]'));await grid.getByText('No active projects in this workspace.',{exact:true}).waitFor();
 record('Permission denial removes private project rows while a successful empty retry clears the error');
 state.mode='malformed';await refresh();await activeError.getByRole('alert').filter({hasText:'could not be verified'}).waitFor();assert.equal(await grid.getByText('No active projects in this workspace.',{exact:true}).count(),0);state.mode='normal';await page.locator('[data-project-collection-retry="active"]').click();await page.locator('[data-project-tile-id="read-live"]').waitFor();
 record('Malformed project responses never become a fabricated empty list and the visible retry restores canonical records');
 state.hold=true;await page.evaluate(()=>{void refreshProjectsForActiveWorkspace();});await activeError.getByRole('status').waitFor();await page.evaluate(()=>{window.FigmigFilesReact.syncProjectCollection();window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: 'replacement-workspace' });renderCards();});assert.equal(await page.locator('[data-project-tile-id]').count(),0);fixture.release();await page.waitForLoadState('networkidle');assert.equal(await page.evaluate(()=>apiProjects.length),0);
 record('Changing workspace retires visible project records and rejects a delayed response from the prior workspace');
 state.enabled=false;await page.evaluate(async()=>{window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: window.__projectCollectionBefore.workspace });window.FigmigFilesReact.restoreFilesNavigation({ ...window.FigmigFilesReact.getFilesNavigation(), route: window.__projectCollectionBefore.route });syncWorkspaceRow();await refreshProjectsForActiveWorkspace();await loadDocsForActiveRoute();renderCards();});
}
