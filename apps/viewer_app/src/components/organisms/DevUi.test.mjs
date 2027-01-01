import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';

const resolveDir=fileURLToPath(new URL('.',import.meta.url));
const banner={js:`import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});`};
const exports=`export * from './DevModeInspector';export * from './DevModeReadySidebar';
export * from '../atoms/DevActionButton';export * from '../atoms/DevIcon';
export * from '../molecules/DevReadyTreeRow';export * from '../molecules/DevCodePreferences';
export * from '../molecules/DevPlugins';export * from '../molecules/DevCodeContent';
export * from '../molecules/DevColors';export * from '../molecules/DevAssets';`;
const built=await build({stdin:{resolveDir,contents:`${exports}export {createElement} from 'react';export {renderToStaticMarkup} from 'react-dom/server';`},bundle:true,write:false,platform:'node',format:'esm',jsx:'automatic',banner});
const ui=await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].contents).toString('base64')}`);

// Callback cases isolate only private React ref/effect scheduling. JSX/SSR
// remains actual React; these are not mounted/native/browser acceptance tests.
const isolated=await build({stdin:{resolveDir,contents:`${exports}export * from 'dev-test-hooks';`},bundle:true,write:false,platform:'node',format:'esm',jsx:'automatic',banner,
  plugins:[{name:'dev-ref-effect-cells',setup(builder){
    builder.onResolve({filter:/^dev-test-hooks$/},()=>({path:'cells',namespace:'dev-hooks'}));
    builder.onResolve({filter:/^react$/},args=>/\/DevActionButton\.tsx$/.test(args.importer)?{path:'cells',namespace:'dev-hooks'}:null);
    builder.onLoad({filter:/.*/,namespace:'dev-hooks'},()=>({loader:'js',contents:`
      export const refs=[];let cursor=0;export let effects=[];
      export function reset(){refs.length=0;cursor=0;effects=[];}
      export function rerender(){cursor=0;effects=[];}
      export function useRef(value){if(!refs[cursor])refs[cursor]={current:value};return refs[cursor++];}
      export function useLayoutEffect(effect){effects.push(effect);}
      export function flush(){const cleanup=effects.map(effect=>effect()).filter(v=>typeof v==='function');effects=[];return()=>cleanup.forEach(fn=>fn());}
    `}));
  }}]});
const events=await import(`data:text/javascript;base64,${Buffer.from(isolated.outputFiles[0].contents).toString('base64')}`);

function actions({accepted=true}={}){const calls=[];let count=0;return {calls,
  begin(command,version){calls.push(['begin',command,version]);return accepted?`receipt-${++count}`:null;},
  cancel(receipt){calls.push(['cancel',receipt]);},
  async run(command,version,receipt){calls.push(['run',command,version,receipt]);return true;},
  changeUi(patch){calls.push(['ui',patch]);return true;},
};}
function snapshot({inspector={},ready={},context={},version=7}={}){return {
  version,context:{scopeKey:'file:actor',pageId:'page',selectionKey:'doc:target',available:true,inspectorVisible:true,readyVisible:true,...context},
  inspector:{visible:true,tab:'inspect',empty:false,emptyTitle:'Current Page',targetId:'target',name:'Card < & >',type:'FRAME',glyph:'F',view:'code',language:'css',unit:'px',
    languages:[{value:'css',label:'CSS · Web'},{value:'swiftui',label:'SwiftUI · iOS'},{value:'uikit',label:'UIKit · iOS'},{value:'compose',label:'Compose · Android'},{value:'xml',label:'XML · Android'},{value:'json',label:'JSON · Data'}],units:[{value:'px',label:'px'},{value:'rem',label:'rem'}],
    code:'.card {\n  width: 160px;\n}',codeLabel:'CSS',properties:[{title:'Layout',rows:[{index:0,property:'width',value:'160px'},{index:1,property:'padding',value:'12px 16px'}]},{title:'Colors',rows:[{index:2,property:'background',value:'#0D99FF'}]}],
    colors:[{index:0,css:'#0D99FF',source:'Fill'},{index:1,css:'rgba(255, 255, 255, 0.2)',source:'Stroke'}],assets:[{index:0,name:'Image fill 1',detail:'private-image',type:'IMAGE'},{index:1,name:'Export 1',detail:'PNG · @2x',type:'EXPORT'}],
    box:{x:'24',y:'40',width:'160',height:'48',top:'12',right:'16',bottom:'12',left:'16',border:'1',gap:'8'},handoff:{tone:'unpinned',title:'Live document',detail:'Create a layer link to pin an immutable handoff version.'},
    codeConnect:{componentName:'Button',source:'src/Button.tsx',snippet:'import { Button } from "@ui";\n\n<Button children="<Publish>" disabled={false} />'},
    plugins:[{id:'figma-to-code',name:'Figmig to Code',description:'Generate production-ready HTML, CSS, React, and Tailwind.',tone:'#7c5cff'},{id:'variables-to-css',name:'Variables to CSS',description:'Export local variables and selected colors as CSS tokens.',tone:'#ff7361'},{id:'design-lint',name:'Design Lint',description:'Check spacing, color, type, and component consistency.',tone:'#19a974'},{id:'anima',name:'Anima',description:'Inspect responsive behavior and developer-ready output.',tone:'#0d99ff'}],
    pluginResult:null,canCopyCode:true,canCopyLink:true,canCopyColors:true,canRunPlugin:true,...inspector},
  ready:{visible:true,empty:null,rows:[{id:'root',parentId:null,depth:0,name:'Ready <frame>',iconClass:'layer-icon--frame',glyph:{kind:'static',key:'frame'},selected:false,status:'ready',hasChildren:true},
    {id:'child',parentId:'root',depth:1,name:'Nested text',iconClass:'layer-icon--text',glyph:{kind:'static',key:'text'},selected:true,status:null,hasChildren:true},
    {id:'vector',parentId:'child',depth:2,name:'Vector path',iconClass:'layer-icon--vector',glyph:{kind:'vector',key:'vector',viewBox:[0,0,20,15],paths:[{d:'M0 0L20 15',strokeWidth:1.25}]},selected:false,status:null,hasChildren:false},
    {id:'complete',parentId:null,depth:0,name:'Complete frame',iconClass:'layer-icon--frame',glyph:{kind:'static',key:'frame'},selected:false,status:'completed',hasChildren:false}],...ready},
};}
const props=(value=snapshot(),a=actions())=>({snapshot:value,ui:{view:value.inspector.view,language:value.inspector.language,unit:value.inspector.unit,query:''},actions:a,pending:false});
const render=(component,value)=>ui.renderToStaticMarkup(ui.createElement(component,value));
const children=element=>[].concat(element?.props?.children??[]).flat().filter(Boolean);
function find(element,predicate){if(!element||typeof element!=='object')return null;if(predicate(element))return element;for(const child of children(element)){const found=find(child,predicate);if(found)return found;}return null;}
function event(extra={}){return {button:0,detail:1,metaKey:false,ctrlKey:false,shiftKey:false,clientX:120,clientY:250,currentTarget:{value:''},stopped:0,prevented:0,stopPropagation(){this.stopped++;},preventDefault(){this.prevented++;},...extra};}

test('complete real React Inspect retains native hierarchy, labels, paths and all actionable selectors',()=>{
  const html=render(ui.DevModeInspector,props());
  for(const name of ['selection-title','handoff-status','code-connect','layer-properties','box-model','code-toolbar','view-toggle','language','unit','code-block-section','color-list','asset-list'])assert.ok(html.includes(`dev-mode-${name}`),name);
  for(const name of ['copy-node-link','copy-code-connect','code-view','language','unit','copy-code','copy-colors-inline','copy-color','download-asset'])assert.ok(html.includes(`data-dev-${name}`),name);
  assert.match(html,/aria-label="Layer box model"/);assert.match(html,/Card &lt; &amp; &gt;/);assert.match(html,/<pre><code>\.card/);
  assert.equal((html.match(/class="dev-mode-code-section"/g)||[]).length,2);
  assert.match(html,/d="M9\.768 6\.768/);assert.match(html,/d="M5\.5 2A1\.5/);assert.match(html,/d="M7\.5 2a\.5/);
  assert.ok(!html.includes('dangerouslySetInnerHTML'));assert.ok(!html.includes('<Button children='));
});
test('Inspect hidden and native no-selection branches expose no phantom action controls',()=>{
  assert.equal(render(ui.DevModeInspector,props(snapshot({inspector:{visible:false}}))),'');
  const html=render(ui.DevModeInspector,props(snapshot({inspector:{empty:true,emptyTitle:'Page < & >'}})));
  assert.match(html,/Page &lt; &amp; &gt;/);assert.match(html,/Select a layer to inspect layout, colors, code, and assets\./);assert.ok(!html.includes('<button'));
});
for(const tone of ['unpinned','stale','pinned'])test(`native ${tone} handoff scalar is rendered without UI revision inference`,()=>{
  const html=render(ui.DevModeInspector,props(snapshot({inspector:{handoff:{tone,title:`Title ${tone}`,detail:'Revision 17 · immutable fixed'}}})));
  assert.match(html,new RegExp(`dev-mode-handoff-status--${tone}`));assert.match(html,/Revision 17 · immutable fixed/);
});
test('List owns every native group/ordered property and globally addressed copy index',()=>{
  const p=props(snapshot({inspector:{view:'list'}})),html=render(ui.DevModeInspector,p);
  assert.ok(html.indexOf('<h3>Layout</h3>')<html.indexOf('<h3>Colors</h3>'));const width=html.match(/<button[^>]*aria-label="Copy width"[^>]*>[^<]*<\/button>/)?.[0];assert.match(width||'',/data-dev-copy-property="160px"/);assert.match(width||'',/>160px<\/button>/);assert.match(html,/data-dev-copy-property="12px 16px"/);assert.ok(!html.includes('dev-mode-code-block-section'));
  const tree=ui.DevCodeContent(p);const button=find(tree,node=>node.props?.command?.kind==='copy-property'&&node.props.command.index===2);assert.deepEqual(button.props.command,{kind:'copy-property',index:2});
});
test('Code Connect text and attribute escaping preserve the complete scalar snippet',()=>{
  const p=props(),html=render(ui.DevModeInspector,p);
  assert.match(html,/data-dev-copy-code-connect="import/);assert.match(html,/&lt;Button children=&quot;&lt;Publish&gt;&quot; disabled=\{false\} \/&gt;/);assert.match(html,/src\/Button\.tsx/);
  const absent=render(ui.DevModeInspector,props(snapshot({inspector:{codeConnect:null}})));assert.ok(!absent.includes('dev-mode-code-connect'));
});
test('native box model scalars keep sides, position, dimensions, Border and Gap text',()=>{
  const html=render(ui.DevModeInspector,props());
  for(const side of ['top','right','bottom','left'])assert.ok(html.includes(`dev-mode-box-model-side--${side}`));
  assert.match(html,/Position <span>24, 40<\/span>/);assert.match(html,/title="Border 1px"/);assert.match(html,/<strong>160<\/strong><span>×<\/span><strong>48<\/strong>/);assert.match(html,/<span>Gap 8<\/span>/);
});
test('empty colors/assets branches keep native messages and no indexed controls',()=>{
  const html=render(ui.DevModeInspector,props(snapshot({inspector:{colors:[],assets:[],canCopyColors:false}})));
  assert.match(html,/No inspectable colors on this layer\./);assert.match(html,/No downloadable assets in this layer\./);assert.ok(!html.includes('data-dev-copy-color='));assert.ok(!html.includes('data-dev-download-asset='));assert.match(html,/data-dev-copy-colors-inline="true"/);
});
test('colors/assets forward captured indices rather than displayed value/name as commands',()=>{
  const p=props(),color=find(ui.DevColors(p),node=>node.props?.command?.kind==='copy-color'&&node.props.command.index===1);
  assert.deepEqual(color.props.command,{kind:'copy-color',index:1});assert.equal(color.props['data-dev-copy-color'],'rgba(255, 255, 255, 0.2)');
  const asset=find(ui.DevAssets(p),node=>node.props?.command?.kind==='download-asset'&&node.props.command.index===1);assert.deepEqual(asset.props.command,{kind:'download-asset',index:1});assert.equal(asset.props.title,'Download Export 1');
});
test('all four Plugins render native descriptions/tones/search and optional result/copy',()=>{
  const p=props(snapshot({inspector:{tab:'plugins',pluginResult:{title:'Design Lint',lines:['Keep < & >','Two lines'],canCopy:true}}}));p.ui.query='lint';
  const html=render(ui.DevModeInspector,p);
  for(const id of ['figma-to-code','variables-to-css','design-lint','anima'])assert.ok(html.includes(`data-dev-plugin-run="${id}"`));
  assert.match(html,/value="lint"/);assert.match(html,/Recommended for development/);assert.match(html,/--plugin-tone:#19a974/);assert.match(html,/Keep &lt; &amp; &gt;/);assert.match(html,/data-dev-plugin-copy-result="true"/);assert.ok(!html.includes('dev-mode-box-model'));
});
test('Plugins no-match and noncopyable result keep exact native branches',()=>{
  const html=render(ui.DevModeInspector,props(snapshot({inspector:{tab:'plugins',plugins:[],pluginResult:{title:'Empty',lines:[],canCopy:false}}})));
  assert.match(html,/No plugins match your search\./);assert.match(html,/dev-mode-plugin-result/);assert.ok(!html.includes('data-dev-plugin-copy-result'));assert.ok(!html.includes('data-dev-plugin-run'));
});
test('preferences forward only explicit UI patches, and language/unit options are native scalar catalogs',()=>{
  const a=actions(),p=props(snapshot(),a),tree=ui.DevCodePreferences(p);
  find(tree,node=>node.props?.['data-dev-code-view']==='list').props.onClick(event());
  find(tree,node=>node.props?.['data-dev-language']).props.onChange(event({currentTarget:{value:'swiftui'}}));
  find(tree,node=>node.props?.['data-dev-unit']).props.onChange(event({currentTarget:{value:'pt'}}));
  assert.deepEqual(a.calls,[['ui',{view:'list'}],['ui',{language:'swiftui'}],['ui',{unit:'pt'}]]);
  const html=render(ui.DevCodePreferences,p);for(const language of ['css','swiftui','uikit','compose','xml','json'])assert.ok(html.includes(`value="${language}"`));
});
test('retained search uses current exact input string without refs, focus replacement or version keys',()=>{
  const a=actions(),p=props(snapshot({inspector:{tab:'plugins'}}),a),tree=ui.DevPlugins(p),input=find(tree,node=>node.type==='input');
  input.props.onChange(event({currentTarget:{value:'  LiNt < >  '}}));assert.deepEqual(a.calls,[['ui',{query:'  LiNt < >  '}]]);assert.equal(input.props.autoComplete,'off');assert.equal(input.key,null);
});
test('pending/capability denial disables native action buttons without inferring readonly from visibility',()=>{
  const p=props(snapshot({inspector:{canCopyCode:false,canCopyLink:false,canCopyColors:false}}));p.pending=true;
  const html=render(ui.DevModeInspector,p);assert.ok((html.match(/disabled=""/g)||[]).length>=7);
  const plugins=render(ui.DevModeInspector,{...p,snapshot:snapshot({inspector:{tab:'plugins',canRunPlugin:false}})});assert.equal((plugins.match(/disabled=""/g)||[]).length,4);
});
test('Ready scalar hierarchy preserves every descendant, order, roles, native status and shared vector glyph',()=>{
  const html=render(ui.DevModeReadySidebar,props());assert.equal((html.match(/role="treeitem"/g)||[]).length,4);assert.equal((html.match(/role="group"/g)||[]).length,2);
  assert.match(html,/aria-label="Ready for development"/);assert.match(html,/aria-level="3"/);assert.match(html,/--dev-ready-depth:2/);assert.match(html,/Ready &lt;frame&gt;/);assert.match(html,/data-status="ready">Ready/);assert.match(html,/data-status="completed">Completed/);assert.match(html,/d="M0 0L20 15"/);assert.match(html,/viewBox="0 0 20 15"/);
  const order=['root','child','vector','complete'].map(id=>html.indexOf(`data-node-id="${id}"`));assert.deepEqual([...order].sort((a,b)=>a-b),order);assert.match(html,/dev-ready-row is-selected/);
});
for(const empty of ['no-page','no-ready'])test(`Ready ${empty} branch has exact native empty text and no selection targets`,()=>{
  const html=render(ui.DevModeReadySidebar,props(snapshot({ready:{empty,rows:[]}})));
  assert.match(html,new RegExp(empty==='no-page'?'No page selected':'Nothing is ready yet'));assert.ok(!html.includes('data-node-id'));
});
test('Ready invisible does not paint a root or retain hidden rows',()=>assert.equal(render(ui.DevModeReadySidebar,props(snapshot({ready:{visible:false}}))),''));

test('pointer consumes exactly one prepared command/version even after a changed render',async()=>{
  events.reset();const a=actions(),first=events.DevActionButton({command:{kind:'copy-code'},version:7,actions:a});events.flush();first.props.onPointerDown(event());
  events.rerender();const next=events.DevActionButton({command:{kind:'copy-link'},version:8,actions:a});next.props.onClick(event());next.props.onClick(event());
  assert.deepEqual(a.calls,[['begin',{kind:'copy-code'},7],['run',{kind:'copy-code'},7,'receipt-1']]);
});
test('rejected pointer preparation never acquires a fresh click lease',()=>{
  events.reset();const a=actions({accepted:false}),button=events.DevActionButton({command:{kind:'copy-code'},version:7,actions:a});events.flush();button.props.onPointerDown(event());button.props.onClick(event());assert.deepEqual(a.calls,[['begin',{kind:'copy-code'},7]]);
});
test('unprepared pointer click is denied but explicit keyboard click uses its render version',()=>{
  events.reset();const a=actions(),button=events.DevActionButton({command:{kind:'copy-code'},version:7,actions:a});events.flush();button.props.onClick(event());button.props.onClick(event({detail:0}));assert.deepEqual(a.calls,[['run',{kind:'copy-code'},7,undefined]]);
});
test('pointercancel and unmount retire only the retained exact receipt once',()=>{
  events.reset();const a=actions(),button=events.DevActionButton({command:{kind:'copy-code'},version:7,actions:a}),cleanup=events.flush();button.props.onPointerDown(event());button.props.onPointerCancel(event());button.props.onClick(event());cleanup();assert.deepEqual(a.calls,[['begin',{kind:'copy-code'},7],['cancel','receipt-1']]);
  events.reset();const b=actions(),second=events.DevActionButton({command:{kind:'copy-colors'},version:9,actions:b}),unmount=events.flush();second.props.onPointerDown(event());unmount();second.props.onClick(event());assert.deepEqual(b.calls,[['begin',{kind:'copy-colors'},9],['cancel','receipt-1']]);
});
test('replacement pointer intent cancels the previous receipt before its new preparation',()=>{
  events.reset();const a=actions(),button=events.DevActionButton({command:{kind:'copy-code'},version:7,actions:a});events.flush();button.props.onPointerDown(event());button.props.onPointerDown(event());button.props.onClick(event());assert.deepEqual(a.calls,[['begin',{kind:'copy-code'},7],['cancel','receipt-1'],['begin',{kind:'copy-code'},7],['run',{kind:'copy-code'},7,'receipt-2']]);
});
test('secondary/middle pointer events never prepare a primary button intent',()=>{
  events.reset();const a=actions(),button=events.DevActionButton({command:{kind:'copy-code'},version:7,actions:a});events.flush();button.props.onPointerDown(event({button:2}));button.props.onPointerDown(event({button:1}));button.props.onClick(event());assert.deepEqual(a.calls,[]);
});
test('disabled successor cancels a held pointer receipt instead of executing it',()=>{
  events.reset();const a=actions(),button=events.DevActionButton({command:{kind:'copy-code'},version:7,actions:a});events.flush();button.props.onPointerDown(event());events.rerender();const disabled=events.DevActionButton({command:{kind:'copy-code'},version:8,actions:a,disabled:true});disabled.props.onClick(event());assert.deepEqual(a.calls,[['begin',{kind:'copy-code'},7],['cancel','receipt-1']]);
});
for(const modifiers of [{metaKey:true},{ctrlKey:true},{shiftKey:true},{metaKey:true,shiftKey:true}])test(`Ready primary intent preserves initiating modifiers ${JSON.stringify(modifiers)}`,()=>{
  events.reset();const a=actions(),p=props(snapshot(),a),row=events.DevReadyTreeRow({row:p.snapshot.ready.rows[0],...p});events.flush();row.props.onPointerDown(event(modifiers));row.props.onClick(event());
  const command={kind:'ready-select',id:'root',additive:!!(modifiers.metaKey||modifiers.ctrlKey),range:!!modifiers.shiftKey};assert.deepEqual(a.calls,[['begin',command,7],['run',command,7,'receipt-1']]);
});
test('Ready keyboard selection directly fences its render version and exact keyboard modifiers',()=>{
  events.reset();const a=actions(),p=props(snapshot(),a),row=events.DevReadyTreeRow({row:p.snapshot.ready.rows[1],...p});events.flush();row.props.onClick(event({detail:0,shiftKey:true}));assert.deepEqual(a.calls,[['run',{kind:'ready-select',id:'child',additive:false,range:true},7,undefined]]);
});
test('Ready context menu cancels held select and sends only exact row/client coordinates/version',()=>{
  events.reset();const a=actions(),p=props(snapshot(),a),row=events.DevReadyTreeRow({row:p.snapshot.ready.rows[0],...p});events.flush();row.props.onPointerDown(event());const menu=event({clientX:177.5,clientY:244.25});row.props.onContextMenu(menu);
  assert.deepEqual(a.calls,[['begin',{kind:'ready-select',id:'root',additive:false,range:false},7],['cancel','receipt-1'],['run',{kind:'ready-context-menu',id:'root',x:177.5,y:244.25},7,undefined]]);assert.equal(menu.prevented,1);assert.equal(menu.stopped,1);
});
test('Ready right pointer prepares exact context intent, never selection or a fresh late capture',()=>{
  events.reset();const a=actions(),p=props(snapshot(),a),row=events.DevReadyTreeRow({row:p.snapshot.ready.rows[0],...p});events.flush();row.props.onPointerDown(event({button:2}));row.props.onContextMenu(event({button:2,clientX:200,clientY:300}));row.props.onContextMenu(event({button:2}));assert.deepEqual(a.calls,[['begin',{kind:'ready-context-menu',id:'root',x:120,y:250},7],['run',{kind:'ready-context-menu',id:'root',x:120,y:250},7,'receipt-1']]);
});
test('Ready denied right-pointer preparation cannot retry through contextmenu',()=>{
  events.reset();const a=actions({accepted:false}),p=props(snapshot(),a),row=events.DevReadyTreeRow({row:p.snapshot.ready.rows[0],...p});events.flush();row.props.onPointerDown(event({button:2}));row.props.onContextMenu(event({button:2}));assert.deepEqual(a.calls,[['begin',{kind:'ready-context-menu',id:'root',x:120,y:250},7]]);
});
test('Atomic source has no injected HTML, native records, version keys or UI animation loop',async()=>{
  for(const path of ['../atoms/DevActionButton.tsx','../molecules/DevPlugins.tsx','./DevModeInspector.tsx','./DevModeReadySidebar.tsx']){
    const source=await readFile(new URL(path,import.meta.url),'utf8');assert.ok(!source.includes('dangerouslySetInnerHTML'));assert.ok(!source.includes('requestAnimationFrame'));assert.ok(!source.includes('key={snapshot.version}'));assert.ok(!source.includes('nodeById'));
  }
});
