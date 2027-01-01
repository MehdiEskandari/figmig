import { captureAccountFixture, restoreAccountFixture } from './files-react-account-fixture.mjs';
import assert from 'node:assert/strict';
import path from 'node:path';
export async function checkSelection({ page, artifactDir, record }) {
 const card = id => page.locator(`article[data-card-id="selection-${id}"]`), selected = () => page.locator('article.is-selected').evaluateAll(rows => rows.map(row => row.dataset.cardId.replace('selection-','')));
 await page.evaluate(() => {
  window.__selectionBefore = { cards: fileCards, sort: { ...filterState }, kind: activeFilesKindFilter, route: activePageRoute };
  const base = fileCards[0]; window.FigmigFilesReact.replaceCollectionCards(['d','b','a','c'].map(id => ({ ...base, id: `selection-${id}`, title: `Selection ${id.toUpperCase()}`, type: id === 'b' ? 'make' : 'design', yourRole: 'owner', tags: [] })));
  window.FigmigFilesReact.restoreFilesNavigation({ ...window.FigmigFilesReact.getFilesNavigation(), route: 'recents' });
  window.FigmigFilesReact.selectCollectionFilter('files', 'all-files');
  window.FigmigFilesReact.selectCollectionFilter('sort', 'alphabetical');
  window.FigmigFilesReact.selectCollectionFilter('order', 'ascending');
  window.FigmigFilesReact.setCollectionLoading(false); renderCards();
 });
 await card('a').click({ modifiers:['Meta'] }); await card('c').click({ modifiers:['Shift'] }); assert.deepEqual(await selected(),['a','b','c']); assert.equal(await page.locator('[data-bulk-count]').textContent(),'3 selected');
 await page.locator('#files-grid').screenshot({ path:path.join(artifactDir,'selection-sorted-range.png'), animations:'disabled' });
 await page.keyboard.press('Escape'); assert.deepEqual(await selected(),[]); await card('a').focus(); await page.keyboard.press('Tab'); assert.equal(await card('a').getByRole('button',{name:'Select file',exact:true}).evaluate(node=>node===document.activeElement),true); await page.keyboard.press('Space'); await card('c').getByRole('button',{name:'Select file',exact:true}).click({modifiers:['Shift']}); assert.deepEqual(await selected(),['a','b','c']);
 record('React card and checkbox selection use the displayed alphabetical range, keep a stable Shift anchor and expose the matching selected count');
 await page.keyboard.press('Escape');
 const reordered=page.waitForResponse(response=>response.url().endsWith('/v1/documents/reorder'));
 await page.evaluate(()=>{const from=document.querySelector('[data-card-id="selection-d"]'),to=document.querySelector('[data-card-id="selection-a"]'),transfer=new DataTransfer();from.dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer:transfer}));to.dispatchEvent(new DragEvent('dragover',{bubbles:true,dataTransfer:transfer}));to.dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer:transfer,clientX:to.getBoundingClientRect().left+2}));from.dispatchEvent(new DragEvent('dragend',{bubbles:true,dataTransfer:transfer}));});
 await reordered; await page.waitForFunction(()=>document.querySelector('article.file-card')?.dataset.cardId==='selection-d');
 await card('d').click({modifiers:['Meta']}); await card('b').click({modifiers:['Shift']}); assert.deepEqual(await selected(),['d','a','b']);
 await page.locator('#files-grid').screenshot({path:path.join(artifactDir,'selection-reordered-range.png'),animations:'disabled'});
 await page.keyboard.press('Escape'); await card('a').click({modifiers:['Meta']}); await card('c').click({modifiers:['Shift']});
 record('Shift selection follows the confirmed drag order instead of the raw array or the active alphabetical sort');


 await page.evaluate(()=>{window.FigmigFilesReact.setCollectionLoading(true);renderCards();}); assert.equal(await page.locator('.files-skeleton-card').count(),8); assert.equal(await page.locator('[data-bulk-count]').textContent(),'3 selected');
 await page.evaluate(()=>{window.FigmigFilesReact.setCollectionLoading(false);window.FigmigFilesReact.selectCollectionFilter('order','descending');renderCards();}); assert.deepEqual(await selected(),['c','b','a']);
 await page.evaluate(()=>{window.FigmigFilesReact.replaceCollectionCards(fileCards.filter(row=>row.id!=='selection-b'));renderCards();}); assert.deepEqual(await selected(),['c','a']);
 await page.evaluate(()=>{window.FigmigFilesReact.selectCollectionFilter('files','make');}); assert.equal(await page.locator('#files-bulk-action-bar').count(),0); await page.evaluate(()=>{window.FigmigFilesReact.selectCollectionFilter('files','all-files');});
 record('Same-scope refresh and sorting preserve selection; confirmed removal prunes only the missing file and changing a filter retires hidden selections');

 await card('a').focus(); await page.keyboard.press('Meta+a'); assert.deepEqual(await selected(),['d','c','a']); await page.keyboard.press('Escape');
 const search=page.locator('.search-field input[type="search"]'); await search.focus(); await page.keyboard.press('Meta+a'); assert.deepEqual(await selected(),[]);
 await page.evaluate(()=>{void showAppPromptModal('Keyboard fixture','text',{title:'Selection keyboard fixture',inputLabel:'Text',confirmLabel:'Save'});});
 const dialog=page.getByRole('dialog',{name:'Selection keyboard fixture'}); await dialog.waitFor(); await page.keyboard.press('Meta+a'); assert.deepEqual(await selected(),[]); await page.keyboard.press('Escape');
 await page.evaluate(()=>{window.__selectionScopeCards=fileCards;window.FigmigFilesReact.restoreFilesNavigation({ ...window.FigmigFilesReact.getFilesNavigation(), route: 'all-projects' });renderCards();}); await page.locator('.page-title').focus(); await page.keyboard.press('Meta+a'); assert.equal(await page.locator('#files-bulk-action-bar').count(),0);
 await page.evaluate(()=>{window.FigmigFilesReact.restoreFilesNavigation({ ...window.FigmigFilesReact.getFilesNavigation(), route: 'recents' });window.FigmigFilesReact.replaceCollectionCards(window.__selectionScopeCards);renderCards();});
 record('The React keyboard owner selects visible files while preserving native text selection and leaving dialogs and project-folder screens untouched');

 await page.evaluate(()=>{window.FigmigFilesReact.restoreFilesNavigation({ ...window.FigmigFilesReact.getFilesNavigation(), route: 'trash' });window.FigmigFilesReact.restoreFilesNavigation({ ...window.FigmigFilesReact.getFilesNavigation(), trashTab: 'files' });window.FigmigFilesReact.replaceCollectionCards(fileCards.map(row=>({...row,isTrashed:true})));renderCards();}); await card('a').click({modifiers:['Meta']});
 await page.keyboard.down('Meta'); await page.locator('[data-bulk-action="purge"]').waitFor(); await page.evaluate(()=>window.dispatchEvent(new Event('blur'))); assert.equal(await page.locator('[data-bulk-action="purge"]').count(),0); await page.keyboard.up('Meta');
 await page.evaluate(()=>{window.FigmigFilesReact.restoreFilesNavigation({ ...window.FigmigFilesReact.getFilesNavigation(), route: 'recents' });window.FigmigFilesReact.replaceCollectionCards(fileCards.map(row=>({...row,isTrashed:false})));renderCards();}); assert.deepEqual(await selected(),[]);
 await card('a').click({modifiers:['Meta']}); const accountFixture = await captureAccountFixture(page);
 await page.evaluate(() => saveAccounts([{ user_id: 'selection-replacement', active: true, access_token: 'selection-replacement', expires_at: Date.now() + 3600000 }]));
 await page.waitForFunction(() => document.querySelectorAll('article.file-card').length === 0); assert.deepEqual(await selected(),[]);
 await restoreAccountFixture(page, accountFixture); await page.evaluate(() => renderCards());
 record('Trash purge visibility follows the live modifier and clears on window blur; route and account replacements clear selection and its anchor');

 await card('a').focus(); await page.keyboard.press('Shift+F10'); await page.locator('#files-context-menu').waitFor({state:'visible'}); await page.keyboard.press('Escape'); assert.equal(await card('a').evaluate(node=>node===document.activeElement),true);
 await card('a').getByRole('button',{name:'More actions'}).focus(); await page.keyboard.press('Enter'); await page.locator('#files-context-menu').waitFor({state:'visible'}); await page.keyboard.press('Escape'); assert.equal(await card('a').getByRole('button',{name:'More actions'}).evaluate(node=>node===document.activeElement),true);
 assert.deepEqual(await selected(),[]);
 await page.evaluate(()=>{window.FigmigFilesReact.selectCollectionFilter('sort','alphabetical');window.FigmigFilesReact.selectCollectionFilter('order','descending');window.FigmigFilesReact.restoreFilesNavigation({ ...window.FigmigFilesReact.getFilesNavigation(), route: 'project' });window.FigmigFilesReact.restoreFilesNavigation({ ...window.FigmigFilesReact.getFilesNavigation(), projectId: 'react-project' });window.FigmigFilesReact.replaceCollectionCards(fileCards);renderCards();}); const projectCard=page.locator('.project-detail-file-card[data-card-id="selection-a"]'); await projectCard.click({modifiers:['Meta']}); await page.locator('.project-detail-file-card[data-card-id="selection-d"]').click({modifiers:['Shift']}); assert.equal(await page.locator('.project-detail-file-card.is-selected').count(),3);
 record('Card menus and keyboard context actions stay separate from selection, restore their opener and share the same selection owner with project-detail cards');
 await page.evaluate(()=>{
  const before=window.__selectionBefore;
  window.FigmigFilesReact.restoreFilesNavigation({ ...window.FigmigFilesReact.getFilesNavigation(), route:'recents',projectId:null });
  for(const key of ['sort','order']) {
   const menu=window.FigmigFilesReact.collectionFilterMenu('sort');
   const option=menu.groups.find(group=>group.key===key)?.options.find(option=>option.label===before.sort[key]);
   if(!option)throw new Error(`Missing saved ${key} fixture option`);
   window.FigmigFilesReact.selectCollectionFilter(key,option.value);
  }
  window.FigmigFilesReact.selectCollectionFilter('files',before.kind);
  window.FigmigFilesReact.restoreFilesNavigation({ ...window.FigmigFilesReact.getFilesNavigation(), route:before.route });
  window.FigmigFilesReact.replaceCollectionCards(before.cards);window.FigmigFilesReact.clearFileSelection(false);syncPageChrome();renderCards();
 });
 const sourceURL=page.url(), viewed=[];
 await page.route('**/v1/documents/react-card-a/viewed',route=>{viewed.push(route.request().method());return route.fulfill({status:204,body:''});});
 await page.route('**/design/**',route=>route.fulfill({contentType:'text/html',body:'<title>Selection fixture editor destination</title>'}));
 for(const keyboard of [false,true]) {
  const target=page.locator('article.file-card[data-card-id="react-card-a"]');
  const requested=page.waitForRequest('**/v1/documents/react-card-a/viewed');
  if(keyboard){await target.focus();await page.keyboard.press('Enter');}else await target.click();
  await requested; await page.waitForURL('**/design/?doc=react-card-a');
  await page.goto(sourceURL); await page.waitForFunction(()=>!filesRouteLoading&&!!findCard('react-card-a'));
 }
 assert.deepEqual(viewed,['POST','POST']); await page.unroute('**/v1/documents/react-card-a/viewed'); await page.unroute('**/design/**');
 record('Plain card activation and Enter preserve the viewed API call and navigate once to the matching editor document route');

}
