import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createInspectorFillPresentation} from './viewer-app/inspector-fill-presentation.js';
import {fillReorderDestinationSourceIndex} from './inspector/fill-section.js';
import {fillStackKeyboardReorderIntent} from './viewer-app/fill-stack-keyboard-utils.js';
import {numericScrubSpeedMultiplier,numericScrubValueFromDelta} from './viewer-app/numeric-scrub-utils.js';
const {outputFiles}=await build({stdin:{contents:`export * from './src/features/inspector-fill/store';export * from './src/features/inspector-fill/policy';export * from './src/features/inspector-fill/dom-controller';`,resolveDir:new URL('.',import.meta.url).pathname},bundle:true,write:false,platform:'node',format:'esm'});
const api=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const target=(sourceIndex=0)=>({collection:'fills',sourceIndex});
const paint=(color='#ffffff',opacity=1)=>({type:'SOLID',color,opacity,visible:true});
function fixture({editable=true,node={type:'RECTANGLE',id:'node',fills:[paint('#112233',.4567),paint('#aabbcc',.7),paint('#abcdef')]}}={}){
 let record=structuredClone(node),revision=0,sequence=0,currentEdit=null,rejectFinish=false,available=true;
 const captures=new Map(),sessions=new Map(),history=[],calls=[],errors=[];
 const projector=createInspectorFillPresentation({clamp:(v,a,b)=>Math.max(a,Math.min(b,v)),paintDisplayColor:p=>p?.color||'#ffffff',paintPreviewBackground:p=>p?.color||'#ffffff',assetPreviewUrlForPaint:()=>'',colorHexToken:v=>v.replace('#','').toUpperCase(),paintKindLabel:p=>p?.type,designVariableNameForPaint:()=>'',designVariableInspectorLabel:v=>v});
 const store=api.createInspectorFillStore({report:error=>errors.push(error)}),state=()=>store.getState();
 const owns=token=>captures.get(token)===revision;
 const engine={
  capture(){calls.push(['capture']);if(!available)return null;const token=`scope:${++sequence}`;captures.set(token,revision);return token;},isCurrent:owns,
  read(token,ui){assert.equal(owns(token),true);return projector.read({active:true,node:record,editable},ui);},release(token){calls.push(['release',token]);captures.delete(token);},
  begin(token,t,field,kind,op){assert.equal(op.isCurrent(),true);const id=`session:${++sequence}`,p=record.fills[t.sourceIndex];sessions.set(id,{token,t,field,before:structuredClone(record),kind});currentEdit=id;calls.push(['begin',t,field,kind]);return{sessionToken:id,value:field==='hex'?p.color.slice(1).toUpperCase():kind==='scrub'?p.opacity:String(Math.round(p.opacity*100))};},
  preview(token,id,value,op){const s=sessions.get(id);assert.equal(op.isCurrent(),true);calls.push(['preview',s.field,value]);if(s.field==='hex'){const draft=String(value).replace(/^#/,'').toUpperCase();s.hex=draft;return{accepted:true,valid:/^[0-9A-F]{3}([0-9A-F]{3})?$/.test(draft),draft};}const n=typeof value==='number'?value:Number.parseFloat(value)/100;if(!Number.isFinite(n))return{accepted:false,valid:false};record={...record,fills:record.fills.map((p,i)=>i===s.t.sourceIndex?{...p,opacity:Math.max(0,Math.min(1,n))}:p)};revision++;captures.set(token,revision);return{accepted:true,valid:true};},
  step(token,id,direction,shift,op){const s=sessions.get(id);return this.preview(token,id,String(record.fills[s.t.sourceIndex].opacity*100+direction*(shift?10:1)),op);},
  finish(token,id,reason,op){const s=sessions.get(id);calls.push(['finish',reason,op.isCurrent()]);sessions.delete(id);currentEdit=null;if(!op.isCurrent())return{accepted:false,status:'released'};if(rejectFinish){record=s.before;return{accepted:false,status:'rejected'};}
    const cancel=reason==='cancel'||reason==='pointer-cancel'||s.field==='hex'&&reason==='escape';if(cancel){record=s.before;return{accepted:true,status:'cancelled'};}
    if(s.field==='hex'&&/^[0-9A-F]{3}([0-9A-F]{3})?$/.test(s.hex||''))record={...record,fills:record.fills.map((p,i)=>i===s.t.sourceIndex?{...p,color:'#'+s.hex}:p)};
    const changed=JSON.stringify(record)!==JSON.stringify(s.before);if(changed)history.push({before:s.before,after:structuredClone(record)});return{accepted:true,status:changed?'committed':'unchanged'};
  },
  execute(token,command,op){assert.equal(op.isCurrent(),true);calls.push(['execute',command]);if(command.kind==='reorder'){const fills=record.fills.slice(),[moved]=fills.splice(command.target.sourceIndex,1);fills.splice(command.toSourceIndex,0,moved);record={...record,fills};}return true;},
  autocomplete(token,t,raw,op){assert.equal(op.isCurrent(),true);return{formatted:{label:'#'+raw,color:'#'+raw},variables:[{id:'a',label:'Palette/A',color:'#aabbcc',enabled:true},{id:'b',label:'Unavailable',color:'#ffffff',enabled:false}]};},
  releasePicker(token){calls.push(['releasePicker',token]);},
  capturePicker(token,picker,op){assert.equal(op.isCurrent(),true);calls.push(['capturePicker',picker]);return 'captured-paint:'+token;}
 };
 return {store,state,engine,calls,history,errors,record:()=>record,connect(){state().connect(engine);return state().sectionToken;},replace(next=structuredClone(record)){record=next;revision++;},readonly(){editable=false;revision++;},unavailable(){available=false;revision++;},reject(){rejectFinish=true;},session:()=>currentEdit};
}

test('cold Fill store does no native reads; capture is scalar, detached and reuses its own acknowledged writes',()=>{
 const h=fixture();assert.deepEqual(h.calls,[]);const token=h.connect(),snapshot=h.state().snapshot;assert.deepEqual(snapshot.rows.map(r=>r.sourceIndex),[2,1,0]);assert.equal(Object.isFrozen(snapshot.rows[0].preview),true);
 const id=h.state().begin(token,target(),'opacity');h.state().input(token,id,'70');assert.equal(h.record().fills[0].opacity,.7);assert.equal(h.state().sectionToken,token);assert.equal(h.state().edit.id,id);assert.equal(snapshot.rows[2].opacity.value,.4567);assert.equal(h.calls.filter(c=>c[0]==='capture').length,1);
 assert.equal(h.state().finish(token,id,'enter').status,'committed');assert.equal(h.history.length,1);assert.equal(h.state().edit,null);
});

test('HEX validates without live writes, IME is deferred, native terminals retain HEX cancel versus opacity commit',()=>{
 const h=fixture(),token=h.connect(),before=structuredClone(h.record());let id=h.state().begin(token,target(),'hex');h.state().input(token,id,'未',true);assert.equal(h.calls.some(c=>c[0]==='preview'),false);h.state().composition(token,id,false);h.state().input(token,id,'abc');assert.deepEqual(h.record(),before);assert.equal(h.state().edit.draft,'ABC');h.state().finish(token,id,'escape');assert.deepEqual(h.record(),before);
 id=h.state().begin(token,target(),'hex');h.state().input(token,id,'123456');h.state().finish(token,id,'blur');assert.equal(h.record().fills[0].color,'#123456');assert.equal(h.history.length,1);
 id=h.state().begin(token,target(),'opacity');h.state().input(token,id,'60');h.state().finish(token,id,'escape');assert.equal(h.record().fills[0].opacity,.6);assert.equal(h.history.length,2);
});

test('stale blur, same source replacement and source ABA cannot mutate or roll back a replacement',()=>{
 const h=fixture(),token=h.connect(),id=h.state().begin(token,target(),'opacity');h.state().input(token,id,'20');const replacement={...h.record(),name:'remote',fills:[paint('#ff0000',.9)]};h.replace(replacement);h.state().publish();const next=h.state().sectionToken;assert.notEqual(next,token);assert.equal(h.state().input(token,id,'1'),false);assert.equal(h.state().finish(token,id,'blur'),null);assert.equal(h.record(),replacement);assert.equal(h.calls.filter(c=>c[0]==='finish').at(-1)[2],false);assert.equal(h.history.length,0);
 const id2=h.state().begin(next,target(),'opacity');h.replace(replacement);h.replace(replacement);assert.equal(h.state().input(next,id2,'30'),false);assert.equal(h.record(),replacement);
});

test('no-write field can continue; rejected terminal and reentrant command cannot acquire a new target',()=>{
 const h=fixture(),token=h.connect();h.state().begin(token,target(),'hex');assert.ok(h.state().begin(token,target(1),'hex'));h.reject();assert.equal(h.state().command(token,{kind:'remove',target:target(1)}),false);assert.equal(h.calls.some(c=>c[0]==='execute'),false);
 const fresh=fixture(),t=fresh.connect();fresh.engine.execute=()=>{assert.equal(fresh.state().begin(t,target(),'hex'),null);return true;};assert.equal(fresh.state().command(t,{kind:'remove',target:target()}),true);
});

test('read-only presentation permits source inspection but rejects every row mutation and scrub',()=>{
 const h=fixture({editable:false}),token=h.connect();assert.equal(h.state().begin(token,target(),'hex'),null);assert.equal(h.state().begin(token,target(),'opacity',1),null);
 for(const command of [{kind:'add',collection:'fills',mode:'append'},{kind:'remove',target:target()},{kind:'toggle-visibility',target:target()},{kind:'reorder',target:target(),toSourceIndex:1},{kind:'detach-variable',target:target()}])assert.equal(h.state().command(token,command),false);
 let opened;assert.equal(h.state().picker(token,{kind:'editor',target:target()},captured=>(opened=captured,true)),true);assert.match(opened,/captured-paint/);assert.equal(h.state().picker(token,{kind:'editor',target:target(90)},()=>true),false);
});

test('mixed unsupported, mixed replacement, consumed style, empty and export routes use actual projector capabilities',()=>{
 const mixed={type:'RECTANGLE',__mixedSelection:true,__mixedSelectionValues:{fills:{compatible:true,kind:'mixed'}},fills:[paint()]},h=fixture({node:mixed}),token=h.connect();assert.equal(h.state().snapshot.kind,'mixed');assert.equal(h.state().begin(token,target(),'hex'),null);assert.equal(h.state().command(token,{kind:'add',collection:'fills',mode:'append'}),false);assert.equal(h.state().command(token,{kind:'add',collection:'fills',mode:'replace'}),true);assert.equal(h.state().disclose(token,false),true);
 const style=fixture({node:{type:'RECTANGLE',fills:[paint()],fillStyleRef:'s',fillStyleName:'Surface'}}),s=style.connect();assert.equal(style.state().command(s,{kind:'remove-style',collection:'fills'}),true);assert.equal(style.state().disclose(s,false),false);
 const empty=fixture({node:{type:'FRAME',fills:[]}}),e=empty.connect();assert.equal(empty.state().snapshot.kind,'empty');assert.equal(empty.state().disclose(e,true),false);
 const frame=fixture({node:{type:'FRAME',fills:[paint()],exportSettings:[{}]}}),f=frame.connect();assert.equal(frame.state().command(f,{kind:'export-visibility',checked:false}),true);assert.equal(h.state().command(token,{kind:'export-visibility',checked:false}),false);
});

test('autocomplete is scoped, wraps without changing input, revalidates variable capability and accepts raw only on Enter',()=>{
 const h=fixture(),token=h.connect(),id=h.state().begin(token,target(),'hex');assert.equal(h.state().autocomplete.variables.length,2);h.state().moveOption(token,-1);assert.equal(h.state().activeOption,2);assert.equal(h.state().chooseOption(token,2),false);assert.equal(h.state().edit.id,id);h.state().moveOption(token,1);assert.equal(h.state().activeOption,0);h.state().input(token,id,'abcdef');assert.equal(h.state().chooseOption(token,1),true);assert.equal(h.calls.filter(c=>c[0]==='execute').at(-1)[1].variableId,'a');assert.equal(h.state().edit,null);
 const next=h.state().begin(token,target(),'hex');h.engine.autocomplete=()=>({formatted:{label:'#fff',color:'#fff'},variables:[]});assert.equal(h.state().command(token,{kind:'bind-variable',target:target(),variableId:'a'}),false);assert.ok(next);
});

test('opacity arrows finish one native step and reacquire focus session; Alt precision is not invented',()=>{
 const h=fixture(),token=h.connect(),id=h.state().begin(token,target(),'opacity');const next=h.state().step(token,id,1,true);assert.ok(next>id);assert.equal(h.history.length,1);assert.equal(h.record().fills[0].opacity,.5567);assert.equal(h.state().edit.id,next);assert.equal(h.state().finish(token,id,'blur'),null);h.state().finish(token,next,'cancel');
});

test('all display/source reorder intents match actual native helpers and preserve raw storage order',()=>{
 for(const display of [[2,1,0],[0],[3,2,1,0]])for(const from of display){for(const to of display)for(const placement of ['before','after'])assert.equal(api.fillDropIndex(display,from,to,placement),fillReorderDestinationSourceIndex(display,from,to,placement));for(const key of ['ArrowUp','ArrowDown','Home','End']){const intent=fillStackKeyboardReorderIntent(display,from,key),native=intent?fillReorderDestinationSourceIndex(display,from,intent.targetSourceIndex,intent.placement):null;assert.equal(api.fillKeyboardDestination(display,from,key),native);}}
 const h=fixture(),token=h.connect(),before=h.record().fills.map(p=>p.color);assert.equal(h.state().command(token,{kind:'reorder',target:target(0),toSourceIndex:2}),true);assert.deepEqual(h.record().fills.map(p=>p.color),[before[1],before[2],before[0]]);
});

test('precise opacity scrub matches native velocity tiers, threshold and modifier math without transform divisor',()=>{
 for(const modifiers of [{},{shiftKey:true},{altKey:true},{shiftKey:true,altKey:true}]){let motion={delta:0,weighted:0,speed:1,active:false,value:.4567},weighted=0,delta=0,active=false;for(const dx of [1,1,2,4,-8,16,-1]){weighted+=dx*numericScrubSpeedMultiplier(dx);delta+=dx;motion=api.advanceFillScrub(motion,dx,.4567,.004,modifiers);const native=numericScrubValueFromDelta({initialValue:.4567,step:.004,target:{dataset:{designAction:'paint-opacity'}}},modifiers,weighted);assert.equal(motion.value,Math.max(0,Math.min(1,native)));active=active||Math.abs(delta)>=3;assert.equal(motion.active,active);}}
});

test('captured picker rejects scope retirement between capture and actual opening',()=>{
 const h=fixture(),token=h.connect();h.engine.capturePicker=()=>{h.replace();return 'old-slot';};let calls=0;assert.equal(h.state().picker(token,{kind:'editor',target:target()},()=>{calls++;return true;}),false);assert.equal(calls,0);assert.equal(h.state().sectionToken,null);
});

test('disconnect cancels native interaction once and removes every public draft/catalog/reorder owner',()=>{
 const h=fixture(),token=h.connect(),id=h.state().begin(token,target(),'hex');h.state().input(token,id,'aabbcc');h.state().showReorder(token,{target:target(),over:1,placement:'before',dragging:true});h.state().disconnect();assert.equal(h.state().sectionToken,null);assert.equal(h.state().edit,null);assert.equal(h.state().autocomplete,null);assert.equal(h.state().reorder,null);assert.equal(h.calls.filter(c=>c[0]==='finish').length,1);assert.equal(h.calls.filter(c=>c[0]==='release').length,1);
});

class Events {
 listeners=new Map();
 addEventListener(type,listener){const set=this.listeners.get(type)||new Set();set.add(listener);this.listeners.set(type,set);}
 removeEventListener(type,listener){this.listeners.get(type)?.delete(listener);}
 emit(type,fields={}){const event={type,key:'',button:0,pointerId:7,clientX:60,clientY:50,shiftKey:false,altKey:false,isComposing:false,prevented:0,stopped:0,preventDefault(){this.prevented++;},stopPropagation(){this.stopped++;},stopImmediatePropagation(){this.stopped++;},composedPath(){const path=[];let current=this.target;while(current){path.push(current);current=current.parent;}return path;},...fields};for(const listener of [...(this.listeners.get(type)||[])])listener(event);return event;}
 count(){return [...this.listeners.values()].reduce((sum,set)=>sum+set.size,0);}
}
class Element extends Events {
 constructor(doc,tag='div',attrs={}){super();this.ownerDocument=doc;this.tagName=tag.toUpperCase();this.attrs={...attrs};this.children=[];this.parent=null;this.isConnected=true;this.hidden=false;this.disabled=false;this.tabIndex=0;this.value='';this.captured=new Set();this.rect={left:20,top:20,width:200,height:100};this.focusCalls=0;this.releaseCalls=0;this.classList={contains:name=>String(this.attrs.class||'').split(' ').includes(name),add:name=>{this.attrs.class=[...new Set([...String(this.attrs.class||'').split(' ').filter(Boolean),name])].join(' ');},remove:name=>{this.attrs.class=String(this.attrs.class||'').split(' ').filter(v=>v!==name).join(' ');}};}
 append(child){child.parent=this;this.children.push(child);}
 remove(){this.isConnected=false;if(this.parent)this.parent.children=this.parent.children.filter(c=>c!==this);}
 getAttribute(key){return this.attrs[key]??null;}removeAttribute(key){delete this.attrs[key];}setAttribute(key,value){this.attrs[key]=String(value);}
 contains(other){return other===this||this.children.some(c=>c.contains(other));}
 matches(selector){return selector.split(',').some(raw=>{let s=raw.trim();if(s.includes(':not([disabled])')){if(this.disabled)return false;s=s.replace(':not([disabled])','');}if(s.includes(':not([tabindex="-1"])')){if(this.tabIndex===-1)return false;s=s.replace(':not([tabindex="-1"])','');}if(s==='[hidden]')return this.hidden;
 const tag=s.match(/^[a-z]+/i)?.[0];if(tag&&this.tagName!==tag.toUpperCase())return false;const classes=[...s.matchAll(/\.([a-z0-9-]+)/gi)].map(m=>m[1]);if(classes.some(cls=>!String(this.attrs.class||'').split(' ').includes(cls)))return false;
 for(const [,key,value]of s.matchAll(/\[([^\]=]+)(?:="([^"]*)")?\]/g)){if(key==='tabindex'){if(value!==undefined&&String(this.tabIndex)!==value)return false;continue;}if(key==='hidden'){if(!this.hidden)return false;continue;}if(this.attrs[key]===undefined||value!==undefined&&String(this.attrs[key])!==value)return false;}return true;});}
 closest(selector){let element=this;while(element){if(element.matches(selector))return element;element=element.parent;}return null;}
 querySelectorAll(selector){const parts=selector.trim().split(/\s+(?=(?:[^"]*"[^"]*")*[^"]*$)/);const all=this.children.flatMap(c=>[c,...c.querySelectorAll('*')]);return all.filter(c=>{if(selector==='*')return true;if(parts.length===1)return c.matches(selector);const last=parts.at(-1);return c.matches(last)&&c.parent?.closest(parts.slice(0,-1).join(' '));});}
 querySelector(selector){return this.querySelectorAll(selector)[0]||null;}
 getBoundingClientRect(){return {...this.rect,right:this.rect.left+this.rect.width,bottom:this.rect.top+this.rect.height};}getClientRects(){return this.isConnected&&!this.hidden?[this.rect]:[];}
 focus(){this.ownerDocument.activeElement=this;this.focusCalls++;}blur(){if(this.ownerDocument.activeElement===this)this.ownerDocument.activeElement=this.ownerDocument.body;}select(){this.selected=true;}scrollIntoView(){this.scrolled=true;}
 click(){this.clicked=(this.clicked||0)+1;}setPointerCapture(id){this.captured.add(id);}hasPointerCapture(id){return this.captured.has(id);}releasePointerCapture(id){this.captured.delete(id);this.releaseCalls++;}
}
function domFixture(options={}){
 const h=fixture(options),win=new Events(),doc=new Events(),frames=new Map();let frameId=0;win.innerWidth=1400;win.innerHeight=900;win.requestAnimationFrame=fn=>{frames.set(++frameId,fn);return frameId;};win.cancelAnimationFrame=id=>frames.delete(id);
 doc.body=new Element(doc,'body');doc.activeElement=doc.body;doc.pointerLockElement=null;doc.exitPointerLock=()=>{doc.exits=(doc.exits||0)+1;doc.pointerLockElement=null;doc.emit('pointerlockchange');};
 const root=new Element(doc),portal=new Element(doc),outside=new Element(doc,'button');doc.body.append(root);doc.body.append(portal);doc.body.append(outside);const rows=[];
 for(const index of [2,1,0]){const row=new Element(doc,'div',{'data-inspector-fill-row':'fills','data-inspector-fill-index':index});row.rect={left:1100,top:200+(2-index)*32,width:280,height:32};const grabber=new Element(doc,'div',{'data-inspector-fill-reorder':'true'}),hex=new Element(doc,'input',{'data-inspector-fill-field':'hex'}),opacity=new Element(doc,'input',{'data-inspector-fill-field':'opacity'}),scrub=new Element(doc,'label'),swatch=new Element(doc,'button');root.append(row);for(const el of [grabber,hex,opacity,scrub,swatch])row.append(el);rows[index]={row,grabber,hex,opacity,scrub,swatch};}
 const views=[],opens=[],ports={inspectorBounds:()=>({right:1399}),openPaintEditor:(...args)=>{opens.push(args);return args[2].isCurrent();}};
 const controller=api.createInspectorFillDomController({store:h.store,root,popup:()=>portal,document:doc,window:win,ports,onView:view=>views.push(view)});const token=h.connect(),cb=controller.callbacks(token);
 const event=(element,extra={})=>({button:0,pointerId:7,clientX:100,clientY:230,movementX:0,metaKey:false,ctrlKey:false,shiftKey:false,altKey:false,nativeEvent:{isComposing:false},currentTarget:element,target:element,preventDefault(){},...extra});
 const flush=()=>{const queued=[...frames.values()];frames.clear();queued.forEach(fn=>fn());};
 return {...h,controller,token,cb,win,doc,root,portal,rows,outside,ports,opens,views,frames,event,flush,dispose:()=>controller.dispose()};
}

test('mounted-ready field callbacks select native editors, defer IME, and reject stale row input on the same section',()=>{
 const h=domFixture(),a=h.rows[0].hex,b=h.rows[1].hex;h.cb.field(target(),'hex',{kind:'focus',event:h.event(a)});assert.equal(a.selected,true);assert.equal(h.controller.getView().autocomplete.width,225);
 h.cb.field(target(),'hex',{kind:'composition-start',value:'未',event:h.event(a)});h.cb.field(target(),'hex',{kind:'input',value:'未',composing:true});assert.equal(h.calls.some(c=>c[0]==='preview'),false);h.cb.field(target(),'hex',{kind:'composition-end',value:'ABC',event:h.event(a)});assert.equal(h.state().edit.draft,'ABC');
 h.cb.field(target(1),'hex',{kind:'focus',event:h.event(b)});const owned=h.state().edit;h.cb.field(target(),'hex',{kind:'input',value:'oldrow',composing:false});assert.equal(h.state().edit,owned);h.cb.field(target(),'hex',{kind:'blur',event:h.event(a)});h.flush();assert.equal(h.state().edit,owned);h.dispose();assert.equal(h.state().edit,null);
});

test('deferred field blur never follows selection or new edit, and rejected Enter cannot blur current input',()=>{
 const h=domFixture(),input=h.rows[0].opacity;input.focus();h.cb.field(target(),'opacity',{kind:'focus',event:h.event(input)});h.cb.field(target(),'opacity',{kind:'input',value:'80',composing:false});h.reject();h.cb.field(target(),'opacity',{kind:'key',event:h.event(input,{key:'Enter'})});assert.equal(h.doc.activeElement,input);
 h.cb.field(target(),'opacity',{kind:'focus',event:h.event(input)});h.cb.field(target(),'opacity',{kind:'blur',event:h.event(input)});const replacement={type:'RECTANGLE',fills:[paint('#999999',.9)]};h.replace(replacement);h.state().publish();h.flush();assert.equal(h.record(),replacement);assert.equal(h.frames.size,0);h.dispose();
});

test('host teardown cannot cancel a newer controller edit with identical section and field',()=>{
 const h=domFixture(),input=h.rows[0].hex;h.cb.field(target(),'hex',{kind:'focus',event:h.event(input)});const newer=api.createInspectorFillDomController({store:h.store,root:h.root,popup:()=>h.portal,document:h.doc,window:h.win,ports:h.ports,onView(){}}),cb=newer.callbacks(h.token);cb.field(target(),'hex',{kind:'focus',event:h.event(input)});const id=h.state().edit.id;h.dispose();assert.equal(h.state().edit.id,id);newer.dispose();assert.equal(h.state().edit,null);assert.equal(h.win.count(),0);assert.equal(h.doc.count(),0);
});

test('opacity scrub uses precise captured start, threshold, native tiered movement and one pointer cancellation',()=>{
 const h=domFixture(),handle=h.rows[0].scrub,before=structuredClone(h.record());assert.equal(h.cb.scrub(target(),h.event(handle)),true);assert.equal(handle.hasPointerCapture(7),true);h.win.emit('pointermove',{pointerId:7,clientX:101,clientY:230});assert.equal(h.calls.some(c=>c[0]==='preview'),false);h.win.emit('pointermove',{pointerId:7,clientX:104,clientY:230});assert.equal(h.record().fills[0].opacity,.4567+(1+3*2)*.004);assert.equal(h.controller.getView().cursor.speed,2);h.win.emit('pointercancel',{pointerId:7});assert.deepEqual(h.record(),before);assert.equal(handle.hasPointerCapture(7),false);assert.equal(h.calls.filter(c=>c[0]==='finish').length,1);assert.equal(h.controller.getView().cursor,null);h.win.emit('pointerup',{pointerId:7});assert.equal(h.calls.filter(c=>c[0]==='finish').length,1);h.dispose();
});

test('pointer lock loss cancels only the owned scrub and releases late granted lock after teardown',async()=>{
 const h=domFixture(),handle=h.rows[0].scrub;let grant;handle.requestPointerLock=()=>new Promise(resolve=>grant=resolve);h.cb.scrub(target(),h.event(handle));h.win.emit('pointermove',{pointerId:7,clientX:104});h.dispose();h.doc.pointerLockElement=handle;grant();await Promise.resolve();assert.equal(h.doc.pointerLockElement,null);assert.equal(h.doc.exits,1);
 const n=domFixture(),other=n.rows[0].scrub;other.requestPointerLock=()=>{n.doc.pointerLockElement=other;n.doc.emit('pointerlockchange');return Promise.resolve();};n.cb.scrub(target(),n.event(other));n.win.emit('pointermove',{pointerId:7,clientX:104});n.doc.pointerLockElement=null;n.doc.emit('pointerlockchange');assert.equal(n.state().edit,null);assert.equal(n.calls.filter(c=>c[0]==='finish').at(-1)[1],'pointer-cancel');n.dispose();
});

test('pointer and keyboard reorder commit source indices and restore the moved grabber, cancel leaves stack unchanged',()=>{
 const h=domFixture(),handle=h.rows[0].grabber,before=h.record().fills.map(p=>p.color);h.cb.reorder(target(),h.event(handle,{clientY:280}));h.win.emit('pointermove',{clientY:199});assert.equal(h.state().reorder.over,2);h.win.emit('pointerup');assert.deepEqual(h.record().fills.map(p=>p.color),[before[1],before[2],before[0]]);h.flush();assert.equal(h.doc.activeElement,h.rows[2].grabber);
 h.cb.reorder(target(2),h.event(h.rows[2].grabber,{key:'End'}));h.flush();assert.deepEqual(h.record().fills.map(p=>p.color),before);assert.equal(h.doc.activeElement,h.rows[0].grabber);
 h.cb.reorder(target(),h.event(handle));h.win.emit('pointermove',{clientY:190});h.doc.emit('keydown',{key:'Escape'});assert.deepEqual(h.record().fills.map(p=>p.color),before);assert.equal(h.state().reorder,null);h.dispose();
});

test('picker handoff preserves private actual trigger and cleans captured resource on open or rejected consumer',()=>{
 const h=domFixture(),anchor=h.rows[0].swatch;h.cb.command({kind:'open-editor',target:target()},h.event(anchor));assert.equal(h.opens.length,1);assert.equal(h.opens[0][1],anchor);assert.equal(h.calls.filter(c=>c[0]==='releasePicker').length,1);assert.equal(h.state().edit,null);
 h.ports.openPaintEditor=()=>false;h.cb.command({kind:'open-editor',target:target()},h.event(anchor));assert.equal(h.calls.filter(c=>c[0]==='releasePicker').length,2);h.dispose();
});

test('accepted mixed replacement consumes exact post-install picker while rejected/retired commands cannot open it',()=>{
 const mixed={type:'RECTANGLE',__mixedSelection:true,__mixedSelectionValues:{fills:{compatible:true,kind:'mixed'}},fills:[paint()]};
 for(const mode of ['accepted','rejected','retired']){const h=domFixture({node:mixed}),anchor=h.rows[0].swatch;h.engine.execute=()=>{if(mode==='retired')h.replace();return{accepted:mode!=='rejected',pickerToken:'post-install-slot'};};h.cb.command({kind:'add',collection:'fills',mode:'replace'},h.event(anchor));assert.equal(h.opens.length,mode==='accepted'?1:0);assert.deepEqual(h.calls.filter(c=>c[0]==='releasePicker').map(c=>c[1]),['post-install-slot']);h.dispose();}
});

test('autocomplete arrow wraps retaining input focus; Enter binding and outside close cannot hit newer scope',()=>{
 const h=domFixture(),input=h.rows[0].hex;input.focus();h.cb.field(target(),'hex',{kind:'focus',event:h.event(input)});h.cb.field(target(),'hex',{kind:'key',event:h.event(input,{key:'ArrowDown'})});assert.equal(h.state().activeOption,1);assert.equal(h.doc.activeElement,input);h.cb.field(target(),'hex',{kind:'key',event:h.event(input,{key:'Enter'})});assert.equal(h.calls.filter(c=>c[0]==='execute').at(-1)[1].kind,'bind-variable');assert.equal(h.doc.activeElement,h.doc.body);
 h.cb.field(target(),'hex',{kind:'focus',event:h.event(input)});h.outside.focus();h.doc.emit('pointerdown',{target:h.outside});assert.equal(h.state().autocomplete,null);assert.equal(h.doc.activeElement,h.outside);h.dispose();
});

test('native preview exception releases the exact UI/native session and reports without a stuck draft',()=>{
 const h=fixture(),token=h.connect(),id=h.state().begin(token,target(),'opacity');h.engine.preview=()=>{throw Error('writer failed');};assert.equal(h.state().input(token,id,'70'),false);assert.equal(h.state().edit,null);assert.equal(h.session(),null);assert.equal(h.errors.length,1);
});

test('autocomplete row ARIA opens on focus and closes with its catalog without stale projected flags',()=>{
 const h=fixture(),token=h.connect();h.state().begin(token,target(),'hex');assert.equal(h.state().snapshot.rows.find(r=>r.sourceIndex===0).autocompleteOpen,true);h.state().closeAutocomplete(token);assert.equal(h.state().snapshot.rows.find(r=>r.sourceIndex===0).autocompleteOpen,false);
});

test('scrub fraction is never rendered as a percent text draft',()=>{
 const h=fixture(),token=h.connect(),id=h.state().begin(token,target(),'opacity',7);assert.equal(api.inspectorFillRowUi(h.state())[0].opacityDraft,undefined);h.state().previewScrub(token,id,.71);assert.equal(h.state().snapshot.rows.find(r=>r.sourceIndex===0).opacity.label,'71');assert.equal(api.inspectorFillRowUi(h.state())[0].opacityDraft,undefined);
});

test('fill opacity accepts the final unlocked release segment, with no new pointer lock request', () => {
  const h = domFixture(), handle = h.rows[0].scrub;
  let requests = 0;
  handle.requestPointerLock = () => requests++;
  h.cb.scrub(target(), h.event(handle));
  h.win.emit('pointerup', { clientX: 104, clientY: 230 });
  assert.equal(h.record().fills[0].opacity, .4567 + 4 * 4 * .004);
  assert.equal(requests, 0);
  assert.equal(h.calls.filter(c => c[0] === 'finish').length, 1);
  h.dispose();
});

test('release over a different fill row supersedes the last drag preview', () => {
  const h = domFixture(), handle = h.rows[0].grabber;
  const before = h.record().fills.map(p => p.color);
  h.cb.reorder(target(), h.event(handle, { clientY: 280 }));
  h.win.emit('pointermove', { clientY: 199 });
  assert.equal(h.state().reorder.over, 2);
  h.win.emit('pointerup', { clientY: 236 });
  assert.deepEqual(h.record().fills.map(p => p.color), [before[1], before[0], before[2]]);
  h.dispose();
});
