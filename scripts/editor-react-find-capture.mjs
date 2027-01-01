import assert from 'node:assert/strict';
export function createSidebarFindFixture() {
  const rect=(id,pageId,name,x,y,type='RECTANGLE')=>({id,parentId:pageId,pageId,type,kind:type,name,x,y,width:180,height:100,localWidth:180,localHeight:100,visible:true,opacity:1,localTransform:{m00:1,m01:0,m02:x,m10:0,m11:1,m12:y},absoluteTransform:{m00:1,m01:0,m02:x,m10:0,m11:1,m12:y},fills:[{type:'SOLID',opacity:1,color:'rgba(72, 112, 204, 1)'}]});
  const nodes=[rect('find-frame','find-main','Find Frame',40,40,'FRAME'),{...rect('find-text-id','find-main','Find Label',40,180,'TEXT'),width:280,height:28,localWidth:280,localHeight:28,text:'needle-only phrase',fontFamily:'Arial',fontStyle:'Regular',fontSize:20,fontWeight:400,lineHeight:28,textAutoResize:'WIDTH_AND_HEIGHT',textAlignHorizontal:'LEFT',textAlignVertical:'TOP'},rect('find-vector','find-main','Vector sample',40,250,'VECTOR'),rect('destination-frame','find-destination','Destination content',50,50,'FRAME'),rect('elsewhere-text','find-other','Find Elsewhere',50,50)];
  nodes[2].vectorPaths=[{svgPath:'M0 0 L180 50 L0 100 Z',windingRule:'NONZERO'}];
  const pages=[['find-main','Find Main'],['find-destination','Find Destination'],['find-other','Other']].map(([id,name])=>({id,name,nodeCount:nodes.filter(node=>node.pageId===id).length,bounds:{x:0,y:0,w:600,h:430},topLevelIds:nodes.filter(node=>node.pageId===id).map(node=>node.id)}));
  return {schemaVersion:1,sourceFile:'Sidebar Find migration fixture',meta:{file_name:'Sidebar Find migration fixture'},pages,nodes,tree:null,imageMap:{},fontFaceCss:'',installedFontFamilies:['Arial'],embeddedFontFamilies:[]};
}
export async function captureSidebarFind({page,checks,shot}) {
  const panel=page.locator('#sidebar-search-panel'),input=page.locator('#sidebar-canvas-search-input'),results=page.locator('#sidebar-search-results');
  const open=async()=>{await page.locator('#pages-find-button').click();await panel.waitFor();await page.waitForFunction(()=>document.activeElement?.id==='sidebar-canvas-search-input');};
  await open();await shot('find-empty');
  await input.fill('Find');assert.equal(await results.locator('[data-search-page-id]').count(),2);assert.equal(await results.locator('[data-search-layer-id]').count(),3);assert.equal(await results.locator('[data-search-layer-id="elsewhere-text"]').count(),0);
  await shot('find-mixed-results');await input.press('ArrowUp');await shot('find-wrapped-active');
  await input.fill('needle-only');assert.equal(await results.locator('[data-search-layer-id="find-text-id"]').count(),1);await shot('find-text-match');
  await input.fill('Arial');assert.equal(await results.locator('[data-search-layer-id="find-text-id"]').count(),1);await shot('find-font-match');
  await input.fill('find-text-id');assert.equal(await results.locator('[data-search-layer-id="find-text-id"]').count(),1);await shot('find-id-match');
  await input.fill('no-fixture-match');await shot('find-no-results');await input.press('Enter');assert.equal(await input.inputValue(),'no-fixture-match\n');await shot('find-native-newline');
  await input.fill('Find');await panel.locator('[data-action="open-search-settings"]').click();await shot('find-settings-hint');
  await input.fill('needle-only');await input.press('Enter');await panel.waitFor({state:'hidden'});await page.waitForFunction(()=>document.querySelector('.layer-row[data-node-id="find-text-id"]')?.getAttribute('aria-selected')==='true');await shot('find-layer-selected');
  await open();assert.equal(await input.inputValue(),'needle-only');await shot('find-retained-query');
  await input.fill('Find Destination');await results.locator('[data-search-page-id="find-destination"]').click();await panel.waitFor({state:'hidden'});await page.waitForFunction(()=>document.querySelector('[data-page-id="find-destination"]')?.getAttribute('aria-current')==='page');await shot('find-page-selected');
  await open();await panel.locator('[data-action="close-sidebar-find"]').click();await panel.waitFor({state:'hidden'});await page.waitForFunction(()=>document.activeElement?.id==='pages-find-button');await shot('find-closed-focus');
  await page.keyboard.press(process.platform==='darwin'?'Meta+f':'Control+f');await panel.waitFor();assert.equal(await input.inputValue(),'');await input.press('Escape');await panel.waitFor({state:'hidden'});
  checks.push('Find native fixture: real Pages/keyboard entry, mixed page/current-page results, wrapped selection, text/font/id matching, no-result textarea newline, settings hint, selection/page commands, retained query and close focus');
}
