import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';
import { a11yOptions, fixture, actions, props, inline } from '../../../viewer-app/player-fixture.mjs';

const resolveDir=fileURLToPath(new URL('.',import.meta.url));
const banner={js:`import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});`};
const exports=`export * from './PrototypePlayerChrome';export * from './PrototypeInlinePreview';
export * from '../atoms/PlayerActionButton';export * from '../atoms/PlayerUiButton';export * from '../atoms/PlayerIcon';export * from '../atoms/PlayerBrowserLink';
export * from '../molecules/PrototypePlayerHeader';export * from '../molecules/PrototypePlayerFooter';
export * from '../molecules/PrototypePlayerMenus';export * from '../molecules/PrototypePlayerMenuItem';
export * from '../molecules/PrototypePlayerAccessibility';export * from '../molecules/PrototypePlayerFlowSidebar';export * from '../molecules/PrototypePlayerStatus';
export * from '../../features/prototype-player/gesture-intent';`;
const bundled=await build({stdin:{resolveDir,contents:`${exports}export {createElement} from 'react';export {renderToStaticMarkup} from 'react-dom/server';`},bundle:true,write:false,platform:'node',format:'esm',jsx:'automatic',banner});
const ui=await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].contents).toString('base64')}`);
// Only ref cells and unmount-effect scheduling are isolated for callback tests.
// JSX/SSR uses actual React above. No native effect, mounted geometry, focus,
// fullscreen, iframe load, clock, clipboard or launch acceptance is inferred.
const isolated=await build({stdin:{resolveDir,contents:`${exports}export * from 'player-test-hooks';`},bundle:true,write:false,platform:'node',format:'esm',jsx:'automatic',banner,
  plugins:[{name:'player-ref-effect-cells',setup(builder){
    builder.onResolve({filter:/^player-test-hooks$/},()=>({path:'cells',namespace:'player-hooks'}));
    builder.onResolve({filter:/^react$/},args=>/\/PlayerActionButton\.tsx$/.test(args.importer)?{path:'cells',namespace:'player-hooks'}:null);
    builder.onLoad({filter:/.*/,namespace:'player-hooks'},()=>({loader:'js',contents:`
      export const refs=[];let cursor=0;export let effects=[];
      export function reset(){refs.length=0;cursor=0;effects=[];}
      export function rerender(){cursor=0;effects=[];}
      export function useRef(value){if(!refs[cursor])refs[cursor]={current:value};return refs[cursor++];}
      export function useLayoutEffect(effect){effects.push(effect);}
      export function flush(){const cleanups=effects.map(effect=>effect()).filter(v=>typeof v==='function');effects=[];return()=>cleanups.forEach(fn=>fn());}
    `}));
  }}]});
const events=await import(`data:text/javascript;base64,${Buffer.from(isolated.outputFiles[0].contents).toString('base64')}`);
const semantic=(kind,key,patch={})=>({key,kind,role:kind==='article'?'article':kind==='paragraph'?'paragraph':kind==='image'?'img':'button',nodeId:`node:${key}`,name:`Name <${key}>`,text:'',href:'',openInNewTab:false,children:[],...patch});
const render=(component,p)=>ui.renderToStaticMarkup(ui.createElement(component,p));
const children=node=>[].concat(node?.props?.children??[]).flat().filter(Boolean);
function find(node,predicate){if(!node||typeof node!=='object')return null;if(predicate(node))return node;for(const child of children(node)){const match=find(child,predicate);if(match)return match;}return null;}
function event(extra={}){return {button:0,detail:1,nativeEvent:{detail:1},prevented:0,stopped:0,preventDefault(){this.prevented++;},stopPropagation(){this.stopped++;},...extra};}

const ids=['chrome','skip-content','exit','flow-sidebar-toggle','comment','title','title-options','multiplayer','multiplayer-popover','multiplayer-spotlight','share','options','fullscreen','spotlight-status','spotlight-cancel','accessibility-tree','flow-sidebar','flow-sidebar-content','previous','next','frame-counter','device-toolbar','device-trigger','device-trigger-label','restart','device-menu','device-default-label','device-advanced-menu','options-menu','advanced-menu','accessibility-dialog','accessibility-title','screenreader-status','title-menu','offline-status','offline-status-title','offline-status-close','offline-status-message','scale-status','hide-ui-status'];
test('complete actual Atomic Player preserves every installed chrome owner and native visible selector',()=>{
  const html=render(ui.PrototypePlayerChrome,props());for(const id of ids)assert.equal((html.match(new RegExp(`id="prototype-playback-${id}"`,'g'))||[]).length,1,id);
  for(const control of ['device-default','device-scale-mode','device-scale-shortcut','device-action','device-advanced-option','content-scaling','scale-mode','scale-shortcut','options-action','advanced-option','accessibility-option','accessibility-close','flow-start','flow-close','title-action','hide-ui-copy'])assert.ok(html.includes(`data-prototype-playback-${control}`),control);
  assert.match(html,/File &lt; &amp; &gt;/);assert.match(html,/Me &lt; &amp; &gt;/);assert.match(html,/--prototype-playback-footer-center-offset:24.5px;--prototype-playback-comments-panel-width:240px/);
  assert.match(html,/role="region" aria-label="Prototype controls"/);assert.match(html,/role="navigation" aria-label="Pages"/);assert.match(html,/role="toolbar" aria-label="Stepper" aria-orientation="horizontal"/);
  assert.match(html,/data-prototype-player-react="true"/);assert.match(html,/data-prototype-playback-frame-id="frame2"/);assert.match(html,/data-prototype-playback-frame-count="3"/);
});
test('hidden Player retains persistent carriers and no invented scene/device/media interface',()=>{
  const html=render(ui.PrototypePlayerChrome,props(fixture({visible:false})));assert.match(html,/id="prototype-playback-chrome" hidden=""/);assert.equal((html.match(/id="prototype-playback-chrome"/g)||[]).length,1);assert.ok(!html.includes('id="prototype-playback-device-frame"'));assert.ok(!html.includes('<canvas'));
});
for(const menu of ['device','options','title','multiplayer'])test(`exclusive ${menu} menu and native advanced ownership remain declared`,()=>{
  const p=props(fixture(),actions(),{menu,advanced:menu==='device'||menu==='options'?menu:null,titleMenuLeft:121.25,multiplayerLeft:989.5}),html=render(ui.PrototypePlayerChrome,p);
  const id=menu==='multiplayer'?'multiplayer-popover':`${menu}-menu`;assert.ok(!new RegExp(`id="prototype-playback-${id}"[^>]*hidden=`).test(html));
  if(menu==='title')assert.match(html,/id="prototype-playback-title-menu"[^>]*style="left:121.25px"/);
  if(menu==='multiplayer')assert.match(html,/id="prototype-playback-multiplayer-popover"[^>]*style="left:989.5px"/);
});
test('all five imported scaling modes and fixed/responsive keep the exact hidden compatibility policy',()=>{
  const html=render(ui.PrototypePlayerMenus,props(fixture(),actions(),{menu:'options'}));
  for(const mode of ['fill','fit','width','responsive'])assert.ok(html.includes(`data-prototype-playback-scale-mode="${mode}"`));for(const mode of ['fit','fill','actual'])assert.ok(html.includes(`data-prototype-playback-device-scale-mode="${mode}"`));
  assert.match(html,/aria-label="Other scaling options" hidden=""/);assert.match(html,/data-prototype-playback-scale-mode="fill" hidden=""/);assert.match(html,/data-prototype-playback-content-scaling="fixed"/);assert.match(html,/data-prototype-playback-content-scaling="responsive"/);
  assert.match(html,/data-prototype-playback-device-scale-shortcut="fit" hidden=""/);assert.ok(!/data-prototype-playback-device-scale-shortcut="fill"[^>]*hidden/.test(html));
});
for(const scaleMode of ['fit','fill','actual'])test(`device ${scaleMode} checked observation is native and next-Z comes from the DTO`,()=>{
  const p=props(fixture({options:{scaleMode},device:{nextScaleMode:'actual'}}),actions(),{menu:'device'}),tree=ui.PrototypePlayerMenus(p);const row=find(tree,node=>node.props?.attributes?.['data-prototype-playback-device-scale-mode']===scaleMode);
  assert.equal(row.props.checked,true);assert.deepEqual(row.props.command,{kind:'set-scale',mode:scaleMode,showStatus:false});const html=render(ui.PrototypePlayerMenus,p);assert.ok(!/data-prototype-playback-device-scale-shortcut="actual"[^>]*hidden/.test(html));
});
test('UI-hidden, comments, fullscreen, spotlight and dialogs render only actual scalar observations',()=>{
  const p=props(fixture({options:{uiHidden:true},shared:{commentsOpen:true},fullscreen:{enabled:true}}),actions(),{menu:'options',accessibilityOpen:true,spotlightActive:true,flowSidebarOpen:true});
  const html=render(ui.PrototypePlayerChrome,p);assert.match(html,/class="prototype-playback-chrome is-visible is-ui-hidden is-spotlighting has-accessibility-dialog"/);
  assert.match(html,/prototype-playback-icon-button is-active/);assert.match(html,/aria-label="Exit full screen \(F\)"/);assert.match(html,/Currently spotlighted, 0 followers/);assert.match(html,/id="prototype-playback-options-menu"[^>]*hidden=""/);assert.match(html,/id="prototype-playback-flow-sidebar"[^>]*hidden=""/);
});
test('navigation visibility, count, dividers and denial are exactly supplied by native projection',()=>{
  const p=props(fixture({navigation:{previousEnabled:false,nextEnabled:false,count:0,index:0,controlsVisible:false,counterVisible:false,leadingDividerVisible:false,trailingDividerVisible:false}})),html=render(ui.PrototypePlayerFooter,p);
  assert.match(html,/id="prototype-playback-previous"[^>]*hidden=""[^>]*disabled=""/);assert.match(html,/id="prototype-playback-next"[^>]*hidden=""[^>]*disabled=""/);assert.match(html,/id="prototype-playback-frame-counter" hidden="">0 \/ 0/);assert.equal((html.match(/data-prototype-playback-frame-navigation-chrome="(?:leading|trailing)"[^>]*hidden=""/g)||[]).length,2);
});
test('header dispatches explicit desired state and exact scalar version without implementing browser services',()=>{
  const a=actions(),p=props(fixture({fullscreen:{enabled:true},shared:{commentsOpen:true}}),a),tree=ui.PrototypePlayerHeader(p);
  for(const [id,command] of [['fullscreen',{kind:'fullscreen',enabled:false}],['comment',{kind:'set-comments',open:false}],['share',{kind:'open-share'}]]){
    const element=find(tree,node=>node.props?.id===`prototype-playback-${id}`);assert.deepEqual(element.props.command,command);assert.equal(element.props.version,7);assert.equal(element.props.actions,a);
  }
});
test('native capabilities and pending disable commands without using edit permission as player availability',()=>{
  const p=props(fixture({fullscreen:{available:false},shared:{commentsAvailable:false,shareAvailable:false},navigation:{restartEnabled:false},device:{frameAvailable:false},offline:{available:false}}));p.pending=true;
  const html=render(ui.PrototypePlayerChrome,p);for(const id of ['fullscreen','comment','share','restart'])assert.match(html,new RegExp(`id="prototype-playback-${id}"[^>]*disabled=""`));
  const menus=ui.PrototypePlayerMenus(p);assert.equal(find(menus,n=>n.props?.itemKey==='device-frame').props.disabled,true);assert.equal(find(menus,n=>n.props?.itemKey==='advanced:offline').props.disabled,true);
});
test('Files native href guard owns routing independently of optional transient-close acceptance',()=>{
  for(const allowed of [true,false]){
    const a=actions({uiAccepted:!allowed,hrefAllowed:allowed}),p=props(fixture(),a),tree=ui.PrototypePlayerHeader(p);
    const carrier=find(tree,n=>n.props?.id==='prototype-playback-exit');assert.equal(carrier.type,ui.PlayerBrowserLink);
    assert.deepEqual(carrier.props.intent,{kind:'files',href:'/files/'});assert.equal(carrier.props.version,7);
    const link=ui.PlayerBrowserLink(carrier.props),e=event();link.props.onClick(e);assert.equal(link.props.href,'/files/');assert.equal(e.prevented,allowed?0:1);
    assert.deepEqual(a.calls,[['href',{kind:'files',href:'/files/'},7],...(allowed?[['ui',{kind:'close-transient'},7]]:[])]);
  }
});

for(const [name,handler,input] of [
  ['ordinary left click','onClick',{button:0,detail:1}],['keyboard activation','onClick',{button:0,detail:0}],
  ['Ctrl click','onClick',{button:0,ctrlKey:true}],['Cmd click','onClick',{button:0,metaKey:true}],
  ['Shift click','onClick',{button:0,shiftKey:true}],['middle auxclick','onAuxClick',{button:1,detail:1}],
])test(`guarded browser link preserves ${name} default and exact declared intent`,()=>{
  const a=actions({uiAccepted:false}),intent={kind:'flow-description',entryKey:'description:anchor:4',href:'https://example.com/declared'};
  const link=ui.PlayerBrowserLink({intent,version:7,actions:a,target:'_blank',rel:'noopener',children:'Native link'}),e=event(input);
  link.props[handler](e);assert.equal(e.prevented,0);assert.equal(e.stopped,1);assert.equal(link.props.href,intent.href);assert.equal(link.props.target,'_blank');assert.equal(link.props.rel,'noopener');
  assert.deepEqual(a.calls,[['href',intent,7],['ui',{kind:'close-transient'},7]]);
});
test('allowed browser navigation survives optional close exception without native command dispatch',()=>{
  const a=actions();a.changeUi=(command,version)=>{a.calls.push(['ui',command,version]);throw Error('Current UI is busy');};
  const intent={kind:'files',href:'/files/'},link=ui.PlayerBrowserLink({intent,version:7,actions:a}),e=event();
  assert.doesNotThrow(()=>link.props.onClick(e));assert.equal(e.prevented,0);assert.deepEqual(a.calls,[['href',intent,7],['ui',{kind:'close-transient'},7]]);
});
for(const [name,handler] of [['stale click','onClick'],['revoked auxclick','onAuxClick']])test(`browser link ${name} denies default before optional cleanup`,()=>{
  const a=actions({hrefAllowed:false}),intent={kind:'files',href:'/files/'},link=ui.PlayerBrowserLink({intent,version:7,actions:a}),e=event({button:handler==='onAuxClick'?1:0});
  link.props[handler](e);assert.equal(e.prevented,1);assert.deepEqual(a.calls,[['href',intent,7]]);
});
test('browser href guard is synchronous strict-true and fails closed on thrown or nonboolean grants',()=>{
  for(const answer of [undefined,'true',1,Promise.resolve(true),'throw']){
    const a=actions();a.allowHref=()=>{if(answer==='throw')throw Error('Native authority unavailable');return answer;};
    const link=ui.PlayerBrowserLink({intent:{kind:'files',href:'/files/'},version:7,actions:a}),e=event();
    assert.doesNotThrow(()=>link.props.onClick(e));assert.equal(e.prevented,1);assert.deepEqual(a.calls,[]);
  }
});
test('sanitized href-less browser anchor retains no href and never asks for routing permission',()=>{
  const a=actions(),intent={kind:'flow-description',entryKey:'unsafe:anchor',href:''},link=ui.PlayerBrowserLink({intent,version:7,actions:a,children:'Sanitized copy'}),e=event();
  assert.equal(link.props.href,undefined);assert.match(render(ui.PlayerBrowserLink,{intent,version:7,actions:a,children:'Sanitized copy'}),/^<a>Sanitized copy<\/a>$/);
  link.props.onClick(e);assert.equal(e.prevented,1);assert.deepEqual(a.calls,[]);
});
test('rich description uses exact anchor key/href/version and browser default without changing semantic activation',()=>{
  const a=actions({uiAccepted:false}),p=props(fixture(),a),nodes=[{key:'description:anchor',kind:'a',href:'mailto:owner@example.com',children:[{key:'copy',kind:'text',text:'Email'}]}];
  const tree=ui.PrototypePlayerRichContent({nodes,props:p}),carrier=find(tree,n=>n.type===ui.PlayerBrowserLink);assert.ok(carrier);
  assert.deepEqual(carrier.props.intent,{kind:'flow-description',entryKey:'description:anchor',href:'mailto:owner@example.com'});assert.equal(carrier.props.version,7);
  const link=ui.PlayerBrowserLink(carrier.props),e=event({metaKey:true});link.props.onClick(e);assert.equal(e.prevented,0);assert.deepEqual(a.calls,[['href',carrier.props.intent,7],['ui',{kind:'close-transient'},7]]);
});
for(const phase of ['idle','preparing','ready','error'])test(`offline ${phase} toggle carries the native desired availability without blocking preparing cancellation`,()=>{
  const p=props(fixture({offline:{phase}})),row=find(ui.PrototypePlayerMenus(p),n=>n.props?.itemKey==='advanced:offline');
  assert.deepEqual(row.props.command,{kind:'set-offline',available:phase==='idle'||phase==='error'});assert.equal(row.props.disabled,false);assert.equal(row.props.checked,phase==='ready');
  const html=render(ui.PrototypePlayerMenus,p),opening=html.match(/<button[^>]*data-prototype-playback-advanced-option="offline"[^>]*>/)?.[0];assert.ok(opening);assert.ok(!opening.includes('disabled='));
});
test('offline denial is native availability, current context or pending operation, not phase alone',()=>{
  for(const [patch,pending] of [[{offline:{available:false,phase:'preparing'}},false],[{context:{available:false},offline:{phase:'preparing'}},false],[{offline:{phase:'preparing'}},true]]){
    const p=props(fixture(patch));p.pending=pending;const row=find(ui.PrototypePlayerMenus(p),n=>n.props?.itemKey==='advanced:offline'),actual=ui.PrototypePlayerMenuItem(row.props);
    assert.equal(actual.props.disabled,true);assert.deepEqual(actual.props.command,{kind:'set-offline',available:false});
  }
});
for(const [name,header,navigation,enabled] of [
  ['navigate with valid href and no same-window exit',{editorAction:'navigate',editorHref:'/design/?doc=fixture'},{exitEnabled:false},true],
  ['navigate without href',{editorAction:'navigate',editorHref:''},{exitEnabled:true},false],
  ['same-window exit enabled',{editorAction:'exit',editorHref:''},{exitEnabled:true},true],
  ['same-window exit denied even with href',{editorAction:'exit',editorHref:'/design/?doc=fixture'},{exitEnabled:false},false],
])test(`Open in editor ${name} matches its explicit native branch`,()=>{
  const p=props(fixture({header,navigation})),item=find(ui.PrototypePlayerTitleMenu(p),n=>n.props?.['data-prototype-playback-title-action']==='open-editor');
  assert.equal(item.props.disabled,!enabled);assert.deepEqual(item.props.command,{kind:'open-editor'});assert.equal(item.props.version,7);
});
test('Open in editor stays denied for unavailable current context or pending operation',()=>{
  for(const [available,pending] of [[false,false],[true,true]]){
    const p=props(fixture({context:{available},navigation:{exitEnabled:false}}));p.pending=pending;
    const item=find(ui.PrototypePlayerTitleMenu(p),n=>n.props?.['data-prototype-playback-title-action']==='open-editor');assert.equal(item.props.disabled,true);
  }
});
test('all seven accessibility rows preserve original labels/description association and native checked policy',()=>{
  const html=render(ui.PrototypePlayerAccessibility,props(fixture(),actions(),{accessibilityOpen:true}));assert.equal((html.match(/type="checkbox"/g)||[]).length,7);
  for(const option of a11yOptions)assert.equal((html.match(new RegExp(`data-prototype-playback-accessibility-option="${option}"`,'g'))||[]).length,2,option);
  assert.match(html,/id="prototype-accessibility-auto-follow"[^>]*checked=""/);assert.match(html,/aria-describedby="prototype-accessibility-screen-readers-description"/);assert.match(html,/for="prototype-accessibility-screen-readers"/);
  assert.match(html,/role="dialog" aria-modal="true" aria-labelledby="prototype-playback-accessibility-title" tabindex="-1"/);assert.match(html,/Automatically follow a spotlight/);
});
test('semantic tree preserves native roles/order/names/internal links/external anchors without leaking records',()=>{
  const tree=semantic('article','root',{children:[
    semantic('paragraph','p',{text:'Read < & >'}),semantic('image','image'),
    semantic('article','nested',{children:[
      semantic('hyperlink','internal',{role:'link',href:'#prototype-frame'}),
      semantic('hyperlink','external',{role:'link',href:'https://example.com/native',openInNewTab:true,children:[semantic('text','copy',{text:'Linked <copy>'})]}),
      semantic('interaction','button'),
    ]}),
  ]});
  const p=props(fixture({accessibility:{enabled:true,tree}})),html=render(ui.PrototypePlayerSemanticTree,p);
  assert.match(html,/data-prototype-playback-semantic-count="7"/);assert.match(html,/data-prototype-playback-semantic-roles="article,paragraph,img,article,link,link,button"/);assert.match(html,/data-prototype-playback-semantic-frame-id="node:root"/);assert.match(html,/aria-label="Name &lt;root&gt;" tabindex="0"/);
  assert.match(html,/<p[^>]*>Read &lt; &amp; &gt;<\/p>/);assert.match(html,/role="img" aria-label="Name &lt;image&gt;"/);assert.match(html,/data-prototype-playback-semantic-key="internal"[^>]*role="link"[^>]*type="button"/);
  assert.match(html,/href="https:\/\/example.com\/native" target="_blank" rel="noopener"/);assert.match(html,/Linked &lt;copy&gt;/);
  const internal=ui.PrototypePlayerSemanticEntry({entry:tree.children[2].children[0],props:p});assert.deepEqual(internal.props.command,{kind:'activate-semantic',entryKey:'internal',semanticKey:'semantic:exact'});assert.equal(internal.props.version,7);
});
test('disabled screenreader observation clears semantic controls and keeps exact status text',()=>{
  const html=render(ui.PrototypePlayerSemanticTree,props(fixture({accessibility:{enabled:false,tree:semantic('interaction','stale')}})));assert.ok(!html.includes('semantic-key="stale"'));assert.match(html,/data-prototype-playback-semantic-count="0"/);
  const status=render(ui.PrototypePlayerAccessibility,props());assert.match(status,/Screenreader support is currently disabled\./);
});
test('Flow entries use exact entry/catalog addresses and present-only availability, no inferred selection',()=>{
  const p=props(),tree=ui.PrototypePlayerFlowSidebar(p),entry=find(tree,n=>n.props?.['data-player-flow-key']==='flow:first');assert.deepEqual(entry.props.command,{kind:'start-flow',entryKey:'flow:first',nodeId:'first',catalogKey:'flows:4'});assert.equal(entry.props.version,7);assert.equal(entry.props.role,'link');
  const html=render(ui.PrototypePlayerFlowSidebar,p);assert.match(html,/First &lt;flow&gt;/);assert.match(html,/data-prototype-playback-flow-start="second"[^>]*aria-current="page"/);assert.match(html,/No description/);
  const absent=render(ui.PrototypePlayerFlowSidebar,props(fixture({flows:{available:false}})));assert.ok(!absent.includes('data-prototype-playback-flow-start'));
});
test('all sanitized rich Flow kinds render actual JSX, escape text and preserve safe hrefs',()=>{
  const nodes=[{key:'p',kind:'p',href:'',children:[{key:'text',kind:'text',text:'<script>literal</script>'},{key:'strong',kind:'strong',href:'',children:[{key:'b',kind:'b',href:'',children:[{key:'bold',kind:'text',text:'bold'}]}]},{key:'br',kind:'br',href:'',children:[]}]},{key:'div',kind:'div',href:'',children:[{key:'ul',kind:'ul',href:'',children:[{key:'li',kind:'li',href:'',children:[{key:'a',kind:'a',href:'https://example.com/flow',children:[{key:'link',kind:'text',text:'Link'}]}]}]},{key:'ol',kind:'ol',href:'',children:[]}]}];
  const p=props(fixture({flows:{description:nodes}})),html=render(ui.PrototypePlayerFlowSidebar,p);assert.match(html,/&lt;script&gt;literal&lt;\/script&gt;/);assert.match(html,/<strong><b>bold<\/b><\/strong>/);assert.match(html,/<br\/>/);assert.match(html,/<ul><li><a href="https:\/\/example.com\/flow">Link<\/a><\/li><\/ul>/);assert.match(html,/<ol><\/ol>/);assert.ok(!html.includes('<script>literal'));
});
test('native-sanitized Flow anchors with removed href remain inert rather than navigating to an empty URL',()=>{
  const p=props(fixture({flows:{description:[{key:'anchor',kind:'a',href:'',children:[{key:'copy',kind:'text',text:'Retained link text'}]}]}}));
  const html=render(ui.PrototypePlayerFlowSidebar,p);assert.match(html,/<a>Retained link text<\/a>/);assert.ok(!html.includes('href=""'));
});
for(const phase of ['idle','preparing','ready','error'])test(`offline ${phase} is an observation and cancel addresses the exact request`,()=>{
  const p=props(fixture({offline:{phase,error:phase==='error'?'native failure':''}}),actions(),{offlineStatusOpen:true}),tree=ui.PrototypePlayerStatus(p),close=find(tree,n=>n.props?.id==='prototype-playback-offline-status-close');assert.deepEqual(close.props.command,{kind:'cancel-offline',requestKey:'offline:1'});
  const html=render(ui.PrototypePlayerStatus,p);assert.match(html,new RegExp(`data-status="${phase==='error'?'error':'preparing'}"`));assert.match(html,phase==='error'?/Could not download prototype/:/Downloading prototype…/);if(phase==='error')assert.match(html,/role="alert"/);
});
for(const phase of ['idle','loading','error','revoked'])test(`actual loader ${phase} scalar is independent from native immediate cover`,()=>{
  const html=render(ui.PrototypePlayerStatus,props(fixture({loading:{phase,title:'Title <native>',message:'Message & native'}})));
  assert.match(html,new RegExp(`data-phase="${phase}"`));assert.match(html,/Title &lt;native&gt;/);assert.match(html,/Message &amp; native/);if(phase==='idle')assert.match(html,/data-phase="idle"[^>]*hidden=""/);
});
test('feedback preserves exact provided text and copy addresses native owner only',()=>{
  const p=props(fixture(),actions(),{feedback:{kind:'scale',text:'Device scale: Fit device on screen'}}),html=render(ui.PrototypePlayerStatus,p);assert.match(html,/id="prototype-playback-scale-status" role="alert">Device scale: Fit device on screen/);
  const tree=ui.PrototypePlayerStatus(props(fixture(),actions(),{feedback:{kind:'hide-ui',text:'native'}})),copy=find(tree,n=>n.props?.['data-prototype-playback-hide-ui-copy']==='true');assert.deepEqual(copy.props.command,{kind:'copy-link'});assert.equal(copy.props.version,7);
});
test('all original parent Preview controls/IDs/SVG and stable iframe structure are retained',()=>{
  const p=inline(),html=render(ui.PrototypeInlinePreview,p);for(const id of ['','-toolbar','-previous','-next','-restart','-present','-close','-frame','-device-frame','-status','-status-message'])assert.equal((html.match(new RegExp(`id="prototype-inline-preview${id}"`,'g'))||[]).length,1,id);
  assert.match(html,/aria-label="Preview Flow &lt; &amp; &gt;" aria-modal="false"/);assert.match(html,/data-prototype-inline-preview-drag-handle="true"/);assert.match(html,/data-prototype-inline-preview-drag-exclude="true"/);assert.match(html,/title="Inline Preview" allow="autoplay; fullscreen" referrerPolicy="same-origin"/i);
  const first=find(ui.PrototypeInlinePreview(p),n=>n.type==='iframe'),next=find(ui.PrototypeInlinePreview({...p,snapshot:{...p.snapshot,version:5,childKey:'changed',navigation:{...p.snapshot.navigation,frameId:'second'}}}),n=>n.type==='iframe');assert.equal(first.key,null);assert.equal(next.key,null);assert.equal(first.type,next.type);assert.equal(first.props.src,next.props.src);
  assert.ok(!html.includes('data-prototype-inline-preview-resize='));assert.match(html,/d="M6\.5 5A1\.5/);
});
for(const phase of ['idle','loading','ready','error'])test(`Preview ${phase} pins restart-vs-retry and native load accessibility at its captured render version`,()=>{
  const p=inline({load:{phase,message:'Native load message'}}),tree=ui.PrototypeInlinePreview(p),restart=find(tree,n=>n.props?.id==='prototype-inline-preview-restart');assert.equal(restart.props.command.kind,phase==='ready'?'restart':'retry');assert.equal(restart.props['aria-label'],phase==='error'?'Retry loading prototype':'Restart prototype');assert.equal(restart.props.version,4);
  assert.equal(find(tree,n=>n.type==='iframe').props['aria-busy'],phase==='loading');
  const status=find(tree,n=>n.props?.id==='prototype-inline-preview-status');assert.equal(status.props.role,phase==='error'?'alert':'status');assert.equal(status.props.hidden,phase==='idle'||phase==='ready');
  const html=render(ui.PrototypeInlinePreview,p);assert.match(html,new RegExp(`data-prototype-preview-load-state="${phase}"`));assert.match(html,/Native load message/);
});
test('Preview closed state retains an unkeyed iframe/carrier while clearing its src and Flow selector',()=>{
  const p=inline({open:false}),tree=ui.PrototypeInlinePreview(p),frame=find(tree,n=>n.type==='iframe'),html=render(ui.PrototypeInlinePreview,p);assert.equal(frame.key,null);assert.equal(frame.props.src,undefined);assert.match(html,/id="prototype-inline-preview"[^>]*hidden=""/);assert.ok(!html.includes('data-prototype-flow-node-id='));
});
test('Preview preset applies only projected rect metrics/transform, UI position and dimensions',()=>{
  const g={mode:'preset',dialogWidth:422.5,dialogHeight:855.25,deviceRect:{x:11,y:12,width:401,height:799},contentRect:{x:32.5,y:44.25,width:360,height:780},sourceImageRect:{x:-3.5,y:2.25,width:423.5,height:818.75},frameHref:'/private-device.svg',presetId:'exact:preset',styleName:'Black',frameTransform:'rotate(90deg)'};
  const p=inline({geometry:g});p.ui={left:131.5,top:29.25,width:490.5,height:902.75,dragging:true,resizing:false};const html=render(ui.PrototypeInlinePreview,p);
  for(const metric of ['--prototype-inline-preview-device-width:422.5px','--prototype-inline-preview-device-height:855.25px','--prototype-inline-preview-frame-x:-3.5px','--prototype-inline-preview-frame-width:423.5px','--prototype-inline-preview-content-y:44.25px','left:131.5px','top:29.25px','width:490.5px','height:902.75px'])assert.ok(html.includes(metric),metric);
  assert.match(html,/data-prototype-device-preview-mode="preset"/);assert.match(html,/data-prototype-device-preset="exact:preset"/);assert.match(html,/style="transform:rotate\(90deg\)"/);
});
test('Preview unavailable navigation stays in the native Tab loop while other denied controls are disabled',()=>{
  const p=inline({navigation:{previousEnabled:false,nextEnabled:false},controls:{present:false,restart:false}}),tree=ui.PrototypeInlinePreview(p),html=render(ui.PrototypeInlinePreview,p);
  for(const id of ['previous','next']){const button=find(tree,n=>n.props?.id===`prototype-inline-preview-${id}`);assert.equal(button.props.disabled,false);assert.equal(button.props['aria-disabled'],true);}
  for(const id of ['restart','present'])assert.match(html,new RegExp(`id="prototype-inline-preview-${id}"[^>]*disabled=""`));assert.ok(!/id="prototype-inline-preview-close"[^>]*disabled/.test(html));
});
for(const phase of ['loading','ready','error'])test(`Preview ${phase} navigation retains real focus targets during a pending or unavailable action`,()=>{
  const p=inline({load:{phase},navigation:{previousEnabled:false,nextEnabled:false},controls:{previous:false,next:false}});p.pending=true;
  const tree=ui.PrototypeInlinePreview(p);for(const id of ['previous','next']){const button=find(tree,n=>n.props?.id===`prototype-inline-preview-${id}`);assert.equal(button.props.disabled,false);assert.equal(button.props['aria-disabled'],true);}
});
for(const condition of [{open:false},{available:false}])test(`retired Preview ${JSON.stringify(condition)} cannot retain active navigation targets`,()=>{
  const tree=ui.PrototypeInlinePreview(inline(condition));for(const id of ['previous','next'])assert.equal(find(tree,n=>n.props?.id===`prototype-inline-preview-${id}`).props.disabled,true);
});
test('both native menu scale families omit keyboard-only status feedback',()=>{
  const tree=ui.PrototypePlayerMenus(props());for(const mode of ['fill','fit','width','responsive'])assert.deepEqual(find(tree,n=>n.props?.attributes?.['data-prototype-playback-scale-mode']===mode).props.command,{kind:'set-scale',mode,showStatus:false});
});

test('pointer command holds exact old command/version through a changed render and consumes once',()=>{
  events.reset();const a=actions(),first=events.PlayerActionButton({actions:a,command:{kind:'adjacent',offset:1},version:7});events.flush();first.props.onPointerDown(event());events.rerender();const next=events.PlayerActionButton({actions:a,command:{kind:'restart'},version:8});next.props.onClick(event());next.props.onClick(event());assert.deepEqual(a.calls,[['begin',{kind:'adjacent',offset:1},7],['run',{kind:'adjacent',offset:1},7,'receipt:1']]);
});
for(const type of ['button','link'])test(`${type} keyboard intent after a suppressed drag clears the held pointer receipt before its first current keyboard click`,()=>{
  events.reset();const a=actions(),element={},component=type==='button'?events.PlayerActionButton:events.PlayerActionLink;
  let control=component({actions:a,version:7,command:{kind:'restart'},href:'#semantic'});control.props.ref.current=element;events.flush();
  control.props.onPointerDown(event());a.cancel('receipt:1'); // Native drag released the token; suppressed click did not reach the hook.
  events.rerender();control=component({actions:a,version:8,command:{kind:'retry'},href:'#semantic'});control.props.ref.current=element;events.flush();
  control.props.onKeyDown(event({key:'Enter',keyCode:13}));control.props.onClick(event({detail:0}));
  assert.deepEqual(a.calls,[['begin',{kind:'restart'},7],['cancel','receipt:1'],['cancel','receipt:1'],['run',{kind:'retry'},8,undefined]]);
});
for(const composing of ['native','keyCode'])test(`composing ${composing} keydown does not turn a held pointer into a keyboard intent`,()=>{
  events.reset();const a=actions(),button=events.PlayerActionButton({actions:a,version:7,command:{kind:'restart'}});events.flush();button.props.onPointerDown(event());
  button.props.onKeyDown(event({key:'Enter',keyCode:composing==='keyCode'?229:13,nativeEvent:{isComposing:composing==='native'}}));
  assert.deepEqual(a.calls,[['begin',{kind:'restart'},7]]);
});
test('mounted gesture registration cleanup cannot delete an exact-element replacement',()=>{
  const target={},calls=[],old=events.registerPlayerCommandGesture(target,()=>calls.push('old')),next=events.registerPlayerCommandGesture(target,()=>calls.push('next'));
  old();assert.equal(events.preparePlayerCommandKeyboard(target),true);assert.deepEqual(calls,['next']);next();
  assert.equal(events.preparePlayerCommandKeyboard(target),true);assert.deepEqual(calls,['next']);
});
test('keyboard cancellation detects a reentrant exact-element gesture replacement without granting a new command',()=>{
  const target={},calls=[];events.registerPlayerCommandGesture(target,()=>{calls.push('cancel-old');events.registerPlayerCommandGesture(target,()=>calls.push('new'));});
  assert.equal(events.preparePlayerCommandKeyboard(target),false);assert.deepEqual(calls,['cancel-old']);
});
test('rejected pointer preparation never fresh-captures on click',()=>{
  events.reset();const a=actions({accepted:false}),button=events.PlayerActionButton({actions:a,command:{kind:'fullscreen',enabled:true},version:7});events.flush();button.props.onPointerDown(event());button.props.onClick(event());assert.deepEqual(a.calls,[['begin',{kind:'fullscreen',enabled:true},7]]);
});
test('unprepared pointer click is denied, explicit keyboard click uses exact render version',()=>{
  events.reset();const a=actions(),button=events.PlayerActionButton({actions:a,command:{kind:'restart'},version:7});events.flush();button.props.onClick(event());button.props.onClick(event({detail:0}));assert.deepEqual(a.calls,[['run',{kind:'restart'},7,undefined]]);
});
test('replacement, pointercancel and unmount cancel the exact receipt once without execution',()=>{
  events.reset();const a=actions(),button=events.PlayerActionButton({actions:a,command:{kind:'set-offline',available:true},version:7});const unmount=events.flush();button.props.onPointerDown(event());button.props.onPointerDown(event());button.props.onPointerCancel(event());button.props.onClick(event());unmount();assert.deepEqual(a.calls,[['begin',{kind:'set-offline',available:true},7],['cancel','receipt:1'],['begin',{kind:'set-offline',available:true},7],['cancel','receipt:2']]);
  events.reset();const b=actions(),second=events.PlayerActionButton({actions:b,command:{kind:'restart'},version:7}),cleanup=events.flush();second.props.onPointerDown(event());cleanup();second.props.onClick(event());assert.deepEqual(b.calls,[['begin',{kind:'restart'},7],['cancel','receipt:1']]);
});
test('secondary pointers and disabled successor cannot execute a held command',()=>{
  events.reset();const a=actions(),button=events.PlayerActionButton({actions:a,command:{kind:'restart'},version:7});events.flush();button.props.onPointerDown(event({button:2}));button.props.onClick(event());assert.deepEqual(a.calls,[]);button.props.onPointerDown(event());events.rerender();const next=events.PlayerActionButton({actions:a,command:{kind:'restart'},version:8,disabled:true});next.props.onClick(event());assert.deepEqual(a.calls,[['begin',{kind:'restart'},7],['cancel','receipt:1']]);
});
test('semantic external anchor prevents duplicate browser action while using exact private command receipt',()=>{
  events.reset();const a=actions(),link=events.PlayerActionLink({actions:a,version:7,command:{kind:'activate-semantic',entryKey:'external',semanticKey:'tree:3'},href:'https://example.com',target:'_blank'});events.flush();link.props.onPointerDown(event());const click=event();link.props.onClick(click);assert.equal(click.prevented,1);assert.equal(click.stopped,1);assert.deepEqual(a.calls,[['begin',{kind:'activate-semantic',entryKey:'external',semanticKey:'tree:3'},7],['run',{kind:'activate-semantic',entryKey:'external',semanticKey:'tree:3'},7,'receipt:1']]);
});
for(const [option,index] of a11yOptions.map((option,index)=>[option,index]))test(`accessibility ${option} label/input pointer and keyboard toggle use exact prepared desired value`,()=>{
  events.reset();const a=actions(),p=props(fixture(),a),definitions=[['screen-readers','Adapt'],['underline-links','Underline'],['simplify-actions','Simplify'],['enhanced-contrast','Enhanced'],['ignore-shortcuts','Ignore'],['rotate-layers','Rotate'],['auto-follow','Auto']],definition={option,id:definitions[index][0],label:definitions[index][1],description:'Exact description'};
  const row=events.PrototypePlayerAccessibilitySwitch({definition,props:p});events.flush();const input=find(row,n=>n.type==='input'),label=find(row,n=>n.type==='label');label.props.onPointerDown(event());input.props.onChange(event());input.props.onChange(event());assert.deepEqual(a.calls,[['begin',{kind:'set-accessibility',option,enabled:option!=='autoFollowSpotlight'},7],['run',{kind:'set-accessibility',option,enabled:option!=='autoFollowSpotlight'},7,'receipt:1']]);
  input.props.onChange(event({nativeEvent:{detail:0}}));assert.deepEqual(a.calls.at(-1),['run',{kind:'set-accessibility',option,enabled:option!=='autoFollowSpotlight'},7,undefined]);
});
test('native UI mutations, raw injected markup, global services, geometry math and version remounts are absent from Atomic owners',async()=>{
  const paths=['../atoms/PlayerActionButton.tsx','../atoms/PlayerUiButton.tsx','../atoms/PlayerIcon.tsx','../atoms/PlayerBrowserLink.tsx','../molecules/PrototypePlayerHeader.tsx','../molecules/PrototypePlayerFooter.tsx','../molecules/PrototypePlayerMenus.tsx','../molecules/PrototypePlayerAccessibility.tsx','../molecules/PrototypePlayerFlowSidebar.tsx','../molecules/PrototypePlayerStatus.tsx','./PrototypePlayerChrome.tsx','./PrototypeInlinePreview.tsx'];
  for(const path of paths){const source=await readFile(new URL(path,import.meta.url),'utf8');for(const forbidden of ['dangerouslySetInnerHTML','innerHTML','window.','document.','nodeById','requestAnimationFrame','requestFullscreen','postMessage','getBoundingClientRect','key={snapshot.version}','key={s.version}'])assert.ok(!source.includes(forbidden),`${path}: ${forbidden}`);}
});

test('prototype file browser and loader share the outlined Figmig mark in the active theme', async () => {
  const logo = render(ui.PlayerIcon, {name:'files'});
  assert.match(logo, /data-figmig-mark=""/);
  assert.match(logo, /stroke="currentColor"/);
  assert.equal(logo.match(/<rect /g)?.length, 2);
  assert.equal(logo.match(/<path /g)?.length, 4);
  const loader = render(ui.PlayerIcon, {name:'loading'});
  assert.match(loader, /prototype-inline-preview__loading-mark/);
  const beforeMount = await readFile(new URL('../../../assets/figmig.svg', import.meta.url), 'utf8');
  const favicon = await readFile(new URL('../../../../figmig-favicon.svg', import.meta.url), 'utf8');
  for (const mark of [loader, beforeMount, favicon]) {
    assert.deepEqual(mark.match(/ d="[^"]+"/g), logo.match(/ d="[^"]+"/g));
    assert.deepEqual(mark.match(/stroke-width="[^"]+"/g), logo.match(/stroke-width="[^"]+"/g));
  }
});
