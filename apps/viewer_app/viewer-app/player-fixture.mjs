import assert from 'node:assert/strict';
import { copyPrototypePlayerSnapshot } from './prototype-player-presentation.js';

const a11yOptions=['screenReaders','underlineLinks','simplifyActionsFocus','enhancedContrast','ignoreTextFieldShortcuts','rotateLayersShortcut','autoFollowSpotlight'];
function fixture(patch={}){
  const value={version:7,context:{scopeKey:'actor:file:page:access',sessionKey:'opening:11',surface:'prototype',mode:'present',embedded:false,available:true},visible:true,
    layout:{footerCenterOffset:24.5,commentsWidth:240},header:{title:'File < & >',filesHref:'/files/',editorHref:'/design/?doc=fixture',editorAction:'navigate',identityName:'Me < & >',identityInitial:'M'},
    navigation:{frameKey:'frame:2',frameId:'frame2',frameName:'Second frame',index:1,count:3,previousEnabled:true,nextEnabled:true,restartEnabled:true,exitEnabled:true,controlsVisible:true,counterVisible:true,leadingDividerVisible:true,trailingDividerVisible:true},
    flows:{available:true,anonymousDeepLink:false,catalogKey:'flows:4',entries:[{key:'flow:first',nodeId:'first',name:'First <flow>',active:false},{key:'flow:second',nodeId:'second',name:'Second flow',active:true}],activeNodeId:'second',description:[]},
    options:{scaleMode:'fit',contentScaling:'fixed',uiHidden:false,shortcuts:true,hints:true},device:{available:true,label:'Android Large',defaultLabel:'Android Large 360×800',presetId:'device',width:360,height:800,frameAvailable:true,frameShown:true,nextScaleMode:'fill'},
    accessibility:{settings:Object.fromEntries(a11yOptions.map(key=>[key,key==='autoFollowSpotlight'])),enabled:false,statusText:'Screenreader support is currently disabled. To enable it, use the Accessibility settings from the Options menu.',semanticKey:'semantic:exact',tree:null},
    fullscreen:{available:true,enabled:false},offline:{available:true,requestKey:'offline:1',phase:'idle',error:''},shared:{shareAvailable:true,commentsAvailable:true,commentsOpen:false},loading:{phase:'idle',title:'',message:''}};
  for(const [key,valuePatch] of Object.entries(patch))value[key]=valuePatch&&typeof valuePatch==='object'&&!Array.isArray(valuePatch)?{...value[key],...valuePatch}:valuePatch;
  const projected=copyPrototypePlayerSnapshot(value);assert.ok(projected,'Fixture must satisfy the real scalar whitelist');return projected;
}
function actions({accepted=true,uiAccepted=true,hrefAllowed=true}={}){const calls=[];let sequence=0;return {calls,begin(command,version){calls.push(['begin',command,version]);return accepted?`receipt:${++sequence}`:null;},cancel(receipt){calls.push(['cancel',receipt]);},async run(command,version,receipt){calls.push(['run',command,version,receipt]);return true;},changeUi(command,version){calls.push(['ui',command,version]);return uiAccepted;},allowHref(intent,version){calls.push(['href',intent,version]);return hrefAllowed;}};}
const props=(snapshot=fixture(),a=actions(),patch={})=>({snapshot,actions:a,pending:false,ui:{menu:null,advanced:null,accessibilityOpen:false,flowSidebarOpen:false,spotlightActive:false,chromeVisible:true,titleMenuLeft:null,multiplayerLeft:null,rovingKey:'',offlineStatusOpen:false,feedback:{kind:null,text:''},...patch}});

function inline(patch={}){const result={version:4,scopeKey:'actor:page',openingKey:'opening:1',childKey:'child:1',available:true,open:true,nodeId:'start',pageId:'page',name:'Flow < & >',previewHref:'/design/?preview=actual',presentHref:'/proto/?node=start',load:{phase:'ready',message:''},navigation:{frameId:'first',previousEnabled:true,nextEnabled:true},geometry:null,controls:{previous:true,next:true,restart:true,retry:true,present:true,close:true}};for(const [key,value] of Object.entries(patch))result[key]=value&&typeof value==='object'?{...result[key],...value}:value;return {snapshot:result,ui:{left:null,top:null,width:null,height:null,dragging:false,resizing:false},actions:actions(),pending:false};}

export { a11yOptions, fixture, actions, props, inline };
