import assert from 'node:assert/strict';
import path from 'node:path';
export function createCreationFixture(){
 const state={enabled:false,hold:'',fail:'',invalid:false,pending:new Set(),list:false,serial:0,rows:['a','b','c'].map((id,index)=>({id:`order-${id}`,workspace_id:'react-workspace',project_id:null,name:`Ordered ${id}`,your_role:id==='c'?'viewer':'owner',tags:[],updated_at:`2026-09-${22-index}T00:00:00Z`,created_at:`2026-09-${22-index}T00:00:00Z`}))},requests=[];
 return{state,requests,release(){for(const done of state.pending)done();state.pending.clear();state.hold='';},async response(url,method,body){
  if(!state.enabled)return null;
  const key=url.pathname==='/api/convert'?'convert':url.pathname==='/v1/documents/import'?'import':url.pathname==='/v1/auth/job-assets/claim'?'claim':url.pathname==='/v1/documents/reorder'?'reorder':url.pathname==='/v1/documents'?(method==='POST'?'create':state.list?'list':''):'';
  if(!key)return null;const fail=state.fail===key;if(fail)state.fail='';requests.push({key,body,method});if(state.hold===key)await new Promise(done=>state.pending.add(done));
  if(fail)return{status:503,data:{message:'Creation fixture failure'}};
  if(key==='convert'){const job='b'.repeat(32);return{status:201,data:{jobId:job,manifestUrl:state.invalid?'javascript:alert(1)':`${url.origin}/jobs/${job}/manifest.json`,thumbnailUrl:`${url.origin}/jobs/${job}/assets/thumbnail.png`}};}
  if(key==='claim')return{status:204,data:null};
  if(key==='list')return{data:{documents:state.rows,next_offset:null}};
  if(key==='reorder'){const rank=new Map(body.orders.map(row=>[row.document_id,row.sort_order]));state.rows.sort((a,b)=>rank.get(b.id)-rank.get(a.id));return{status:204,data:null};}
  return{status:201,data:{id:`created-${++state.serial}`,name:body.name,workspace_id:body.workspace_id,project_id:null,...(body.manifest_url?{manifest_url:body.manifest_url}:{})}};
 }};
}
export async function checkCreation({page,fixture,artifactDir,record}){
 fixture.state.enabled=true;const originalURL=page.url(),calls=key=>fixture.requests.filter(row=>row.key===key),upload=()=>page.locator('.toolbar-actions input[type="file"]').setInputFiles({name:'Migration.fig',mimeType:'application/octet-stream',buffer:Buffer.from('local intercepted converter fixture')}),importButton=page.locator('button[aria-label="Import"]'),design=page.locator('[data-new-design-file]');
 const restore=async()=>{await page.goto(originalURL);await page.waitForFunction(()=>!filesRouteLoading&&document.querySelectorAll('article.file-card').length===3);await page.evaluate(()=>setPageRoute('recents'));await page.waitForFunction(()=>!filesRouteLoading);};
 await page.route('**/design/**',route=>route.fulfill({contentType:'text/html',body:'<title>Intercepted editor destination</title>'}));
 fixture.state.hold='create';let requested=page.waitForRequest(req=>req.method()==='POST'&&new URL(req.url()).pathname==='/v1/documents');await design.click();await requested;
 assert.equal(await design.isDisabled(),true);await page.evaluate(()=>{void handleNewDesignFileClick();});assert.equal(calls('create').length,1);
 await page.locator('[data-sidebar-route="drafts"]').click();fixture.release();await page.waitForLoadState('networkidle');assert.match(new URL(page.url()).pathname,/files/);assert.equal(await design.isDisabled(),false);
 await design.click();await page.waitForURL('**/design/?doc=created-*');assert.equal(calls('create').at(-1).body.draft,true);await restore();
 record('New Design serializes requests, disables repeated submission, fences navigation after route replacement and reaches the editor only for a canonical draft');

 fixture.state.hold='convert';requested=page.waitForRequest('**/api/convert');await upload();await requested;await page.waitForFunction(()=>document.querySelector('#files-toast')?.textContent.includes('Processing'));
 assert.equal(await importButton.isDisabled(),true);assert.equal(await design.isDisabled(),true);await page.locator('#files-toast').screenshot({path:path.join(artifactDir,'import-processing.png'),animations:'disabled'});
 const beforeClaims=calls('claim').length;await page.getByRole('button',{name:'Cancel import',exact:true}).click();assert.equal(await importButton.isDisabled(),false);fixture.release();await page.waitForLoadState('networkidle');assert.equal(calls('claim').length,beforeClaims);
 fixture.state.invalid=true;await upload();await page.waitForFunction(()=>document.querySelector('#files-toast')?.textContent.includes('does not belong'));assert.equal(calls('claim').length,beforeClaims);fixture.state.invalid=false;
 record('React import progress separates upload from processing, exposes cancellation, blocks competing creation and rejects assets outside the converter job before claiming them');

 fixture.state.hold='claim';requested=page.waitForRequest('**/v1/auth/job-assets/claim');await upload();await requested;await page.waitForFunction(()=>document.querySelector('#files-toast')?.textContent.includes('Finalizing'));
 await page.locator('#files-toast').screenshot({path:path.join(artifactDir,'import-finalizing.png'),animations:'disabled'});const beforeImports=calls('import').length;await page.getByRole('button',{name:'Cancel import',exact:true}).click();fixture.release();await page.waitForLoadState('networkidle');assert.equal(calls('import').length,beforeImports);assert.match(new URL(page.url()).pathname,/files/);
 fixture.state.fail='claim';await upload();await page.waitForFunction(()=>document.querySelector('#files-toast')?.textContent.includes('Could not claim'));assert.equal(calls('import').length,beforeImports);
 await upload();await page.waitForURL('**/design/?doc=created-*');assert.equal(calls('import').length,beforeImports+1);assert.equal(calls('import').at(-1).body.draft,true);assert.equal(calls('import').at(-1).body.name,'Migration');await restore();
 record('Import claim cancellation and failure prevent document creation; a retry completes the claim/session/draft sequence and follows the canonical editor URL');

 fixture.state.hold='import';requested=page.waitForRequest('**/v1/documents/import');await upload();await requested;
 await page.locator('[data-sidebar-route="drafts"]').click();assert.equal(await importButton.isDisabled(),false);fixture.release();await page.waitForLoadState('networkidle');assert.match(new URL(page.url()).pathname,/files/);assert.equal(await page.getByRole('button',{name:'Cancel import',exact:true}).count(),0);
 record('Navigation during import finalization aborts the owned write and prevents a delayed success from leaving the replacement route');

 fixture.state.list=true;await page.evaluate(async()=>{setPageRoute('recents');await loadDocsForActiveRoute();});await page.locator('[data-card-id="order-a"]').waitFor();
 const drag=async(source,target)=>page.evaluate(({source,target})=>{const from=document.querySelector(`[data-card-id="${source}"]`),to=document.querySelector(`[data-card-id="${target}"]`),transfer=new DataTransfer();from.dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer:transfer}));to.dispatchEvent(new DragEvent('dragover',{bubbles:true,dataTransfer:transfer}));to.dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer:transfer,clientX:to.getBoundingClientRect().right-2}));from.dispatchEvent(new DragEvent('dragend',{bubbles:true,dataTransfer:transfer}));},{source,target});
 const ids=()=>page.locator('article.file-card').evaluateAll(nodes=>nodes.map(node=>node.dataset.cardId));
 fixture.state.hold='reorder';fixture.state.fail='reorder';requested=page.waitForRequest('**/v1/documents/reorder');await drag('order-a','order-b');await requested;assert.deepEqual(await ids(),['order-a','order-b','order-c']);
 await page.evaluate(()=>{findCard('order-c').title='Concurrent title';renderCards();});fixture.release();await page.waitForFunction(()=>document.querySelector('#files-toast')?.textContent==="Couldn't save order");assert.equal(await page.evaluate(()=>findCard('order-c').title),'Concurrent title');assert.deepEqual(await ids(),['order-a','order-b','order-c']);
 await page.locator('[data-card-id="order-a"]').focus();requested=page.waitForResponse('**/v1/documents/reorder');await drag('order-a','order-b');await requested;await page.waitForFunction(()=>document.querySelector('article.file-card')?.dataset.cardId==='order-b');assert.deepEqual(await ids(),['order-b','order-a','order-c']);assert.equal(await page.locator('[data-card-id="order-a"]').evaluate(node=>node===document.activeElement),true);assert.equal(await page.locator('[data-card-id="order-c"]').getAttribute('draggable'),'false');
 await page.evaluate(()=>loadDocsForActiveRoute());await page.waitForFunction(()=>!filesRouteLoading);assert.deepEqual(await ids(),['order-b','order-a','order-c']);
 record('React drag events use shared file locks, retain confirmed order and concurrent metadata on failure, then display the exact server-confirmed order after retry');

 await page.evaluate(()=>{window.FigmigFilesReact.replaceFilesWorkspaces([...apiWorkspaces, {id:'view-only-workspace',name:'Other',your_role:'viewer'}]);findCard('order-c').workspaceId='view-only-workspace';renderCards();});assert.equal(await page.locator('[data-card-id="order-a"]').getAttribute('draggable'),'false');const orders=calls('reorder').length;await drag('order-a','order-b');assert.equal(calls('reorder').length,orders);
 await page.evaluate(()=>{findCard('order-c').workspaceId=apiWorkspaceId;renderCards();});fixture.state.hold='reorder';requested=page.waitForRequest('**/v1/documents/reorder');await drag('order-b','order-a');await requested;await page.locator('[data-sidebar-route="drafts"]').click();fixture.release();await page.waitForLoadState('networkidle');assert.equal(await page.locator('.file-card.dragging,.file-card.is-drag-target').count(),0);
 record('Reorder requires edit access to every affected workspace; route changes retire drag state and fence a pending order response');
 fixture.state.enabled=false;await page.unroute('**/design/**');await page.evaluate(()=>{window.FigmigFilesReact.replaceFilesWorkspaces(apiWorkspaces.filter(row=>row.id!=='view-only-workspace'));setPageRoute('recents');});await page.waitForFunction(()=>!filesRouteLoading&&!!findCard('react-card-a'));
}
