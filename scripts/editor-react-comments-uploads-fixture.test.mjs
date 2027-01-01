import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {validateCommentsUploadsScope} from './editor-react-comments-uploads.mjs';
import {installCommentsFixtureServices,COMMENTS_FIXTURE_DOCUMENT as DOCUMENT,COMMENTS_FIXTURE_WORKSPACE as WORKSPACE,COMMENTS_FIXTURE_MARKER as MARKER,COMMENTS_FIXTURE_SESSION as SESSION,COMMENTS_FIXTURE_NAME as NAME} from './editor-react-comments-capture.mjs';
import {createCommentsAccountService} from '../apps/viewer_app/viewer-app/comments-account-service.js';
import {projectCommentAttachment} from '../apps/viewer_app/viewer-app/comments-react-adapter.js';

const base=`/v1/documents/${DOCUMENT}`,href=`http://127.0.0.1:8123/design/?manifest=/comments-fixture.json&audit=1&doc=${DOCUMENT}`;
const valid={href,base,marker:MARKER,installed:true,role:'owner'},optIn={FIGMIG_EDITOR_COMMENTS_CAPTURE:'1'};
test('upload acceptance guard rejects non-private or non-opted-in document contexts before transport mutation',()=>{
 assert.doesNotThrow(()=>validateCommentsUploadsScope(valid,optIn));
 assert.doesNotThrow(()=>validateCommentsUploadsScope({...valid,href:href.replace('/comments-fixture.json','/fixture.json')},{FIGMIG_EDITOR_FOCUS_CHECK:'comments'}));
 assert.throws(()=>validateCommentsUploadsScope(valid,{}),/opt-in/);
 for(const patch of [{href:href.replace('127.0.0.1:8123','external.test')},{href:href.replace('http:','https:')},{href:href.replace('/design/','/proto/')},{href:href.replace('audit=1','audit=0')},{href:href.replace(DOCUMENT,'real-document')},{href:href+'&branch-id=branch'},{href:href+'&version-id=version'},{href:href+'&share=key'},{href:href.replace('/comments-fixture.json','/jobs/private/manifest.json')},{base:'/v1/documents/real'},{marker:'other'},{installed:false},{role:'viewer'}]){
  assert.throws(()=>validateCommentsUploadsScope({...valid,...patch},optIn),JSON.stringify(patch));
 }
});

function fixtureHarness(){
 const native=[],window={fetch:async(...args)=>{native.push(args);throw Error('Unexpected external request');}};
 const context=vm.createContext({URL,Response,FormData,File,location:{href},window,navigator:{},sessionStorage:{getItem:key=>key===SESSION?MARKER:key===`${SESSION}:role`?'owner':null}});
 vm.runInContext(`(${installCommentsFixtureServices.toString()})(${JSON.stringify({marker:MARKER,sessionKey:SESSION,documentId:DOCUMENT,workspaceId:WORKSPACE,manifestPath:'/comments-fixture.json',fixtureName:NAME,pixelUrl:'data:image/png;base64,iVBORw0KGgo='})})`,context);
 let records=[],metadata={me:null,mentionCandidates:[],notificationMode:'everything',notificationModeExplicit:false};
 const service=createCommentsAccountService({documentId:DOCUMENT,workspaceId:WORKSPACE,role:'owner',apiFetch:(...args)=>window.fetch(...args),getScope:()=>DOCUMENT,isMounted:()=>true,getRecords:()=>records,setRecords:value=>{records=value;},getMetadata:()=>metadata,setMetadata:value=>{metadata={...metadata,...value};},render:()=>{},renderMenus:()=>{},publish:()=>{}});
 return {fixture:window.__editorCommentsFixture,service,native};
}
const png=name=>new File([new Uint8Array([137,80,78,71])],name,{type:'image/png'});
test('unchanged private transport can hold retired success/failure while a newer attachment finishes independently',async()=>{
 for(const status of [undefined,500]){
  const h=fixtureHarness(),key=`POST ${base}/assets`;h.fixture.holds.push(key);let current=true;
  const retired=h.service.uploadAttachment(png('retired.png'),{isCurrent:()=>current});assert.equal(h.fixture.held.length,1);current=false;
  h.fixture.holds=h.fixture.holds.filter(value=>value!==key);
  const newer=await h.service.uploadAttachment(png('replacement.png'));assert.equal(newer.name,'replacement.png');assert.equal(h.fixture.held.length,1);
  h.fixture.release(key,status);await assert.rejects(retired,{name:'AbortError'});
  assert.equal(h.fixture.calls.filter(call=>call.path===`${base}/assets`).length,2);
  assert.equal(h.fixture.uploads.length,status?1:2);assert.equal(h.fixture.uploads[0].name,'replacement.png');
  assert.equal(h.fixture.calls.some(call=>call.method==='POST'&&call.path===`${base}/comments`),false);
  assert.equal(h.fixture.unexpected.length,0);assert.deepEqual(h.native,[]);
 }
});

const {outputFiles}=await build({stdin:{contents:"export {createCommentsStore} from './src/features/comments/store';",resolveDir:fileURLToPath(new URL('../apps/viewer_app/',import.meta.url))},bundle:true,write:false,format:'esm',platform:'node'});
const {createCommentsStore}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
function storeHarness(){
 const h=fixtureHarness(),store=createCommentsStore(),context={scopeKey:'fixture-actor-document',pageId:'page-1',permissionKey:'owner',available:true,panelVisible:true,player:false,canCompose:true,canAttach:true};
 const target={id:'composer',revision:'draft-1',kind:'composer'};
 store.getState().connect({context:()=>context,readPanel:()=>({mode:'account',threads:[],visible:true,notification:'everything',canMarkAllRead:false}),readCanvas:()=>({pins:[],regions:[],composerPlacement:null,currentAuthor:{name:'Owner',key:'owner',avatarUrl:''},mentions:[],frequentEmojis:[]}),targetCurrent:()=>true,measureSurface:()=>null,execute:()=>true,uploadAttachment:async(file,operation)=>projectCommentAttachment(await h.service.uploadAttachment(file,operation)),typing:()=>{},clearTyping:()=>{},rememberEmoji:()=>{}});
 store.getState().openComposer({target,sessionId:'session-1',kind:'comment',label:'Comment',pinLabel:'1',targetLabel:'',text:'Keep this draft',attachments:[]});
 return {...h,store};
}
test('real current store policy accepts first five chooser files and removal frees exactly one slot',async()=>{
 const h=storeHarness(),files=Array.from({length:6},(_,index)=>png(`limit-${index+1}.png`));
 assert.equal(await h.store.getState().upload(files),true);
 assert.deepEqual(Array.from(h.fixture.uploads,value=>value.name),files.slice(0,5).map(value=>value.name));
 assert.equal(h.store.getState().composer.attachments.length,5);assert.equal(h.fixture.calls.length,5);
 const original=h.store.getState().composer.attachments;
 assert.equal(await h.store.getState().upload([png('not-uploaded.png')]),false);assert.equal(h.fixture.calls.length,5);
 assert.match(h.store.getState().error,/up to 5/);
 h.store.getState().removeAttachment(2);assert.equal(await h.store.getState().upload([png('replacement.png')]),true);
 assert.deepEqual(h.store.getState().composer.attachments.slice(0,4),[original[0],original[1],original[3],original[4]]);
 assert.equal(h.store.getState().composer.attachments.at(-1).name,'replacement.png');assert.equal(h.fixture.calls.length,6);assert.equal(h.store.getState().composer.text,'Keep this draft');
 h.store.getState().disconnect();
});
test('real current upload failure retains earlier metadata/draft and permits the same filename retry',async()=>{
 const h=storeHarness(),key=`POST ${base}/assets`;
 await h.store.getState().upload([png('kept.png')]);const kept=h.store.getState().composer.attachments[0];
 h.fixture.failures[key]=500;assert.equal(await h.store.getState().upload([png('retry.png')]),false);
 assert.deepEqual(h.store.getState().composer.attachments,[kept]);assert.equal(h.store.getState().composer.text,'Keep this draft');
 assert.match(h.store.getState().error,/attachment upload 500/);assert.deepEqual(h.store.getState().pending,{});
 delete h.fixture.failures[key];assert.equal(await h.store.getState().upload([png('retry.png')]),true);
 assert.equal(h.store.getState().composer.attachments[0],kept);assert.equal(h.store.getState().composer.attachments[1].name,'retry.png');assert.equal(h.store.getState().error,'');
 assert.equal(h.fixture.calls.length,3);assert.equal(h.fixture.uploads.length,2);assert.equal(h.fixture.unexpected.length,0);
 h.store.getState().disconnect();
});
