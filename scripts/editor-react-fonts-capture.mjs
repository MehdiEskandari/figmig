import assert from 'node:assert/strict';
export function createMissingFontsFixture() {
  const entries = [
    ['missing-sans-regular', 'Fixture Missing Sans', 'Regular', 'Missing regular text'],
    ['missing-sans-bold', 'Fixture Missing Sans', 'Bold', 'Missing bold text'],
    ['missing-serif-regular', 'Fixture Missing Serif', 'Regular', 'Another missing family'],
    ['available-arial', 'Arial', 'Regular', 'Available Arial text'],
  ];
  const nodes = entries.map(([id, fontFamily, fontStyle, text], index) => {
    const x = 40, y = 60 + index * 75, transform = {m00:1,m01:0,m02:x,m10:0,m11:1,m12:y};
    return {id, parentId:'fonts-page',pageId:'fonts-page',type:'TEXT',kind:'TEXT',name:text,text,fontFamily,fontStyle,fontSize:24,fontWeight:fontStyle==='Bold'?700:400,lineHeight:32,textAutoResize:'WIDTH_AND_HEIGHT',textAlignHorizontal:'LEFT',textAlignVertical:'TOP',visible:true,opacity:1,x,y,width:300,height:32,localWidth:300,localHeight:32,localTransform:transform,absoluteTransform:transform,fills:[{type:'SOLID',opacity:1,color:'rgba(240, 240, 240, 1)'}]};
  });
  return {schemaVersion:1,sourceFile:'Missing Fonts migration fixture',meta:{file_name:'Missing Fonts migration fixture'},pages:[{id:'fonts-page',name:'Fonts',nodeCount:nodes.length,bounds:{x:0,y:0,w:700,h:450},topLevelIds:nodes.map(node=>node.id)}],nodes,tree:null,imageMap:{},fontFaceCss:'',installedFontFamilies:['Arial'],embeddedFontFamilies:[]};
}
export async function captureMissingFonts({page,checks,shot}) {
  // The current toolbar hides this existing entry; this baseline covers its real
  // command and dialog, not a pointer-reachable entry point.
  const open = async () => { await page.locator('#missing-fonts-trigger').evaluate(button => button.click()); await page.locator('[data-missing-fonts-dialog]').waitFor(); };
  const toggle = family => page.locator(`[data-missing-font-toggle][aria-label="Missing font: ${family}"]`);
  const picker = (family,style) => page.locator(`[data-missing-font-picker-family="${family}"][data-missing-font-picker-style="${style}"]`);
  const choose = async (family,style,font='Arial') => { await picker(family,style).click(); await page.locator(`[data-missing-font-picker-option="${font}"]`).click(); };
  await page.keyboard.press('Escape');
  await shot('fonts-header');
  await open(); assert.equal(await page.locator('.missing-fonts-list-item').count(),2);
  await shot('fonts-missing-collapsed');
  await toggle('Fixture Missing Sans').click(); await toggle('Fixture Missing Serif').click();
  await shot('fonts-missing-expanded');
  await picker('Fixture Missing Sans','Bold').click(); await page.locator('[data-missing-font-picker-search]').waitFor();
  await shot('fonts-picker');
  await page.locator('[data-missing-font-picker-search]').fill('arial'); await shot('fonts-picker-search');
  await page.locator('[data-missing-font-picker-search]').fill('fixture-no-match'); await shot('fonts-picker-empty');
  await page.locator('[data-action="clear-missing-font-picker-query"]').click();
  await page.locator('[data-missing-font-picker-option="Arial"]').click();
  await shot('fonts-pending-replacement');
  await picker('Fixture Missing Sans','Bold').click(); await shot('fonts-picker-selected'); await page.keyboard.press('Escape');
  await page.locator('[data-action="dismiss-missing-fonts-banner"]').click(); await shot('fonts-banner-dismissed');
  await page.locator('[data-action="apply-missing-fonts"]').click();
  await page.waitForFunction(() => !document.querySelector('[data-missing-font-picker-family="Fixture Missing Sans"][data-missing-font-picker-style="Bold"]'));
  await shot('fonts-single-replaced');
  await page.locator('[data-action="close-missing-fonts"]').first().click();
  await page.locator('[data-missing-fonts-dialog]').waitFor({state:'hidden'}); await shot('fonts-sidebar-restored');
  await open();
  if (await toggle('Fixture Missing Sans').getAttribute('aria-expanded') !== 'true') await toggle('Fixture Missing Sans').click();
  await page.locator('[data-missing-font-sample="missing-sans-regular"]').first().click();
  await page.locator('[data-missing-fonts-dialog]').waitFor({state:'hidden'}); await shot('fonts-sample-selected');
  await open();
  for (const family of ['Fixture Missing Sans','Fixture Missing Serif']) if (await toggle(family).getAttribute('aria-expanded') !== 'true') await toggle(family).click();
  await choose('Fixture Missing Sans','Regular'); await choose('Fixture Missing Serif','Regular'); await shot('fonts-multiple-pending');
  await page.locator('[data-action="apply-missing-fonts"]').click(); await page.locator('.missing-fonts-empty').waitFor();
  await shot('fonts-all-replaced'); await page.locator('[data-action="close-missing-fonts"]').first().click();
  checks.push('Missing Fonts native fixture: collapsed/expanded families, search/empty/selected picker, pending and single/multiple replacement, banner dismissal, sample selection, sidebar restore and all-available state');
}
