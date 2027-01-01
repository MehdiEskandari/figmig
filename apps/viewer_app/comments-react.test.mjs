import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';
import {projectCommentsPanel,projectCommentsCanvas,createCommentsReactAdapter} from './viewer-app/comments-react-adapter.js';
const {outputFiles}=await build({stdin:{contents:"export * from './src/features/comments/store';export * from './src/features/comments/policy';export * from './src/features/comments/formatting';export * from './src/features/comments/emoji-catalog';export * from './src/components/atoms/CommentsRichText';export * from './src/components/atoms/CommentsEmojiCategoryIcon';export * from './src/components/organisms/CommentsCanvas';export * from './src/components/organisms/CommentsPanel';export {createElement} from 'react';export {renderToStaticMarkup} from 'react-dom/server';",resolveDir:fileURLToPath(new URL('.',import.meta.url))},bundle:true,write:false,platform:'node',format:'esm',jsx:'automatic',banner:{js:`import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});`}});
const api=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`),{createCommentsStore,commentsStore,visibleCommentCards,commentEmojiCatalog,formatCommentDraft,commentFormatKey,CommentsCanvas,CommentsPanel,CommentsRichText,CommentsEmojiCategoryIcon,createElement,renderToStaticMarkup}=api;
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {resolve,reject,promise};};
const author={key:'me',name:'Owner',avatarUrl:''},target={id:'thread',revision:'r1',kind:'thread'},draftTarget={id:'draft',revision:'r1',kind:'composer'};
const seed=(sessionId='session')=>({sessionId,target:{...draftTarget},kind:'comment',label:'New comment',pinLabel:'+',targetLabel:'',text:'A draft',attachments:[]});
function harness(store=createCommentsStore()){
 const context={scopeKey:'actor:doc:branch',pageId:'page',permissionKey:'editor',available:true,panelVisible:true,player:false,canCompose:true,canAttach:true},calls=[],targets=new Map([['thread','r1'],['entry','r1'],['draft','r1']]);
 let panel=projectCommentsPanel({threads:[{...target,ordinal:1,pageId:'page',pageLabel:'Page',author,authors:[author],text:'Root',searchText:'root reply owner',active:true,updatedAt:10,canResolve:true,canDelete:true}],canMarkAllRead:true});
 let canvas=projectCommentsCanvas({pins:[{...target,kind:'comment',label:'1',title:'Comment 1',text:'Root',active:true,canEdit:true,canDelete:true,canResolve:true,entries:[{id:'entry',revision:'r1',author,text:'Reply',canEdit:true,canDelete:true}],placement:{x:12,y:24,inverseScale:2}}],composerPlacement:{x:10,y:20,side:'right',inverseScale:2},currentAuthor:author,frequentEmojis:['👍'],mentions:[{id:'user',name:'Peer',email:'peer@example.test'}]});
 const engine={context:()=>context,readPanel:()=>panel,readCanvas:()=>canvas,targetCurrent:value=>targets.get(value.id)===value.revision,measureSurface:()=>null,execute:(command,operation)=>{calls.push([command,operation]);return true;},uploadAttachment:async file=>({id:file.name,url:`/asset/${file.name}`,name:file.name}),typing:(...args)=>calls.push(['typing',...args]),clearTyping:(...args)=>calls.push(['clear',...args]),rememberEmoji:value=>calls.push(['emoji',value])};
 store.getState().connect(engine);return {store,state:()=>store.getState(),context,engine,targets,calls,get panel(){return panel;},get canvas(){return canvas;},setPanel(value){panel=projectCommentsPanel(value);},setCanvas(value){canvas=projectCommentsCanvas(value);},open(session){store.getState().openComposer(seed(session));}};
}
test('panel and canvas publication are independent detached allowlisted metadata',()=>{const h=harness();let panelReads=0,canvasReads=0;h.engine.readPanel=()=>{panelReads++;return h.panel;};h.engine.readCanvas=()=>{canvasReads++;return h.canvas;};const old=h.state().panel;h.state().publishCanvas();assert.equal(panelReads,0);assert.equal(canvasReads,1);assert.equal(h.state().panel,old);const raw={threads:[{id:'x',author:{name:'A'},record:{secret:true},innerHTML:'unsafe'}]},projected=projectCommentsPanel(raw);raw.threads[0].author.name='Mutated';assert.equal(projected.threads[0].author.name,'A');assert.equal('record'in projected.threads[0],false);assert.equal('innerHTML'in projected.threads[0],false);assert.ok(Object.isFrozen(projected.threads[0]));});
test('document filters search reply metadata and preserve unread/date order without mutating records',()=>{const h=harness(),base=h.panel.threads[0],rows=[{...base,id:'old-unread',unread:true,updatedAt:1},{...base,id:'new',updatedAt:20},{...base,id:'resolved',resolved:true,pageId:'other',mine:true}];const filters={query:'reply owner',sort:'unread',resolved:false,mine:false,page:false};assert.deepEqual(visibleCommentCards(rows,filters,'page').map(row=>row.id),['old-unread','new']);assert.deepEqual(rows.map(row=>row.id),['old-unread','new','resolved']);assert.deepEqual(visibleCommentCards(rows,{...filters,resolved:true,mine:true},'page').map(row=>row.id),['resolved']);assert.equal(visibleCommentCards(rows,{...filters,resolved:true,mine:true,page:true},'page').length,0);});
test('unavailable context is cheap and editor/player both retain the same Comments owner',()=>{const h=harness();h.context.available=false;h.state().publishPanel();let updates=0,reads=0;h.store.subscribe(()=>updates++);h.engine.readPanel=()=>{reads++;return h.panel;};for(let i=0;i<10;i++){h.state().publishPanel();h.state().isComposing();}assert.equal(reads,0);assert.equal(updates,0);h.context.available=true;h.context.player=true;h.state().publishPanel();assert.equal(h.state().context.player,true);assert.equal(h.state().panel.threads.length,1);});
test('held upload cannot attach to replacement draft or clear its newer upload token',async()=>{const h=harness(),first=deferred(),second=deferred();let op;h.engine.uploadAttachment=(_file,operation)=>{op??=operation;return op===operation?first.promise:second.promise;};h.open('old');const stale=h.state().upload([{name:'old.png',type:'image/png'}]);h.open('new');const fresh=h.state().upload([{name:'new.png',type:'image/png'}]);assert.equal(op.signal.aborted,true);first.resolve({id:'old',url:'/old',name:'old'});assert.equal(await stale,false);assert.equal(h.state().pending['upload:new'],true);assert.equal(h.state().composer.attachments.length,0);second.resolve({id:'new',url:'/new',name:'new'});assert.equal(await fresh,true);assert.equal(h.state().composer.attachments[0].id,'new');});
test('upload checks between each file and page ABA cannot resurrect old attachments or error',async()=>{const h=harness(),held=deferred();let calls=0;h.engine.uploadAttachment=()=>{calls++;return held.promise;};h.open();const work=h.state().upload([{name:'a',type:'image/png'},{name:'b',type:'image/png'}]);h.context.pageId='other';h.state().publishCanvas();h.context.pageId='page';h.open('replacement');held.resolve({id:'a',url:'/a',name:'a'});assert.equal(await work,false);assert.equal(calls,1);assert.equal(h.state().composer.sessionId,'replacement');assert.equal(h.state().composer.attachments.length,0);assert.equal(h.state().error,'');});
test('permission retirement aborts old submission and denies text submission in readonly context',async()=>{const h=harness(),held=deferred();let op;h.engine.execute=(_command,operation)=>{op=operation;return held.promise;};h.open();const work=h.state().submitComposer();h.context.permissionKey='viewer';h.context.canCompose=false;h.state().publishCanvas();assert.equal(op.signal.aborted,true);held.reject(new Error('Old permission'));assert.equal(await work,false);assert.equal(h.state().error,'');h.open('read-only');assert.equal(await h.state().submitComposer(),false);});
test('successful owned mutation acknowledgement survives source replacement publication once',async()=>{const h=harness();h.open();let seen;h.engine.execute=(command,operation)=>{seen={...command};assert.equal(operation.isCurrent(),true);h.targets.delete('draft');assert.equal(operation.acknowledge(),true);assert.equal(operation.isCurrent(),false,'No further writes after acknowledgement');h.state().publishCanvas();assert.ok(h.state().composer,'Own publication does not retire the completion ticket');return true;};assert.equal(await h.state().submitComposer(),true);assert.equal(seen.text,'A draft');assert.equal(h.state().composer,null);assert.deepEqual(h.state().pending,{});});
test('source removal before acknowledgement retires draft and rejects stale write completion',async()=>{const h=harness(),held=deferred();let op;h.engine.execute=(_command,operation)=>{op=operation;return held.promise;};h.open();const work=h.state().submitComposer();h.targets.delete('draft');h.state().publishCanvas();assert.equal(op.isCurrent(),false);assert.equal(op.acknowledge(),false);held.resolve(true);assert.equal(await work,false);assert.equal(h.state().composer,null);});
test('thread close/reopen retires held reply and cannot clear a newer reply draft',async()=>{const h=harness(),held=deferred();let op;h.engine.execute=(_command,operation)=>{op=operation;return held.promise;};h.state().setReply(target,'Old reply');const old=h.state().submitReply();const original=h.canvas;h.setCanvas({...original,pins:original.pins.map(pin=>({...pin,active:false}))});h.state().publishCanvas();assert.equal(op.signal.aborted,true);h.setCanvas(original);h.state().publishCanvas();h.state().setReply(target,'New reply');held.resolve(true);assert.equal(await old,false);assert.equal(h.state().reply.text,'New reply');assert.equal(h.state().pending['reply:thread'],undefined);});
test('captured entry identity is used for delete and submit is serialized without late text reads',async()=>{const h=harness(),held=deferred();let command;h.engine.execute=value=>{command=value;return held.promise;};const work=h.state().dispatch({kind:'delete',target:{id:'entry',revision:'r1',kind:'entry'}});assert.equal(command.target.id,'entry');h.targets.delete('entry');held.resolve(true);assert.equal(await work,true,'Successful captured deletion can finish after removing itself');h.open();const second=deferred();h.engine.execute=value=>{command=value;return second.promise;};const submission=h.state().submitComposer();h.state().setComposerText('late');assert.equal(h.state().composer.text,'A draft');assert.equal(await h.state().submitComposer(),false);assert.equal(command.text,'A draft');second.resolve(true);await submission;});
test('empty draft cancels on first Escape; nonempty draft arms, and picker owns its first Escape',async()=>{const h=harness();h.open();h.state().setComposerPicker('emoji');h.state().escapeComposer();assert.equal(h.state().composer.picker,'');assert.equal(h.state().composer.escapeArmed,false);h.state().escapeComposer();assert.equal(h.state().composer.escapeArmed,true);h.state().escapeComposer();await Promise.resolve();assert.equal(h.state().composer,null);h.open('empty');h.state().setComposerText('');h.state().escapeComposer();await Promise.resolve();assert.equal(h.state().composer,null);});
test('mention insertion preserves captured caret and emoji records only its actual insertion',()=>{const h=harness();h.open();h.state().setComposerText('Before @pe after',10,10);h.state().insertComposer('peer@example.test',true);assert.equal(h.state().composer.text,'Before @peer@example.test  after');h.state().insertComposer('👍');assert.ok(h.state().composer.text.includes('👍'));assert.deepEqual(h.calls.filter(call=>call[0]==='emoji'),[['emoji','👍']]);});
test('scope cleanup invalidates timers and avoids replaying focus over newer explicit focus',async()=>{const timers=[],origin={},newFocus={},body={},env={active:origin,body},store=createCommentsStore({setTimer:callback=>{timers.push(callback);return timers.length;},clearTimer:()=>{},focusEnvironment:()=>env}),h=harness(store);h.open();const sequence=h.state().focus.sequence;env.active=newFocus;assert.equal(h.state().canApplyFocus(sequence),false);env.active=body;assert.equal(h.state().canApplyFocus(sequence),true);h.state().consumeFocus(sequence);assert.equal(h.state().focus,null);await h.state().dispatch({kind:'copy-link',target});assert.equal(h.state().toast.message,'Link to selection copied to clipboard');h.context.scopeKey='new actor';h.state().publishPanel();timers.forEach(callback=>callback());assert.equal(h.state().toast,null);assert.equal(h.state().composer,null);});
test('adapter revalidates scope after command validation and passes captured operation to upload',async()=>{let engine;const methods=['connectComments','publishCommentsPanel','publishCommentsCanvas','openCommentsComposer','readCommentsComposer','isCommentsComposing','closeCommentsMenus','cancelCommentsComposer','handleCommentsEscape'],bridge=Object.fromEntries(methods.map(name=>[name,()=>{}]));bridge.connectComments=value=>engine=value;const context={scopeKey:'a',pageId:'p',available:true,canAttach:true},calls=[];createCommentsReactAdapter({getContext:()=>context,getPanel:()=>({}),getCanvas:()=>({}),targetCurrent:()=>true,validateCommand:()=>{context.scopeKey='changed';return true;},executeCommand:command=>calls.push(command),uploadAttachment:(...args)=>{calls.push(args);return Promise.resolve({});},editorUi:bridge});const operation={scopeKey:'a',pageId:'p',isCurrent:()=>true};assert.equal(engine.execute({kind:'read-all'},operation),false);assert.equal(calls.length,0);context.scopeKey='a';await engine.uploadAttachment({name:'safe'},operation);assert.equal(calls[0][1],operation);context.canAttach=false;assert.throws(()=>engine.uploadAttachment({},operation),/draft changed/);});
test('static emoji catalog and actual React SVG categories retain the native catalog without transporting HTML',()=>{const native=JSON.parse(readFileSync(new URL('./viewer-app/fixtures/comments-native-emoji-baseline.json',import.meta.url),'utf8')),categories=commentEmojiCatalog(['👍','👍','➕']);assert.deepEqual(categories[0].emojis.map(item=>item.emoji),['👍','➕']);assert.deepEqual(categories.slice(1).map(category=>[category.id,category.emojis.map(item=>item.emoji)]),native.map(category=>[category.id,category.emojis]));for(const category of native){const jsx=renderToStaticMarkup(createElement(CommentsEmojiCategoryIcon,{id:category.id}));assert.deepEqual([...jsx.matchAll(/ d="([^"]+)"/g)].map(match=>match[1]),[...category.icon.matchAll(/ d="([^"]+)"/g)].map(match=>match[1]));}assert.ok(categories[0].emojis[0].searchText.includes('+1'));assert.equal('icon'in categories[1],false);});
test('React rich text preserves native blocks/formatting and never interprets user HTML',()=>{const module={exports:{}};vm.runInNewContext(readFileSync(new URL('./viewer-app/fixtures/comments-native-rich-text-baseline.cjs',import.meta.url),'utf8'),{module,URL});for(const text of ['**bold** *italics* ~strike~ @peer@example.test','1. First\n2. Second\n\n- One\n- Two','[safe](https://example.test) <script>alert(1)</script>','**nested *emphasis* nope**','[No](javascript:alert(1))','**@peer@example.test**']){const actual=renderToStaticMarkup(createElement(CommentsRichText,{text})).replaceAll('<br/>','<br>');assert.equal(actual,module.exports.renderCommentMarkdown(text));}});
test('formatting selection semantics retain full lines, keyboard bindings and safe link labels',()=>{assert.deepEqual(formatCommentDraft('hello',1,4,'bold'),{text:'h**ell**o',start:3,end:6});assert.deepEqual(formatCommentDraft('one\ntwo',0,7,'ordered'),{text:'1. one\n2. two',start:0,end:13});assert.equal(formatCommentDraft('1. one\n2. two',0,13,'ordered').text,'one\ntwo');assert.equal(commentFormatKey({key:'&',code:'Digit7',metaKey:true,ctrlKey:false,altKey:false,shiftKey:true}),'ordered');assert.equal(formatCommentDraft('title',0,5,'link','https://example.test').text,'[title](https://example.test)');});
test('real Atomic components expose captured actions, separate menu owners, attachments and player panel',()=>{const h=harness(commentsStore);commentsStore.getInitialState=commentsStore.getState;h.context.player=true;h.state().publishPanel();const panel=renderToStaticMarkup(createElement(CommentsPanel));assert.match(panel,/data-editor-comments="react"/);assert.match(panel,/aria-label="Close"/);assert.match(panel,/data-comments-menu-trigger="panel-thread:thread"/);h.open();const markup=renderToStaticMarkup(createElement(CommentsCanvas));assert.match(markup,/data-editor-comments-canvas="react"/);assert.match(markup,/data-comment-thread-reply-input="thread"/);assert.match(markup,/data-comment-compose-input="true"/);assert.match(markup,/data-comments-menu-trigger="canvas-thread:thread"/);assert.match(markup,/accept="image\/png,image\/jpeg,image\/gif"/);commentsStore.getState().disconnect();});
test('attachment projection preserves only bounded display and native persistence fields across upload',async()=>{let engine;const bridge=Object.fromEntries(['connectComments','publishCommentsPanel','publishCommentsCanvas','openCommentsComposer','readCommentsComposer','isCommentsComposing','closeCommentsMenus','cancelCommentsComposer','handleCommentsEscape'].map(name=>[name,()=>{}]));bridge.connectComments=value=>engine=value;const context={scopeKey:'scope',pageId:'page',available:true,canAttach:true},raw={asset_url:'/v1/assets/private',download_url:'data:image/png;base64,AAAA',content_type:'image/png',byte_size:4,sha256:'a'.repeat(64),name:'private.png',access_token:'must not cross'};createCommentsReactAdapter({editorUi:bridge,getContext:()=>context,getPanel:()=>({}),getCanvas:()=>({}),targetCurrent:()=>true,validateCommand:()=>true,executeCommand:()=>true,uploadAttachment:async()=>raw});const result=await engine.uploadAttachment({}, {scopeKey:'scope',pageId:'page',isCurrent:()=>true});assert.deepEqual(result,{id:'a'.repeat(64),url:'data:image/png;base64,AAAA',assetUrl:'/v1/assets/private',contentType:'image/png',byteSize:4,sha256:'a'.repeat(64),name:'private.png'});assert.ok(Object.isFrozen(result));raw.sha256='changed';assert.equal(result.sha256,'a'.repeat(64));});

test('account filters match one reply together while local mine/page stay rooted and search never crosses field boundaries',()=>{
 const make=filterPolicy=>projectCommentsPanel({threads:[{id:'root',filterPolicy,pageId:'elsewhere',mine:false,searchEntries:[{fields:['root','Owner'],pageId:'elsewhere',mine:false},{fields:['needle','Peer'],pageId:'page',mine:true},{fields:['another needle','Other'],pageId:'elsewhere',mine:false}]}]}).threads;
 const filters={query:'needle',sort:'date',resolved:false,mine:true,page:true};
 assert.equal(visibleCommentCards(make('account'),filters,'page').length,1);
 assert.equal(visibleCommentCards(make('local'),filters,'page').length,0);
 assert.equal(visibleCommentCards(make('account'),{...filters,query:'another'},'page').length,0);
 assert.equal(visibleCommentCards(make('account'),{...filters,query:'needle peer'},'page').length,0);
 const resolved=projectCommentsPanel({threads:[{id:'r',filterPolicy:'account',searchEntries:[{fields:['match'],mine:true,pageId:'',resolved:true}]}]}).threads;
 assert.equal(visibleCommentCards(resolved,{...filters,query:'match'},'page').length,0);
 assert.equal(visibleCommentCards(resolved,{...filters,query:'match',resolved:true},'page').length,1);
});

test('external cancellation retires an upload before accepting its captured cancellation and preserves newer drafts',async()=>{
 const h=harness(),upload=deferred(),cancel=deferred();let uploadOperation,cancelCommand;
 h.engine.uploadAttachment=(_file,op)=>{uploadOperation=op;return upload.promise;};
 h.engine.execute=command=>{cancelCommand=command;return cancel.promise;};
 h.open('old');const oldUpload=h.state().upload([{name:'old.png',type:'image/png'}]),oldCancel=h.state().cancelComposer({keepSelection:false});
 assert.equal(uploadOperation.signal.aborted,true);assert.equal(cancelCommand.sessionId,'old');assert.equal(cancelCommand.keepSelection,false);
 h.open('new');upload.resolve({id:'old',url:'/old'});cancel.resolve(true);
 assert.equal(await oldUpload,false);assert.equal(await oldCancel,false);assert.equal(h.state().composer.sessionId,'new');assert.deepEqual(h.state().pending,{});
});
test('global Escape consumes child menus, then composer, then captured thread and leaves panel routing to native',async()=>{
 const h=harness();h.open();h.state().setReactionPicker('entry');assert.equal(h.state().handleEscape(),true);assert.equal(h.state().reactionPicker,'');assert.equal(h.state().composer.escapeArmed,false);
 h.state().openMenu('canvas-thread:thread');assert.equal(h.state().handleEscape(),true);assert.equal(h.state().menu,'');assert.equal(h.state().composer.escapeArmed,false);
 assert.equal(h.state().handleEscape(),true);assert.equal(h.state().composer.escapeArmed,true);assert.equal(h.state().handleEscape(),true);await Promise.resolve();
 assert.equal(h.state().composer,null);assert.equal(h.state().handleEscape(),true);assert.equal(h.calls.at(-1)[0].kind,'close-thread');
 h.setCanvas({...h.canvas,pins:[]});h.state().publishCanvas();assert.equal(h.state().handleEscape(),false);
});
test('cheap composer read retires removed source without projecting panel or canvas metadata',()=>{
 const h=harness();h.open();let reads=0;h.engine.readCanvas=h.engine.readPanel=()=>{reads++;throw Error('No projection allowed');};h.targets.delete('draft');
 assert.equal(h.state().isComposing(),false);assert.equal(h.state().composer,null);assert.equal(reads,0);
});
test('measured placement keeps exact target/session ownership and no-ops repeated geometry',()=>{
 const h=harness();h.open();const box={left:10,top:20,right:42,bottom:52,width:32,height:32};
 const value={kind:'composer',target:draftTarget,session:h.state().measurementRevision,anchor:box,surface:box,scaleX:1,scaleY:1};
 h.engine.measureSurface=()=>({side:'left',offsetX:-312,offsetY:-4});
 assert.equal(h.state().measureSurface(value),true);const first=h.state().placements;let updates=0;const unsubscribe=h.store.subscribe(()=>updates++);
 assert.equal(h.state().measureSurface(value),true);assert.equal(h.state().placements,first);assert.equal(updates,0);unsubscribe();
 h.open('replacement');h.targets.set('draft','r2');assert.equal(h.state().measureSurface(value),false);assert.ok(Object.values(h.state().placements).every(value=>value===undefined));
});
test('measurement revalidates scope and picker identity after the native placement port returns',()=>{
 const h=harness(),box={left:10,top:20,right:42,bottom:52,width:32,height:32},entry={id:'entry',revision:'r1',kind:'entry'};
 h.state().setReactionPicker('entry');h.engine.measureSurface=()=>{h.context.pageId='other';return {side:'below',offsetX:4,offsetY:8};};
 assert.equal(h.state().measureSurface({kind:'reaction',target:entry,session:h.state().measurementRevision,anchor:box,surface:box,container:box,scaleX:1,scaleY:1}),false);assert.equal(h.state().placements.reaction,undefined);
 h.state().publishCanvas();h.context.pageId='page';h.state().publishCanvas();assert.equal(h.state().reactionPicker,'');
 h.engine.measureSurface=()=>{throw Error('Closed picker must not read geometry');};
 assert.equal(h.state().measureSurface({kind:'reaction',target:entry,session:h.state().measurementRevision,anchor:box,surface:box,container:box,scaleX:1,scaleY:1}),false);
});

test('queued measurement from a closed picker cannot move the same entry after reopen',()=>{
 const h=harness(),box={left:10,top:20,right:42,bottom:52,width:32,height:32},entry={id:'entry',revision:'r1',kind:'entry'};
 h.state().setReactionPicker('entry');const old={kind:'reaction',target:entry,session:h.state().measurementRevision,anchor:box,surface:box,container:box,scaleX:1,scaleY:1};
 h.state().setReactionPicker('');h.state().setReactionPicker('entry');let reads=0;
 h.engine.measureSurface=()=>{reads++;return {side:'above',offsetX:2,offsetY:3};};
 assert.equal(h.state().measureSurface(old),false);assert.equal(reads,0);
 assert.equal(h.state().measureSurface({...old,session:h.state().measurementRevision}),true);assert.equal(reads,1);
});

test('duplicate uploaded content keeps unique stable UI occurrences while retaining native asset identity and five-file limit',async()=>{
 const h=harness();h.open();let count=0;
 h.engine.uploadAttachment=async()=>{count++;return{id:'same-sha',sha256:'same-sha',url:'/same.png',assetUrl:'/asset',name:'same.png',contentType:'image/png',byteSize:4};};
 assert.equal(await h.state().upload(Array.from({length:6},()=>({name:'same.png',type:'image/png'}))),true);
 const first=h.state().composer.attachments;
 assert.equal(count,5);assert.equal(first.length,5);assert.equal(new Set(first.map(value=>value.occurrenceKey)).size,5);
 assert.ok(first.every(value=>value.id==='same-sha'));
 h.state().removeAttachment(2);
 assert.deepEqual(h.state().composer.attachments.map(value=>value.occurrenceKey),first.filter((_,index)=>index!==2).map(value=>value.occurrenceKey));
 assert.equal(await h.state().upload([{name:'same.png',type:'image/png'}]),true);
 assert.equal(new Set(h.state().composer.attachments.map(value=>value.occurrenceKey)).size,5);
 assert.ok(!first.some(value=>value.occurrenceKey===h.state().composer.attachments.at(-1).occurrenceKey));
});


test('document capture preserves panel and portaled menus until their real click and dismisses only outside owners',()=>{
 const h=harness(commentsStore),before=globalThis.Element;
 class Target { constructor(selectors){this.selectors=new Set(selectors);} closest(selector){return selector.split(',').some(value=>this.selectors.has(value))?this:null;} }
 globalThis.Element=Target;
 try {
  for(const menu of ['settings','filter','panel-thread:thread','canvas-thread:thread']){
   h.state().openMenu(menu);
   const item=new Target(['[data-comments-menu-key]']);
   api.handleCommentsOutsidePointerDown({target:item});
   assert.equal(h.state().menu,menu,`${menu} stays mounted for the following click`);
   h.state().closeMenus();
  }
  h.state().openMenu('settings');api.handleCommentsOutsidePointerDown({target:new Target([])});assert.equal(h.state().menu,'');
  h.state().setReactionPicker('entry');api.handleCommentsOutsidePointerDown({target:new Target(['.comment-compose-picker'])});assert.equal(h.state().reactionPicker,'entry');
 } finally {globalThis.Element=before;h.state().disconnect();}
});

test('native mention toolbar starts at captured caret and ordinary text does not pre-toggle its picker',()=>{
 const h=harness();h.open();h.state().setComposerText('Attached @pe',12,12);assert.equal(h.state().composer.picker,'');
 h.state().setComposerPicker('mention');assert.equal(h.state().composer.picker,'mention');assert.equal(h.state().composer.text,'Attached @pe@');
 h.state().insertComposer('peer@example.test',true);assert.equal(h.state().composer.text,'Attached @pe@peer@example.test ');assert.equal(h.state().composer.picker,'');
 h.state().setComposerText('replace this selection',8,12);h.state().setComposerPicker('mention');assert.equal(h.state().composer.text,'replace @ selection');assert.equal(h.state().composer.selectionStart,9);
 h.state().setComposerPicker('mention');assert.equal(h.state().composer.picker,'');assert.equal(h.state().composer.text,'replace @ selection');
});

test('actual composer mount and text updates leave native empty/nonempty textarea sizing to CSS', async () => {
  const {outputFiles: mounted} = await build({
    stdin: {contents: "export {CommentsComposer} from './src/components/molecules/CommentsComposer';export {effects,refs,reset} from 'react';", resolveDir: fileURLToPath(new URL('.', import.meta.url))},
    bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic',
    plugins: [{name: 'comments-composer-effects', setup(builder) {
      builder.onResolve({filter: /^(react|react\/jsx-runtime|zustand)$/}, args => ({path: args.path, namespace: 'composer-hooks'}));
      builder.onLoad({filter: /.*/, namespace: 'composer-hooks'}, args => ({contents: args.path === 'react'
        ? "export const Fragment=Symbol.for('fragment');export const useMemo=fn=>fn();export const effects=[],refs=[];export const reset=()=>{effects.length=0;refs.length=0;};export const useRef=()=>{const ref={current:null};refs.push(ref);return ref;};export const useState=value=>[value,()=>{}];export const useLayoutEffect=effect=>effects.push(effect);export const useEffect=effect=>effects.push(effect);"
        : args.path === 'zustand' ? "export const useStore=(store,selector)=>selector(store.getState());"
        : "export const Fragment=Symbol.for('fragment');export const jsx=(type,props)=>({type,props});export const jsxs=jsx;", loader: 'js'}));
      builder.onResolve({filter: /features\/comments\/store$/}, () => ({path: 'store', namespace: 'composer-stub'}));
      builder.onResolve({filter: /useCommentsMeasurement$/}, () => ({path: 'measurement', namespace: 'composer-stub'}));
      builder.onLoad({filter: /.*/, namespace: 'composer-stub'}, args => ({contents: args.path === 'store'
        ? "export const commentsStore={getState:()=>({pending:{},context:{canCompose:true,canAttach:true}})};"
        : "export const useCommentsMeasurement=()=>null;", loader: 'js'}));
    }}],
  });
  const component = await import(`data:text/javascript;base64,${Buffer.from(mounted[0].contents).toString('base64')}`);
  const findInput = value => {
    if (!value || typeof value !== 'object') return null;
    if (value.type === 'textarea') return value;
    return [value.props?.children].flat(Infinity).map(findInput).find(Boolean);
  };
  for (const text of ['', 'One line', 'First\nSecond\nThird']) {
    component.reset();
    const tree = component.CommentsComposer({draft: {...seed(), text, attachments: []}, canvas: {composerPlacement: {x: 0, y: 0, side: 'right', inverseScale: 1}}});
    const input = findInput(tree), styles = {};
    input.props.ref.current = {style: styles, scrollHeight: 64};
    for (const effect of component.effects) effect();
    assert.equal(styles.height, undefined, `No inline autosize for ${JSON.stringify(text)}`);
    assert.equal(input.props.style?.height, undefined);
  }
  const css = readFileSync(new URL('./viewer.css', import.meta.url), 'utf8');
  assert.match(css, /\.comment-compose-bubble\.has-text \.comment-compose-input\s*\{[^}]*height:\s*56px/);
  assert.match(css, /\.comment-compose-bubble\.is-empty \.comment-compose-input\s*\{[^}]*height:\s*40px/);
});
