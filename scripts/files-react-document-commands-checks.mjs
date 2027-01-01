import assert from 'node:assert/strict';
import path from 'node:path';
export function createDocumentCommandsFixture() {
  const initial = () => ['a','b','c'].map(id=>({id:`command-${id}`,workspace_id:'react-workspace',name:`Command file ${id}`,project_id:'react-project',your_role:id==='c'?'viewer':'owner',tags:['keep'],updated_at:'2026-09-20T00:00:00Z',deleted_at:null}));
  const state={enabled:false,rows:initial(),hold:'',fail:'',failStatus:503,partial:false,pending:new Set()},requests=[];
  return {state,requests,reset(){state.rows=initial();},release(){for(const resolve of state.pending)resolve();state.pending.clear();state.hold='';},
    async response(url,method,body) {
      if(!state.enabled)return null;
      const list=url.pathname==='/v1/documents'&&method==='GET',match=/^\/v1\/documents\/(command-[a-z-]+)(?:\/(duplicate|restore))?$/.exec(url.pathname),bulk=/^\/v1\/documents\/(bulk-(?:trash|restore|move|purge))$/.exec(url.pathname),empty=url.pathname==='/v1/workspaces/react-workspace/trash/empty';
      if(!list&&!match&&!bulk&&!empty)return null;
      const key=list?'list':bulk?bulk[1]:empty?'empty-trash':match[2]|| (method==='PATCH'?'rename':url.searchParams.has('purge')?'purge':'trash');
      const snapshot=list?structuredClone(state.rows.filter(row=>url.searchParams.has('trash')?row.deleted_at:!row.deleted_at)):null,fail=state.fail===key,failStatus=state.failStatus;if(fail){state.fail='';state.failStatus=503;}
      requests.push({key,method,body,id:match?.[1]});if(state.hold===key)await new Promise(resolve=>state.pending.add(resolve));
      if(fail)return{status:failStatus,data:{message:'Document command fixture failure'}};
      if(list)return{data:{documents:snapshot,next_offset:null}};
      const row=state.rows.find(row=>row.id===match?.[1]);
      if(key==='rename'){row.name=body.name;return{data:{...row,tags:[]}};}
      if(key==='duplicate'){const copy={...row,id:'command-copy',name:`Copy of ${row.name}`,your_role:'owner',deleted_at:null,tags:[]};state.rows.push(copy);return{data:copy};}
      if(key==='restore'){row.deleted_at=null;return{data:row};}
      if(key==='trash'){row.deleted_at='2026-09-24T00:00:00Z';return{status:204,data:null};}
      if(key==='purge'){state.rows=state.rows.filter(value=>value!==row);return{status:204,data:null};}
      if(key==='empty-trash'){const previous=state.rows.length;state.rows=state.rows.filter(row=>!(row.deleted_at&&row.your_role==='owner'));return{data:{purged:previous-state.rows.length}};}
      const ids=body.document_ids;
      if(key==='bulk-purge') {const deleted=state.partial?ids.slice(0,1):ids;state.partial=false;state.rows=state.rows.filter(row=>!deleted.includes(row.id));return{data:{purged_count:deleted.length,skipped_count:ids.length-deleted.length}};}
      for(const row of state.rows)if(ids.includes(row.id)){if(key==='bulk-move')row.project_id=body.project_id;else row.deleted_at=key==='bulk-trash'?'2026-09-24T00:00:00Z':null;}
      return{data:key==='bulk-move'?{moved_count:ids.length}:{[key==='bulk-trash'?'trashed_count':'restored_count']:ids.length,skipped_count:0}};
    },
  };
}
export async function checkDocumentCommands({page,fixture,artifactDir,record}) {
  fixture.state.enabled=true;
  const card=id=>page.locator(`article.file-card[data-card-id="command-${id}"]`),calls=key=>fixture.requests.filter(row=>row.key===key);
  const menu=async(action,id='a')=>{await card(id).click({button:'right'});await page.locator(`[data-menu-action="${action}"]`).click();};
  const load=async(route='recents')=>{await page.evaluate(async route=>{setPageRoute(route);await loadDocsForActiveRoute();},route);await page.waitForFunction(()=>!filesRouteLoading);};
  const select=async(ids)=>page.evaluate(ids=>{window.FigmigFilesReact.replaceFileSelection(ids.map(id=>`command-${id}`));},ids);
  await load();await card('a').waitFor();await menu('delete');await page.keyboard.press('Escape');assert.equal(calls('trash').length,0);
  fixture.state.hold='trash';fixture.state.fail='trash';await menu('delete');await page.locator('.files-app-dialog-modal').screenshot({path:path.join(artifactDir,'file-trash-confirm.png'),animations:'disabled'});
  const requested=page.waitForRequest(req=>req.method()==='DELETE'&&req.url().endsWith('/documents/command-a'));await page.locator('[data-app-dialog-confirm]').click();await requested;
  assert.equal(await card('a').getAttribute('aria-busy'),'true');assert.equal(await card('a').count(),1);
  await page.evaluate(async()=>{await window.FigmigFilesReact.runFileMetadata('rename','command-b','Concurrent confirmed name');await duplicateCard('command-a');});assert.equal(calls('duplicate').length,0);
  await card('a').screenshot({path:path.join(artifactDir,'file-trash-pending.png'),animations:'disabled'});
  fixture.release();await page.waitForFunction(()=>document.querySelector('#files-toast')?.textContent==='Document command fixture failure');assert.equal(await card('a').count(),1);assert.equal(await page.evaluate(()=>findCard('command-b').title),'Concurrent confirmed name');
  record('Single-file trash confirms, exposes shared busy state and retains confirmed records and another file’s successful rename after rejection');

  await menu('delete');await page.locator('[data-app-dialog-confirm]').click();await card('a').waitFor({state:'hidden'});await load('trash');await card('a').waitFor();fixture.state.fail='restore';await menu('restore');await page.waitForFunction(()=>document.querySelector('#files-toast')?.textContent==='Document command fixture failure');assert.equal(await card('a').count(),1);
  await menu('restore');await card('a').waitFor({state:'hidden'});await load();await card('a').waitFor();fixture.state.fail='duplicate';fixture.state.failStatus=402;await menu('duplicate');await page.locator('#files-upgrade-modal-layer').waitFor({state:'visible'});await page.keyboard.press('Escape');await menu('duplicate');await card('copy').waitFor();assert.equal(await page.evaluate(()=>findCard('command-copy').projectId),'react-project');assert.equal(await card('copy').evaluate(node=>node===document.activeElement),true);
  record('Confirmed trash and restore update the active collection only after success; duplicate preserves quota upgrade handoff, canonical ID and source project');

  fixture.reset();fixture.state.rows.forEach(row=>row.deleted_at='2026-09-24T00:00:00Z');await load('trash');await select(['a','b']);fixture.state.partial=true;
  await page.keyboard.down('Meta');await page.locator('[data-bulk-action="purge"]').click();await page.keyboard.up('Meta');await page.locator('[data-app-dialog-confirm]').click();await card('a').waitFor({state:'hidden'});await page.waitForFunction(()=>!filesRouteLoading);
  assert.equal(await card('b').count(),1);assert.equal(await card('c').count(),1);assert.deepEqual(await page.evaluate(()=>window.FigmigFilesReact.selectedFileIds()),['command-b']);assert.equal(await page.locator('#files-toast').textContent(),'Permanently deleted 1 file (1 skipped)');
  record('A partial bulk purge reloads the confirmed Trash list and keeps skipped and shared files visible instead of removing every selected ID');

  await page.evaluate(()=>clearCardSelection());await page.evaluate(()=>{void emptyTrashFromToolbar();});assert.match(await page.locator('.files-app-dialog-modal').textContent(),/files you own/);await page.locator('.files-app-dialog-modal').screenshot({path:path.join(artifactDir,'empty-trash-owned-confirm.png'),animations:'disabled'});
  await page.locator('[data-app-dialog-confirm]').click();await card('b').waitFor({state:'hidden'});await page.waitForFunction(()=>!filesRouteLoading);assert.equal(await card('c').count(),1);assert.equal(calls('empty-trash').length,1);
  record('Empty Trash explicitly confirms deletion of owned files and revalidates the server list without removing another owner’s shared file');

  fixture.reset();await load();await select(['a','b']);await page.locator('[data-bulk-action="trash"]').click();const before=calls('bulk-trash').length;
  await page.evaluate(()=>{setPageRoute('drafts');});await page.locator('.files-bulk-confirm-modal').waitFor({state:'hidden'});assert.equal(calls('bulk-trash').length,before);assert.equal(await page.locator('.files-app').evaluate(node=>node.inert),false);
  await load();await select(['a','b']);fixture.state.hold='bulk-trash';await page.locator('[data-bulk-action="trash"]').click();const bulkRequested=page.waitForRequest(req=>req.url().endsWith('/bulk-trash'));await page.locator('[data-bulk-trash-confirm]').click();await bulkRequested;
  assert.equal(await page.locator('[data-bulk-action="trash"]').isDisabled(),true);await page.evaluate(()=>{findCard('command-a').yourRole='viewer';renderCards();});fixture.release();await page.waitForLoadState('networkidle');assert.equal(await card('a').count(),1);assert.equal(await card('b').count(),1);
  record('Bulk confirmation is cancelled on navigation; an in-flight batch disables repeat submission and cannot publish after captured permissions change');

  fixture.state.enabled=false;await page.evaluate(()=>{clearCardSelection();setPageRoute('recents');});await page.waitForFunction(()=>!filesRouteLoading&&document.querySelectorAll('article.file-card').length===3);
}
