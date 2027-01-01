import assert from 'node:assert/strict';
import {COMMENTS_FIXTURE_DOCUMENT,COMMENTS_FIXTURE_MARKER,COMMENTS_FIXTURE_SESSION} from './editor-react-comments-capture.mjs';

/** Validate before touching the private fixture's transport controls. */
export function validateCommentsUploadsScope({href,base,marker,installed,role},env=process.env){
 assert.ok(env.FIGMIG_EDITOR_COMMENTS_CAPTURE==='1'||env.FIGMIG_EDITOR_FOCUS_CHECK==='comments','Explicit Comments fixture opt-in is required');
 const url=new URL(href);
 assert.equal(url.protocol,'http:');assert.ok(['127.0.0.1','localhost','[::1]'].includes(url.hostname));assert.equal(url.pathname,'/design/');
 assert.equal(url.searchParams.get('audit'),'1');assert.equal(url.searchParams.get('doc'),COMMENTS_FIXTURE_DOCUMENT);
 assert.ok(['/fixture.json','/comments-fixture.json'].includes(url.searchParams.get('manifest')));
 for(const key of ['branch-id','version-id','share'])assert.equal(url.searchParams.has(key),false,`Unexpected ${key}`);
 assert.equal(base,`/v1/documents/${COMMENTS_FIXTURE_DOCUMENT}`);assert.equal(marker,COMMENTS_FIXTURE_MARKER);
 assert.equal(installed,true,'Private Comments transport is required');assert.equal(role,'owner');
}

/** Root-run source/release acceptance only; no engine/store injection or OS clipboard. */
export async function checkCommentsUploads({page,visit,newComposer,settle,capture,checks,base,pixel}){
 const composer=page.locator('[data-comment-compose-input="true"]'),shell=page.locator('[data-comment-compose-shell="true"]');
 const attachments=shell.locator('.comment-compose-attachment img'),attach=shell.locator('[data-comment-compose-action="attach"]');
 const send=shell.locator('[data-comment-compose-action="submit"]'),uploading=shell.locator('.comment-compose-attachment.is-uploading');
 const assetKey=`POST ${base}/assets`,assetPath=`${base}/assets`,commentPath=`${base}/comments`;
 const scope=async()=>{
  const value=await page.evaluate(session=>({marker:sessionStorage.getItem(session),installed:!!window.__editorCommentsFixture,role:window.__editorCommentsFixture?.role}),COMMENTS_FIXTURE_SESSION);
  validateCommentsUploadsScope({href:page.url(),base,...value});
  assert.equal(await page.locator('[data-editor-comments-canvas="react"]').count(),1,'Upload replacement acceptance requires the mounted React owner');
 };
 const read=()=>page.evaluate(()=>{const fixture=window.__editorCommentsFixture;return {calls:fixture.calls,uploads:fixture.uploads,comments:fixture.comments,unexpected:fixture.unexpected,held:fixture.held.map(value=>value.key)};});
 const assetCalls=value=>value.calls.filter(call=>call.method==='POST'&&call.path===assetPath);
 const commentCalls=value=>value.calls.filter(call=>call.method==='POST'&&call.path===commentPath);
 const expectedWire=value=>({asset_url:value.asset_url,content_type:value.content_type,byte_size:value.byte_size,sha256:value.sha256});
 const image=name=>({name,mimeType:'image/png',buffer:pixel});
 const choose=async files=>{await scope();const [chooser]=await Promise.all([page.waitForEvent('filechooser'),attach.click()]);await chooser.setFiles(files);};
 const waitUploads=async count=>{await page.waitForFunction(count=>window.__editorCommentsFixture.uploads.length===count,count);await uploading.waitFor({state:'hidden'});await settle();};
 const assertThumbnails=async count=>{assert.equal(await attachments.count(),count);await page.waitForFunction(count=>{const images=[...document.querySelectorAll('[data-comment-compose-shell="true"] .comment-compose-attachment img')];return images.length===count&&images.every(image=>image.complete&&image.naturalWidth>0);},count);};
 const focusDraft=async()=>{await composer.click();await composer.press('End');await composer.press('ArrowLeft');return composer.evaluate(input=>({text:input.value,start:input.selectionStart,end:input.selectionEnd,focused:document.activeElement===input}));};
 const assertDraft=async expected=>assert.deepEqual(await composer.evaluate(input=>({text:input.value,start:input.selectionStart,end:input.selectionEnd,focused:document.activeElement===input})),expected,'Upload completion must preserve the current draft and focus');
 const start=async text=>{await visit('account');await scope();await newComposer();await composer.fill(text);};
 const hold=async()=>{await scope();await page.evaluate(key=>window.__editorCommentsFixture.holds.push(key),assetKey);};
 const waitHeld=()=>page.waitForFunction(key=>window.__editorCommentsFixture.held.filter(value=>value.key===key).length===1,assetKey);
 const release=async status=>{await scope();await page.evaluate(({key,status})=>window.__editorCommentsFixture.release(key,status),{key:assetKey,status});await page.waitForFunction(()=>window.__editorCommentsFixture.held.length===0);await settle();};
 const submit=async(text,expected)=>{
  const before=await read();await send.click();await composer.waitFor({state:'hidden'});
  await page.waitForFunction(text=>window.__editorCommentsFixture.comments.some(value=>value.body===text),text);await settle();
  const after=await read(),record=after.comments.find(value=>value.body===text),requests=commentCalls(after);
  assert.equal(requests.length,commentCalls(before).length+1,'One real submit must issue one create request');
  assert.deepEqual(requests.at(-1).body.attachments,expected.map(expectedWire));
  assert.deepEqual(record.attachments.map(expectedWire),expected.map(expectedWire));
  assert.deepEqual(after.unexpected,[]);
 };

 await scope();
 for(const status of [undefined,500]){
  const suffix=status?'failure':'success',oldText=`Retired upload ${suffix}`,newText=`Replacement upload draft ${suffix}`;
  await start(oldText);await hold();await choose(image(`retired-${suffix}.png`));await waitHeld();await uploading.waitFor();
  assert.equal(await send.isDisabled(),true);assert.equal(await attach.isDisabled(),true);
  await composer.press('Escape');await composer.press('Escape');await composer.waitFor({state:'hidden'});
  await newComposer();await composer.fill(newText);
  // Release the transport hold for FUTURE requests only. The old in-flight
  // response remains held, so the new draft can acquire its own attachment.
  await page.evaluate(key=>{const fixture=window.__editorCommentsFixture;fixture.holds=fixture.holds.filter(value=>value!==key);},assetKey);
  await choose(image(`replacement-${suffix}.png`));await waitUploads(1);await assertThumbnails(1);
  const before=await read(),owned=before.uploads[0],draft=await focusDraft();assert.equal(owned.name,`replacement-${suffix}.png`);
  await release(status);await assertDraft(draft);await assertThumbnails(1);
  const after=await read();assert.deepEqual(after.comments,before.comments,'Retired upload cannot submit or rewrite any comment');
  assert.equal(assetCalls(after).length,2);assert.equal(commentCalls(after).length,0);assert.equal(after.uploads.length,status?1:2);
  assert.equal(await page.locator('#viewer-comments-panel [role="alert"]').count(),0,'A retired upload rejection cannot replace the new UI with an error');
  assert.equal(await send.isDisabled(),false);await capture(`comments-upload-retired-${suffix}`);
  await submit(newText,[owned]);
  checks.push(`React held upload ${suffix} after actual Escape/replacement preserves the newer draft, caret/focus and its own attachment metadata; old completion creates no comment or error`);
 }

 const limitText='Five private attachments from real chooser';
 await start(limitText);const files=Array.from({length:6},(_,index)=>image(`limit-${index+1}.png`));await choose(files);await waitUploads(5);await assertThumbnails(5);
 let data=await read();assert.deepEqual(data.uploads.map(value=>value.name),files.slice(0,5).map(value=>value.name));
 assert.equal(assetCalls(data).length,5,'Current policy accepts only the first five supported files');
 assert.ok(assetCalls(data).every(call=>call.search==='?purpose=comment'));assert.equal(await attach.isDisabled(),true);assert.equal(await send.isDisabled(),false);
 await shell.locator('[data-comment-compose-remove-attachment="2"]').click();await assertThumbnails(4);assert.equal(await attach.isDisabled(),false);
 await choose(image('limit-replacement.png'));await waitUploads(6);await assertThumbnails(5);data=await read();
 assert.equal(assetCalls(data).length,6);assert.equal(data.uploads.at(-1).name,'limit-replacement.png');assert.equal(await attach.isDisabled(),true);
 await capture('comments-upload-five-limit');await submit(limitText,[data.uploads[0],data.uploads[1],data.uploads[3],data.uploads[4],data.uploads[5]]);
 checks.push('Actual six-file chooser follows current first-five policy, disables further attachment selection, allows removal/replacement, and submits exactly the five retained native asset metadata records');

 const failureText='Upload failure keeps this draft and existing attachment';
 await start(failureText);await choose(image('kept-before-failure.png'));await waitUploads(1);await assertThumbnails(1);
 const kept=(await read()).uploads[0];await hold();await choose(image('retry-same-name.png'));await waitHeld();await uploading.waitFor();
 assert.equal(await send.isDisabled(),true);const currentDraft=await focusDraft();await release(500);
 await uploading.waitFor({state:'hidden'});await page.locator('#viewer-comments-panel [role="alert"]').filter({hasText:'attachment upload 500'}).waitFor();
 await assertDraft(currentDraft);await assertThumbnails(1);data=await read();assert.equal(data.uploads.length,1);assert.equal(assetCalls(data).length,2);assert.equal(commentCalls(data).length,0);
 assert.equal(await send.isDisabled(),false);assert.equal(await attach.isDisabled(),false);await capture('comments-upload-current-failure');
 await choose(image('retry-same-name.png'));await waitUploads(2);await assertThumbnails(2);data=await read();
 assert.equal(assetCalls(data).length,3);assert.equal(await page.locator('#viewer-comments-panel [role="alert"]').count(),0);
 await submit(failureText,[kept,data.uploads[1]]);
 checks.push('A current private upload failure preserves draft/caret/focus and the earlier attachment, restores controls, and permits retry of the exact same filename with one final create request');

 // Exercise the mounted DOM ingress without reading or replacing the OS clipboard.
 // Synthetic browser ClipboardEvent/DragEvent payloads reach the real React handlers,
 // which must still use the captured native upload service and canonical metadata.
 for(const kind of ['paste','drop']){
  const text=`Attachment through browser ${kind}`;
  await start(text);const draft=await focusDraft();await scope();
  const accepted=await composer.evaluate((input,{kind,bytes})=>{
   const data=new DataTransfer();
   data.items.add(new File([new Uint8Array(bytes)],`browser-${kind}.png`,{type:'image/png'}));
   data.items.add(new File(['unsupported'],`browser-${kind}.txt`,{type:'text/plain'}));
   if(kind==='paste')return !input.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
   const shell=input.closest('[data-comment-compose-shell="true"]');
   const over=new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:data});
   shell.dispatchEvent(over);
   const dropped=!shell.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:data}));
   return over.defaultPrevented&&dropped;
  },{kind,bytes:Array.from(pixel)});
  assert.equal(accepted,true,`Mounted composer must claim the browser ${kind} event`);
  await waitUploads(1);await assertThumbnails(1);await assertDraft(draft);
  data=await read();assert.equal(assetCalls(data).length,1);
  assert.equal(data.uploads[0].name,`browser-${kind}.png`);
  assert.equal(await shell.locator('.is-dragging-attachment').count(),0);
  await capture(`comments-upload-browser-${kind}`);await submit(text,[data.uploads[0]]);
  checks.push(`Mounted browser ${kind} handler accepts PNG, skips unsupported text, preserves draft/caret/focus and submits native attachment metadata; synthetic DOM events do not prove OS clipboard or drag integration`);
 }
}
