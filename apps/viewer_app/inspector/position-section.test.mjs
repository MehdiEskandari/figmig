import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {createInspectorPositionCommandExecutor} from '../viewer-app/inspector-position-native-commands.js';
import {createPositionTestPresentation,createPositionTestHarness,renderPositionSnapshot,POSITION_MORE} from './inspector-position-react-test-support.mjs';
const viewerSource=await readFile(new URL('../viewer-app.js',import.meta.url),'utf8');
const viewerCss=await readFile(new URL('../viewer.css',import.meta.url),'utf8');
const parent={id:'parent',type:'FRAME',layoutMode:'HORIZONTAL'};
const project=(node,overrides={},input={})=>createPositionTestPresentation({parentForInspector:()=>parent,...overrides}).read({node,...input});
const view=(node,overrides={},options={})=>renderPositionSnapshot(project(node,overrides),options);
const plain={childContext:()=>({isAutoLayoutChild:false,isAbsolute:false})};
const buttons=html=>[...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map(([,attrs,body])=>({attrs,body}));
const input=(html,label)=>html.match(new RegExp(`<input[^>]*aria-label="${label}"[^>]*>`))?.[0]||'';
const alignments=html=>buttons(html).filter(row=>/title="Align /.test(row.attrs));
function multi(nodes,overrides={},options={}){return createPositionTestPresentation(overrides).read({selection:{isMulti:true,entries:nodes.map(inspectorNode=>({movable:true,inspectorNode}))},...options});}

test('Position row labels preserve the live Figma 16px fieldset rhythm',()=>{
 assert.match(viewerCss,/\.design-position-row-label\s*\{[^}]*height:\s*16px;[^}]*padding-top:\s*2px;[^}]*display:\s*block;[^}]*font-size:\s*9px;[^}]*font-weight:\s*500;[^}]*line-height:\s*14px;/s);
});
test('inspector X/Y use authored geometry instead of effect-expanded paint bounds',()=>{
 const start=viewerSource.indexOf('function designInspectorDisplayRectForPosition(node)'),end=viewerSource.indexOf('function designInspectorRotationValue(node)',start);assert.ok(start>=0&&end>start);
 const source=viewerSource.slice(start,end);assert.match(source,/const baseRect = normalizedRenderRect\(clipRectFromNode\(node\)\);/);assert.doesNotMatch(source,/displayRectForNode\(node\)/);
});
test('single-selection Position emits the live Alignment, Position, and Rotation label sequence',()=>{
 const html=view({id:'button',parentId:'parent',rotation:0},plain);
 assert.deepEqual([...html.matchAll(/design-position-row-label">([^<]+)/g)].map(match=>match[1]),['Alignment','Position','Rotation']);
});
test('multiple selected layers retain the Rotation caption before their transform controls',()=>{
 const html=renderPositionSnapshot(multi([{id:'a',x:0,y:0},{id:'b',x:0,y:20}]));
 assert.deepEqual([...html.matchAll(/design-position-row-label">([^<]+)/g)].map(match=>match[1]),['Alignment','Position','Rotation']);assert.ok(html.indexOf('>Rotation</div>')<html.indexOf('aria-label="Rotation"'));
});
test('flow Auto Layout child disables alignment and X/Y while exposing Ignore auto layout',()=>{
 const snapshot=project({id:'child',parentId:'parent'}),html=renderPositionSnapshot(snapshot);
 assert.match(html,/role="checkbox" aria-label="Ignore auto layout" aria-checked="false"/);assert.equal(alignments(html).filter(row=>row.attrs.includes('disabled')).length,6);
 for(const label of ['X-position','Y-position'])assert.match(input(html,label),/disabled=""/);assert.doesNotMatch(html,/aria-label="Constraints"|aria-label="More actions"/);
 const h=createPositionTestHarness(snapshot);assert.equal(h.state().execute({kind:'layout-positioning',value:'ABSOLUTE'}),true);assert.deepEqual(h.calls.find(([type])=>type==='execute')[1],{kind:'layout-positioning',value:'ABSOLUTE'});h.dispose();
});
test('absolute Auto Layout child checks the toggle and enables position controls',()=>{
 const snapshot=project({id:'child',parentId:'parent',layoutPositioning:'ABSOLUTE'}),html=renderPositionSnapshot(snapshot);
 assert.match(html,/role="checkbox" aria-label="Ignore auto layout" aria-checked="true"/);for(const label of ['X-position','Y-position'])assert.doesNotMatch(input(html,label),/disabled/);assert.match(html,/aria-label="Constraints"/);assert.doesNotMatch(html,/aria-label="More actions"/);
 const h=createPositionTestHarness(snapshot);assert.equal(h.state().execute({kind:'layout-positioning',value:'FLOW'}),true);h.dispose();
});
test('component sets disable alignment without disabling transforms',()=>{
 const html=view({id:'set',type:'FRAME',kind:'COMPONENT_SET',componentPropDefs:[{id:'prop'}]}, {...plain,supportsConstraints:()=>false});
 assert.equal(alignments(html).filter(row=>row.attrs.includes('disabled')).length,6);for(const label of ['X-position','Y-position','Rotation'])assert.doesNotMatch(input(html,label),/disabled/);assert.doesNotMatch(html,/aria-label="More actions"/);
});
test('page-root selections disable alignment like Figma while retaining transforms',()=>{
 const html=view({id:'arrow',type:'LINE',nativeToolKind:'arrow',rotation:-18.43},{...plain,parentForInspector:()=>null,supportsConstraints:()=>false});
 assert.equal(alignments(html).filter(row=>row.attrs.includes('disabled')).length,6);for(const label of ['X-position','Y-position','Rotation'])assert.doesNotMatch(input(html,label),/disabled/);
});
test('page-root non-instance frames keep live Figma alignment controls enabled',()=>{
 const html=view({id:'frame',type:'FRAME',kind:'FRAME',parentId:'page'},{...plain,parentForInspector:()=>({id:'page',type:'PAGE'}),supportsConstraints:()=>false});
 assert.equal(alignments(html).length,6);assert.ok(alignments(html).every(row=>!row.attrs.includes('disabled')));
});
test('Connector keeps endpoint-safe transforms while disabling Rotate 90 right like Figma',()=>{
 const html=view({id:'connector',type:'CONNECTOR',kind:'CONNECTOR'},plain);
 assert.match(buttons(html).find(row=>row.attrs.includes('Rotate 90')).attrs,/disabled/);assert.ok(buttons(html).filter(row=>/title="Flip /.test(row.attrs)).every(row=>!row.attrs.includes('disabled')));for(const label of ['X-position','Y-position'])assert.doesNotMatch(input(html,label),/disabled/);
});
test('resolved PAGE parents also disable page-root alignment',()=>{
 const html=view({id:'node',type:'RECTANGLE',parentId:'page'},{...plain,parentForInspector:()=>({id:'page',type:'PAGE'})});assert.equal(alignments(html).filter(row=>row.attrs.includes('disabled')).length,6);
});
test('flow-positioned variants keep the Figma More actions control',()=>{
 const html=view({id:'variant',kind:'VARIANT',parentId:'parent'});for(const label of ['X-position','Y-position'])assert.match(input(html,label),/disabled/);assert.match(html,/aria-label="More actions"/);
});
test('variant-owned flow frames keep More actions while Position remains disabled',()=>{
 const html=view({id:'frame',type:'FRAME',parentId:'parent'},{variantOwner:()=>true});for(const label of ['X-position','Y-position'])assert.match(input(html,label),/disabled/);assert.match(html,/aria-label="More actions"/);
});
function assertMore(html,disabled){
 const options=buttons(html).filter(row=>/role="menuitem"/.test(row.attrs));assert.equal(options.length,3);
 const labels=['Tidy up','Distribute vertical spacing','Distribute horizontal spacing'];const shortcuts=['Control+Alt+T','Control+Alt+V','Control+Alt+H'];
 options.forEach((row,index)=>{assert.ok(row.body.includes(labels[index]));assert.ok(row.attrs.includes(`aria-keyshortcuts="${shortcuts[index]}"`));assert.ok(row.body.includes(POSITION_MORE[index][2]));assert.match(row.body,/design-select-menu-option-icon[^>]*><svg/);assert.equal(/ disabled=""/.test(row.attrs),disabled&&index===0);});
 assert.match(html,/left:455\.78125px;top:287px;width:268\.21875px/);assert.match(viewerCss,/\.design-position-more-menu \.design-select-menu-option[\s\S]*?height:\s*24px;/);
}
test('variant-owned Position More menu matches the live option order, shortcuts, disabled row, and keyed geometry',()=>{
 const snapshot=project({id:'variant',kind:'VARIANT'},plain),h=createPositionTestHarness(snapshot,{menu:'more',keyboard:true});assertMore(h.render(),true);assert.match(h.render(),/design-position-more-menu--variant-owned/);assert.equal(h.state().menu.index,1);assert.equal(h.state().chooseMenu(0),false);h.dispose();
});
test('generic multi-selection Position More menu matches live order, shortcuts, icons, and geometry',()=>{
 const html=renderPositionSnapshot(multi([{id:'a',kind:'VARIANT'},{id:'b',kind:'VARIANT'}],{variantOwner:()=>true}),{menu:'more',keyboard:true});assertMore(html,false);assert.doesNotMatch(html,/design-position-more-menu--variant-owned/);
});
test('Position More Tidy up routes through the shared dedicated tidy command',()=>{
 const choices=[],scope={scopeKey:'doc',pageId:'page',selectionKey:'nodes',available:true,editable:true};
 const execute=createInspectorPositionCommandExecutor({getContext:()=>scope,read:()=>multi([{id:'a'},{id:'b'}]),setNodeChoice:(...args)=>choices.push(args)});
 assert.equal(execute({kind:'more',action:'tidy-up'},{...scope,isCurrent:()=>true}),true);assert.deepEqual(choices,[['position-more-action','','tidy-up']]);
 assert.match(viewerSource,/if \(value === 'tidy-up'\) \{[\s\S]*tidySelectionCommand\(\);[\s\S]*return;/);
});
test('Position More uses stable typed menu ownership without rebuilding or rereading the Inspector',()=>{
 const h=createPositionTestHarness(multi([{id:'a'},{id:'b'}])),snapshot=h.state().snapshot,reads=h.calls.filter(([type])=>type==='read').length;
 h.state().openMenu('more',{left:10,right:34,top:20,bottom:44},true);h.state().menuKey('End');h.state().menuKey('Escape');assert.equal(h.state().snapshot,snapshot);assert.equal(h.calls.filter(([type])=>type==='read').length,reads);assert.equal(h.state().focus.target,'trigger');assert.equal(h.state().menu,null);h.dispose();
});
test('shared Position controls expose actual disabled and readonly accessibility states',()=>{
 const html=view({id:'flow',parentId:'parent'});assert.ok(alignments(html).every(row=>/disabled="" aria-disabled="true"/.test(row.attrs)));for(const label of ['X-position','Y-position'])assert.match(input(html,label),/disabled=""[^>]*tabindex="-1"/);
 const snapshot=project({id:'node'},plain);const vector={...snapshot,mode:'vector-point',vector:{source:'document',editing:true,editToggle:false,mirrorMode:'NONE',mirrorEnabled:true},fields:snapshot.fields.slice(0,2).map(field=>({...field,editable:false}))};
 const readonly=renderPositionSnapshot(vector);for(const label of ['X-position','Y-position'])assert.match(input(readonly,label),/readOnly="" aria-disabled="true"/);
});
test('persistent X, Y, and Rotation editors commit one captured native session through typed live Position ports',()=>{
 const h=createPositionTestHarness(project({id:'node'},plain));for(const property of ['x','y','rotation']){h.state().beginEdit(property);h.state().setDraft('42');h.state().setDraft('43');h.state().finishEdit();}
 const html=h.render();assert.equal((html.match(/design-position-field--persistent-editor/g)||[]).length,3);assert.equal((html.match(/autoComplete="off" size="1" spellCheck="false"/g)||[]).length,3);
 assert.equal(h.calls.filter(([type])=>type==='begin').length,3);assert.equal(h.calls.filter(([type])=>type==='preview').length,6);assert.equal(h.calls.filter(([type,,phase])=>type==='finish'&&phase==='commit').length,3);h.dispose();
});
test('multi selection derives X, Y, and rotation from each node instead of union bounds',()=>{
 const snapshot=multi([{id:'button',x:752,y:-618,rotation:0},{id:'toggle',x:998,y:-618,rotation:0}],{selectionBounds:()=>({x:752,y:-618,width:601,height:152})});
 assert.deepEqual(snapshot.fields.map(field=>[field.property,field.display,field.scrubbable]),[['x','Mixed',false],['y','-618',false],['rotation','0deg',true]]);assert.equal(alignments(renderPositionSnapshot(snapshot)).length,6);
});
test('mixed text flow children match Figma disabled position semantics',()=>{
 const snapshot=multi([{id:'a',parentId:'parent',x:0,y:0},{id:'b',parentId:'parent',x:50,y:0}],{nodeById:new Map([['parent',parent]])},{textSelection:true}),html=renderPositionSnapshot(snapshot);
 assert.match(html,/role="checkbox" aria-label="Ignore auto layout" aria-checked="false"/);assert.equal(alignments(html).filter(row=>row.attrs.includes('disabled')).length,6);for(const label of ['X-position','Y-position'])assert.match(input(html,label),/disabled/);assert.doesNotMatch(input(html,'Rotation'),/disabled/);assert.doesNotMatch(html,/Auto layout children follow/);
});
test('multi selection treats sub-pixel-equal values as shared and keeps typed batch edits available',()=>{
 const snapshot=multi([{id:'a',x:10,y:20,rotation:0},{id:'b',x:10.0005,y:20.0005,rotation:15}]);assert.deepEqual(snapshot.fields.map(field=>[field.property,field.display,field.editable,field.scrubbable]),[['x','10',true,false],['y','20',true,false],['rotation','Mixed',true,true]]);
 const h=createPositionTestHarness(snapshot);assert.equal(h.state().beginEdit('x'),true);h.state().setDraft('28');assert.equal(h.calls.find(([type])=>type==='preview')[2],28);h.dispose();
});
