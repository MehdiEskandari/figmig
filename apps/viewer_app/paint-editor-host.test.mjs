import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {readFileSync} from 'node:fs';
import {viewerFunctionSource} from './viewer-app/viewer-function-test-support.mjs';
import {scrubStep} from './viewer-app/numeric-scrub-utils.js';
const {outputFiles}=await build({stdin:{contents:`export * from './src/features/paint-editor/dom-controller';export * from './src/features/paint-editor/dom-policy';export * from './src/features/paint-editor/store';`,resolveDir:new URL('.',import.meta.url).pathname},bundle:true,write:false,platform:'node',format:'esm'});
const api=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const source=readFileSync(new URL('./viewer-app.js',import.meta.url),'utf8');
const native=(name,env)=>Function('env',`with(env){return (${viewerFunctionSource(source,name)});}`)(env);
class Events {
 listeners=new Map();
 addEventListener(type,listener){const set=this.listeners.get(type)||new Set();set.add(listener);this.listeners.set(type,set);}
 removeEventListener(type,listener){this.listeners.get(type)?.delete(listener);}
 emit(type,fields={}){const event={type,key:'',button:0,pointerId:7,clientX:60,clientY:50,shiftKey:false,altKey:false,isComposing:false,prevented:0,stopped:0,preventDefault(){this.prevented++;},stopPropagation(){this.stopped++;},stopImmediatePropagation(){this.stopped++;},composedPath(){const path=[];let current=this.target;while(current){path.push(current);current=current.parent;}return path;},...fields};for(const listener of [...(this.listeners.get(type)||[])])listener(event);return event;}
 count(){return [...this.listeners.values()].reduce((sum,set)=>sum+set.size,0);}
}
class Element extends Events {
 constructor(doc,tag='div',attrs={}){super();this.ownerDocument=doc;this.tagName=tag.toUpperCase();this.attrs={...attrs};this.children=[];this.parent=null;this.isConnected=true;this.hidden=false;this.disabled=false;this.tabIndex=0;this.value='';this.captured=new Set();this.rect={left:20,top:20,width:200,height:100};this.focusCalls=0;this.releaseCalls=0;}
 append(child){child.parent=this;this.children.push(child);}
 remove(){this.isConnected=false;if(this.parent)this.parent.children=this.parent.children.filter(c=>c!==this);}
 getAttribute(key){return this.attrs[key]??null;}setAttribute(key,value){this.attrs[key]=String(value);}
 contains(other){return other===this||this.children.some(c=>c.contains(other));}
 matches(selector){return selector.split(',').some(raw=>{let s=raw.trim();if(s.includes(':not([disabled])')){if(this.disabled)return false;s=s.replace(':not([disabled])','');}if(s.includes(':not([tabindex="-1"])')){if(this.tabIndex===-1)return false;s=s.replace(':not([tabindex="-1"])','');}if(s==='[hidden]')return this.hidden;
 const tag=s.match(/^[a-z]+/i)?.[0];if(tag&&this.tagName!==tag.toUpperCase())return false;const classes=[...s.matchAll(/\.([a-z0-9-]+)/gi)].map(m=>m[1]);if(classes.some(cls=>!String(this.attrs.class||'').split(' ').includes(cls)))return false;
 for(const [,key,value]of s.matchAll(/\[([^\]=]+)(?:="([^"]*)")?\]/g)){if(key==='tabindex'){if(value!==undefined&&String(this.tabIndex)!==value)return false;continue;}if(key==='hidden'){if(!this.hidden)return false;continue;}if(this.attrs[key]===undefined||value!==undefined&&String(this.attrs[key])!==value)return false;}return true;});}
 closest(selector){let element=this;while(element){if(element.matches(selector))return element;element=element.parent;}return null;}
 querySelectorAll(selector){const parts=selector.trim().split(/\s+(?=(?:[^"]*"[^"]*")*[^"]*$)/);const all=this.children.flatMap(c=>[c,...c.querySelectorAll('*')]);return all.filter(c=>{if(selector==='*')return true;if(parts.length===1)return c.matches(selector);const last=parts.at(-1);return c.matches(last)&&c.parent?.closest(parts.slice(0,-1).join(' '));});}
 querySelector(selector){return this.querySelectorAll(selector)[0]||null;}
 getBoundingClientRect(){return {...this.rect,right:this.rect.left+this.rect.width,bottom:this.rect.top+this.rect.height};}getClientRects(){return this.isConnected&&!this.hidden?[this.rect]:[];}
 focus(){this.ownerDocument.activeElement=this;this.focusCalls++;}select(){this.selected=true;}scrollIntoView(){this.scrolled=true;}
 click(){this.clicked=(this.clicked||0)+1;}setPointerCapture(id){this.captured.add(id);}hasPointerCapture(id){return this.captured.has(id);}releasePointerCapture(id){this.captured.delete(id);this.releaseCalls++;}
}
function fixture(){
 const win=new Events(),doc=new Events(),frames=new Map();let frameId=0,sequence=0,generation=0;
 win.innerWidth=1200;win.innerHeight=900;win.requestAnimationFrame=fn=>{frames.set(++frameId,fn);return frameId;};win.cancelAnimationFrame=id=>frames.delete(id);
 doc.body=new Element(doc,'body');doc.activeElement=doc.body;doc.createElement=tag=>new Element(doc,tag);
 const root=new Element(doc),main=new Element(doc,'div',{'data-paint-host-surface':'main'}),dialog=new Element(doc,'div',{'data-paint-editor-root':'true',role:'dialog'});doc.body.append(root);root.append(main);main.append(dialog);
 const stop=new Element(doc,'div',{'data-paint-host-surface':'stop'}),stopDialog=new Element(doc,'div',{'data-paint-editor-root':'true',role:'dialog'});root.append(stop);stop.append(stopDialog);
 const trigger=new Element(doc,'button'),outside=new Element(doc,'button');doc.body.append(trigger);doc.body.append(outside);
 const tokens=new Map(),calls=[],errors=[],views=[];
 const snapshot=(ui={},index=null)=>({target:{collection:'fills',sourceIndex:0,gradientStopIndex:index},metrics:{width:240,height:index===null?444:496,bottomGap:16},color:{hue:{value:179},alpha:{value:45}},media:{adjustments:[{key:'exposure',min:-100,max:100,step:1,value:0}]},gradient:{stops:[{index:0,position:.3333,opacity:.4567},{index:1,position:1,opacity:1}]},nested:{providerViewer:null},ui});
 const store=api.createPaintEditorStore({report:error=>errors.push(error)}),state=()=>store.getState();
 const engine={open(){const token=`editor:${++sequence}`;tokens.set(token,generation);return token;},isCurrent(token){return tokens.get(token)===generation;},read(token,ui){return snapshot(ui);},readNested(token,ui,index){return snapshot(ui,index);},close(token,reason){calls.push(['close',token,reason]);tokens.delete(token);},begin(token,control,kind,op){assert.equal(op.isCurrent(),true);calls.push(['begin',token,control,kind]);return{token:`edit:${++sequence}`,value:control.field==='opacity'?'45.67':'336699'};},preview(token,edit,value,op){assert.equal(op.isCurrent(),true);calls.push(['preview',token,value]);return{accepted:true,valid:true};},finish(token,edit,reason){calls.push(['finish',token,reason]);return{status:reason.includes('cancel')?'cancelled':'committed',accepted:true};},execute(token,command,op){calls.push(['execute',token,command]);return{accepted:op.isCurrent(),...(command.kind==='select-tab'?{ui:{tab:command.tab}}:{})};},request(token,request,op){calls.push(['request',token,request,op]);return Promise.resolve(true);}};
 const ports={placement(){calls.push(['placement']);return{left:600,top:300};},returnFocus(){calls.push(['return']);return trigger;},surface(...args){calls.push(['surface',...args]);}};
 state().connect(engine);
 const controller=api.createPaintEditorDomController({store,root,document:doc,window:win,ports,onView:view=>views.push(view)});
 const open=()=>{state().open({collection:'fills',index:0});return controller.callbacks(state().editorToken);};
 const element=(attrs={},parent=dialog,tag='div')=>{const el=new Element(doc,tag,attrs);parent.append(el);return el;};
 const event=(target,extra={})=>({key:'',button:0,pointerId:7,clientX:60,clientY:50,shiftKey:false,altKey:false,ctrlKey:false,metaKey:false,nativeEvent:{isComposing:false},target,currentTarget:target,preventDefault(){},...extra});
 const flush=()=>{const queued=[...frames.values()];frames.clear();queued.forEach(fn=>fn());};
 return{store,state,engine,controller,ports,win,doc,root,main,dialog,stopDialog,trigger,outside,calls,errors,views,frames,open,element,event,flush,retire(){generation++;state().publish();},dispose:()=>controller.dispose()};
}

test('terminal Pencil Libraries restores the captured fallback after its opening row is removed',()=>{
 const h=fixture(),read=h.engine.read,fallback=h.element({},h.doc.body,'button');
 h.engine.read=(token,ui)=>({...read(token,ui),target:{collection:'designPencilStrokes',sourceIndex:2,gradientStopIndex:null}});
 h.ports.returnFocus=()=>h.trigger.isConnected?h.trigger:fallback;
 h.state().open({collection:'designPencilStrokes',index:2});const cb=h.controller.callbacks(h.state().editorToken);h.flush();
 h.engine.execute=(_token,command,operation)=>{assert.equal(command.kind,'library-selection');assert.equal(operation.isCurrent(),true);h.trigger.remove();return {accepted:true,closed:true};};
 cb.command({kind:'library-selection',entryType:'style',id:'short-style'});assert.equal(h.state().editorToken,null);h.flush();
 assert.equal(h.doc.activeElement,fallback);assert.deepEqual(h.errors,[]);h.dispose();
});

test('terminal Pencil Libraries cannot steal focus from a newer outside or picker owner',()=>{
 for(const replacement of ['outside','picker']){
  const h=fixture(),read=h.engine.read;
  h.engine.read=(token,ui)=>({...read(token,ui),target:{collection:'designPencilStrokes',sourceIndex:0,gradientStopIndex:null}});
  h.state().open({collection:'designPencilStrokes',index:0});const cb=h.controller.callbacks(h.state().editorToken);h.flush();
  h.engine.execute=()=>({accepted:true,closed:true});cb.command({kind:'library-selection',entryType:'variable',id:'color'});
  if(replacement==='outside')h.outside.focus();else h.open();h.flush();
  assert.equal(h.doc.activeElement,replacement==='outside'?h.outside:h.dialog);assert.deepEqual(h.errors,[]);h.dispose();
 }
});

test('cold host owns no placement or focus reads; opening places once per publication and guarded autofocus',()=>{
 const h=fixture();assert.deepEqual(h.calls,[]);h.open();assert.deepEqual(h.controller.getView().main,{left:600,top:300,availableHeight:584});assert.deepEqual(h.controller.getView().stop,{left:360,top:388,availableHeight:496});h.flush();assert.equal(h.doc.activeElement,h.dialog);h.dispose();assert.equal(h.win.count(),0);assert.equal(h.doc.count(),0);assert.equal(h.frames.size,0);
});

test('choosing a disappearing picker menu row restores its trigger without stealing a newer outside focus or retired lease',()=>{
 for(const replacement of ['none','outside','retired']){
  const h=fixture(),cb=h.open(),format=h.element({'aria-label':'Color format'},h.dialog,'button');h.flush();
  cb.updateUi({modelMenuOpen:true});const option=h.element({class:'design-color-model-option'},h.dialog,'button');option.focus();
  cb.updateUi({model:'rgb',modelMenuOpen:false});option.remove();h.doc.body.focus();
  if(replacement==='outside')h.outside.focus();if(replacement==='retired')h.retire();h.flush();
  assert.equal(h.doc.activeElement,replacement==='none'?format:replacement==='outside'?h.outside:h.doc.body);
  assert.deepEqual(h.errors,[]);h.dispose();
 }
});

test('Escape on an already closed picker menu trigger reaches the enclosing dialog and restores the entrance',()=>{
 const h=fixture(),cb=h.open(),format=h.element({'aria-label':'Color format'},h.dialog,'button');h.flush();format.focus();
 assert.equal(cb.menuKey('model',h.event(format,{key:'Escape'})),true);assert.equal(h.state().editorToken,null);
 h.flush();assert.equal(h.doc.activeElement,h.trigger);assert.equal(h.calls.filter(call=>call[0]==='close').length,1);h.dispose();
});

test('shared host uses native hue gutters, spectrum orientation and one pointer terminal',()=>{
 const h=fixture(),cb=h.open(),el=h.element();assert.equal(cb.pointer({kind:'hue'},h.event(el)),true);assert.equal(h.calls.find(c=>c[0]==='preview')[2],28/176);assert.equal(el.hasPointerCapture(7),true);
 h.win.emit('pointermove',{pointerId:8,clientX:220});assert.equal(h.calls.filter(c=>c[0]==='preview').length,1);
 h.win.emit('pointermove',{pointerId:7,clientX:208});assert.equal(h.calls.filter(c=>c[0]==='preview').at(-1)[2],1);
 h.win.emit('pointerup',{pointerId:7});h.win.emit('pointerup',{pointerId:7});assert.deepEqual(h.calls.filter(c=>c[0]==='finish').map(c=>c[2]),['pointer-up']);assert.equal(el.releaseCalls,1);assert.equal(el.count(),0);h.dispose();
});

test('pointer cancellation, lost capture, blur and teardown release only the current gesture',()=>{
 for(const reason of ['pointercancel','lostpointercapture','blur','dispose']){const h=fixture(),cb=h.open(),el=h.element();cb.pointer({kind:'alpha'},h.event(el));
 if(reason==='lostpointercapture')el.emit(reason);else if(reason==='dispose')h.dispose();else h.win.emit(reason);
 assert.equal(el.hasPointerCapture(7),false);assert.deepEqual(h.calls.filter(c=>c[0]==='finish').map(c=>c[2]),['pointer-cancel'],reason);h.win.emit('pointerup');assert.equal(h.calls.filter(c=>c[0]==='finish').length,1);h.dispose();}
});

test('source retirement and same-target reopen fence stale callbacks, captures and queued focus',()=>{
 const h=fixture(),old=h.open(),el=h.element();old.pointer({kind:'spectrum'},h.event(el));h.retire();assert.equal(h.state().editorToken,null);assert.equal(el.hasPointerCapture(7),false);h.outside.focus();h.flush();assert.equal(h.doc.activeElement,h.outside);const before=h.calls.length;old.command({kind:'gradient-reverse'});old.field({kind:'field',field:'hex'},{kind:'focus',event:h.event(el)});assert.equal(h.calls.length,before);
 const fresh=h.open();old.close();assert.ok(h.state().editorToken);fresh.close();h.dispose();
});

test('ordinary fields and IME use one actual typed edit; invalid/rejected terminal never changes focus',()=>{
 const h=fixture(),cb=h.open(),input=h.element({},h.dialog,'input'),control={kind:'field',field:'hex'};h.flush();input.focus();cb.field(control,{kind:'focus',event:h.event(input)});cb.field(control,{kind:'composition-start',value:'あ',event:h.event(input)});cb.field(control,{kind:'input',value:'あ',composing:true});assert.equal(h.calls.some(c=>c[0]==='preview'),false);cb.field(control,{kind:'composition-end',value:'112233',event:h.event(input)});assert.equal(h.calls.filter(c=>c[0]==='preview').at(-1)[2],'112233');
 cb.field(control,{kind:'key',event:h.event(input,{key:'Enter'})});cb.field(control,{kind:'blur',event:h.event(input)});assert.equal(h.calls.filter(c=>c[0]==='finish').length,1);h.flush();assert.equal(h.doc.activeElement,h.dialog);
 cb.field(control,{kind:'focus',event:h.event(input)});input.focus();h.engine.finish=()=>({status:'rejected',accepted:false});cb.field(control,{kind:'key',event:h.event(input,{key:'Enter'})});h.flush();assert.equal(h.doc.activeElement,input);h.dispose();
});

test('nested gradient controls, commands, requests and drafts carry explicit scope without borrowing parent edit',()=>{
 const h=fixture(),parent=h.open();h.state().updateUi({gradientStopColorOpen:1});const nested=h.controller.callbacks(h.state().editorToken,1),input=h.element({},h.stopDialog,'input');nested.field({kind:'field',field:'hex'},{kind:'focus',event:h.event(input)});nested.field({kind:'field',field:'hex'},{kind:'input',value:'445566',composing:false});
 assert.deepEqual(h.state().edit.control,{kind:'field',field:'hex',gradientStopIndex:1});assert.equal(api.paintDraftForSurface(h.state().edit),null);assert.equal(api.paintDraftForSurface(h.state().edit,0),null);assert.deepEqual(api.paintDraftForSurface(h.state().edit,1).control,{kind:'field',field:'hex'});
 nested.command({kind:'swatch',color:'#ffffff',opacity:1});nested.selectTab('libraries');nested.request({kind:'eyedropper'});assert.equal(h.calls.filter(c=>c[0]==='execute').every(c=>c[2].gradientStopIndex===1),true);assert.equal(h.calls.find(c=>c[0]==='request')[2].gradientStopIndex,1);
 h.state().updateUi({gradientStopColorOpen:null});const count=h.calls.length;nested.command({kind:'gradient-reverse'});assert.equal(h.calls.length,count);parent.command({kind:'gradient-reverse'});assert.equal(h.calls.at(-2)?.[0]==='execute'||h.calls.some(c=>c[0]==='execute'&&c[2].kind==='gradient-reverse'&&c[2].gradientStopIndex===undefined),true);h.dispose();
});

test('gradient input starts as real text focus and activates captured scrub only past native threshold',()=>{
 const h=fixture(),cb=h.open(),input=h.element({},h.dialog,'input'),control={kind:'gradient-field',field:'position',stopIndex:0};cb.pointer(control,h.event(input,{clientX:80}));assert.equal(h.state().edit,null);cb.field(control,{kind:'focus',event:h.event(input)});assert.equal(h.state().edit.pointerId,null);h.win.emit('pointermove',{clientX:81});assert.equal(h.calls.some(c=>c[0]==='preview'),false);h.win.emit('pointermove',{clientX:88});assert.equal(h.state().edit.pointerId,7);assert.equal(h.calls.filter(c=>c[0]==='preview').at(-1)[2],35);h.win.emit('pointerup');assert.deepEqual(h.calls.filter(c=>c[0]==='finish').map(c=>c[2]),['blur','pointer-up']);h.dispose();
});

test('same trigger pointerdown leaves toggle semantics to native click while outside closes without focus theft',()=>{
 const h=fixture(),cb=h.open();h.flush();h.doc.emit('pointerdown',{target:h.trigger});assert.ok(h.state().editorToken);assert.equal(h.calls.some(c=>c[0]==='close'),false);cb.close();h.flush();assert.equal(h.doc.activeElement,h.trigger);
 h.open();h.flush();h.outside.focus();h.doc.emit('pointerdown',{target:h.outside});assert.equal(h.state().editorToken,null);h.flush();assert.equal(h.doc.activeElement,h.outside);h.dispose();
});

test('popover drag clamps screen bounds and never opens a paint transaction',()=>{
 const h=fixture(),cb=h.open(),head=h.element();h.dialog.rect={left:600,top:300,width:240,height:444};assert.equal(cb.drag(h.event(head,{clientX:620,clientY:310})),true);h.win.emit('pointermove',{clientX:2000,clientY:2000});assert.deepEqual(h.controller.getView().main,{left:948,top:440,availableHeight:444});h.win.emit('pointerup');assert.equal(h.calls.some(c=>c[0]==='begin'),false);assert.equal(head.hasPointerCapture(7),false);h.dispose();
});

test('file chooser survives OS blur, changes only the captured scope and is removed on retirement',async()=>{
 const h=fixture(),cb=h.open();cb.surface('upload-image');let input=h.root.children.find(c=>c.tagName==='INPUT');assert.equal(input.accept,'image/*');assert.equal(input.clicked,1);h.win.emit('blur');assert.equal(input.isConnected,true);input.files=[{name:'private.png'}];input.emit('change');assert.equal(input.isConnected,false);assert.equal(h.calls.find(c=>c[0]==='request')[2].file.name,'private.png');await Promise.resolve();
 cb.surface('upload-video');input=h.root.children.find(c=>c.tagName==='INPUT');h.retire();assert.equal(input.isConnected,false);input.files=[{name:'retired.mp4'}];input.emit('change');assert.equal(h.calls.filter(c=>c[0]==='request').length,1);h.dispose();
});

test('native gradient scrub, media slider and opacity arrow policies match installed UI math',()=>{
 const h=fixture(),snapshot=h.state();h.open();const projected=h.state().snapshot,utils={clamp:api.clamp};
 const rect={left:10,top:10,width:160,height:20},input={value:'0',min:'-100',max:'100',step:'1',getBoundingClientRect:()=>rect};const media=native('mediaAdjustmentSliderValueFromPointer',{utils});
 for(const x of [-20,10,33,90,170,400])assert.equal(api.paintPointerValue({kind:'media-adjustment',field:'exposure'},rect,{clientX:x,clientY:10},projected),media(input,x));
 for(const modifiers of [{},{shiftKey:true},{altKey:true},{shiftKey:true,altKey:true}]){let actual;const env={utils,scrubStep,CSS:{escape:value=>value},state:{colorPickerGradientFieldScrub:{pointerId:7,startX:20,initialValue:33.33,field:'position',stopIndex:0,collection:'fills',index:0},colorPickerActiveGradientStop:0},el:{designFlyoutRoot:{querySelector:()=>null}},commitGradientPickerFieldValue:(_a,_b,_c,_d,next)=>{actual=next;}};native('updateGradientFieldScrub',env)({pointerId:7,clientX:100,preventDefault(){},...modifiers});assert.equal(api.paintPointerValue({kind:'gradient-field',field:'position',stopIndex:0},rect,{clientX:100,clientY:10,...modifiers},projected,{x:20,value:33.33}),actual);}
 const opacity=native('stepColorPickerOpacityField',{utils,commitFillColorPickerFieldPreview(){}});for(const key of ['ArrowUp','ArrowDown'])for(const shiftKey of [false,true]){const target={dataset:{colorPickerField:'opacity'},value:'45.67',select(){}};opacity({key,shiftKey,altKey:true,preventDefault(){},stopPropagation(){}},target);assert.equal(api.paintOpacityArrow('45.67',key,{shiftKey}),target.value);}h.dispose();
});

test('Tab cycles actual visible controls and Escape closes nested before parent with scoped focus',()=>{
 const h=fixture(),cb=h.open(),a=h.element({},h.dialog,'button'),b=h.element({},h.dialog,'input'),hidden=h.element({},h.dialog,'button');hidden.hidden=true;h.flush();a.focus();assert.equal(cb.key(h.event(a,{key:'Tab'})),true);assert.equal(h.doc.activeElement,b);assert.equal(cb.key(h.event(b,{key:'Tab'})),true);assert.equal(h.doc.activeElement,a);assert.equal(cb.key(h.event(a,{key:'Tab',shiftKey:true})),true);assert.equal(h.doc.activeElement,b);
 h.state().updateUi({gradientStopColorOpen:1});const nested=h.controller.callbacks(h.state().editorToken,1);nested.key(h.event(h.stopDialog,{key:'Escape'}));assert.ok(h.state().editorToken);assert.equal(h.state().ui.gradientStopColorOpen,null);h.flush();assert.equal(h.doc.activeElement,h.dialog);cb.key(h.event(h.dialog,{key:'Escape'}));h.flush();assert.equal(h.doc.activeElement,h.trigger);h.dispose();
});

test('menu navigation opens through accepted UI, roves without engine writes and closes to its real trigger',()=>{
 const h=fixture(),cb=h.open(),trigger=h.element({'aria-label':'Color format'},h.dialog,'button'),panel=h.element({class:'design-color-model-menu'}),a=h.element({'aria-selected':'true'},panel,'button'),b=h.element({},panel,'button');panel.hidden=true;h.flush();trigger.focus();assert.equal(cb.menuKey('model',h.event(trigger,{key:'ArrowDown'})),true);assert.equal(h.state().ui.modelMenuOpen,true);panel.hidden=false;h.flush();assert.equal(h.doc.activeElement,a);cb.menuKey('model',h.event(a,{key:'End'}));assert.equal(h.doc.activeElement,b);assert.equal(b.scrolled,true);cb.menuKey('model',h.event(b,{key:'Enter'}));assert.equal(b.clicked,1);cb.menuKey('model',h.event(b,{key:'Escape'}));h.flush();assert.equal(h.state().ui.modelMenuOpen,false);assert.equal(h.doc.activeElement,trigger);assert.equal(h.calls.some(c=>c[0]==='begin'||c[0]==='execute'),false);h.dispose();
});

test('Escape cancels an armed pattern source before closing its captured picker',()=>{
 const h=fixture(),cb=h.open(),token=h.state().editorToken;h.state().updateUi({patternSourcePicking:true});h.flush();
 assert.equal(cb.key(h.event(h.dialog,{key:'Escape'})),true);assert.equal(h.state().ui.patternSourcePicking,false);
 assert.equal(h.state().editorToken,token);assert.equal(h.calls.some(call=>['close','begin','execute'].includes(call[0])),false);
 assert.equal(cb.key(h.event(h.dialog,{key:'Escape'})),true);h.flush();assert.equal(h.state().editorToken,null);assert.equal(h.doc.activeElement,h.trigger);h.dispose();
});

test('numeric opacity arrows retain native Alt policy and slider keys create one acknowledged step',()=>{
 const h=fixture(),cb=h.open(),input=h.element({},h.dialog,'input'),control={kind:'field',field:'opacity'};cb.field(control,{kind:'focus',event:h.event(input)});cb.field(control,{kind:'key',event:h.event(input,{key:'ArrowDown',altKey:true})});assert.equal(h.state().edit.draft,'44.67');assert.equal(input.selected,true);cb.field(control,{kind:'blur',event:h.event(input)});
 cb.sliderKey({kind:'hue'},h.event(input,{key:'ArrowRight',shiftKey:true}));assert.equal(h.calls.filter(c=>c[0]==='preview').at(-1)[2],189/359);cb.sliderKey({kind:'alpha'},h.event(input,{key:'Home'}));assert.equal(h.calls.filter(c=>c[0]==='preview').at(-1)[2],0);cb.sliderKey({kind:'media-adjustment',field:'exposure'},h.event(input,{key:'End'}));assert.equal(h.calls.filter(c=>c[0]==='preview').at(-1)[2],100);assert.deepEqual(h.calls.filter(c=>c[0]==='finish').map(c=>c[2]),['blur','pointer-up','pointer-up','pointer-up']);h.dispose();
});

test('read-only Escape is captured by its dialog and newer external focus always wins deferred restoration',()=>{
 const h=fixture(),cb=h.open(),input=h.element({},h.dialog,'input');input.readOnly=true;h.flush();input.focus();const key=h.doc.emit('keydown',{target:input,key:'Escape'});assert.equal(key.prevented,1);assert.equal(key.stopped,1);h.outside.focus();h.flush();assert.equal(h.doc.activeElement,h.outside);assert.equal(h.state().editorToken,null);
 h.open();h.flush();cb.close();h.dispose();assert.equal(h.frames.size,0);
});

test('native stop selection and acknowledged menu commands update only the surviving UI owner',()=>{
 const h=fixture(),cb=h.open();h.state().updateUi({blendMenuOpen:true,contrastOpen:true});cb.updateUi({gradientStopColorOpen:1});assert.deepEqual(h.calls.find(c=>c[0]==='execute')[2],{kind:'gradient-select',stopIndex:1});assert.equal(h.state().ui.blendMenuOpen,false);assert.equal(h.state().ui.contrastOpen,false);
 h.state().updateUi({blendMenuOpen:true});h.engine.execute=()=>false;cb.command({kind:'blend',value:'SCREEN'});assert.equal(h.state().ui.blendMenuOpen,true,'rejected command cannot close its menu');
 h.engine.execute=()=>{h.state().disconnect();return true;};cb.command({kind:'blend',value:'NORMAL'});assert.equal(h.state().editorToken,null);assert.equal(h.state().ui.blendMenuOpen,undefined);h.dispose();
});

test('pointer publication reuses entrance measurements, resize/scroll remeasure and drag does not leak source geometry',()=>{
 const h=fixture(),cb=h.open(),el=h.element();const initial=h.calls.filter(c=>c[0]==='placement').length;cb.pointer({kind:'spectrum'},h.event(el));for(let x=30;x<100;x+=10)h.win.emit('pointermove',{clientX:x});assert.equal(h.calls.filter(c=>c[0]==='placement').length,initial);h.win.emit('pointerup');h.win.emit('resize');assert.equal(h.calls.filter(c=>c[0]==='placement').length,initial+1);h.doc.emit('scroll',{target:h.outside});assert.equal(h.calls.filter(c=>c[0]==='placement').length,initial+2);h.dispose();
});

test('style description geometry uses the measured native tooltip, flips at viewport edge and retires queued work',()=>{
 const h=fixture(),cb=h.open(),row=h.element(),tip=h.element({'data-paint-editor-description-tooltip':'s'},row);row.rect={left:30,top:100,width:180,height:28};tip.rect={left:0,top:0,width:240,height:64};cb.description('s','enter',h.event(row));h.flush();assert.deepEqual(h.controller.getView().tooltip,{styleId:'s',left:218,top:82});
 cb.description('s','enter',h.event(row));cb.description('s','leave',h.event(row));h.flush();assert.equal(h.controller.getView().tooltip,null);cb.description('s','enter',h.event(row));h.retire();h.flush();assert.equal(h.controller.getView().tooltip,null);h.dispose();
});

test('host unmount cancels an owned text or IME interaction and cannot leave a native preview lease',()=>{
 for(const composing of [false,true]){const h=fixture(),cb=h.open(),input=h.element({},h.dialog,'input'),control={kind:'field',field:'hex'};cb.field(control,{kind:'focus',event:h.event(input)});if(composing)cb.field(control,{kind:'composition-start',value:'未',event:h.event(input)});h.dispose();assert.equal(h.state().edit,null);assert.deepEqual(h.calls.filter(c=>c[0]==='finish').map(c=>c[2]),['cancel']);assert.equal(h.win.count(),0);assert.equal(h.doc.count(),0);assert.equal(h.frames.size,0);}
});

test('old host cleanup and field callbacks cannot finish a newer same-token controller edit',()=>{
 for(const nextField of ['hex','opacity']){const h=fixture(),old=h.open(),input=h.element({},h.dialog,'input'),control={kind:'field',field:'hex'};old.field(control,{kind:'focus',event:h.event(input)});
 const next=api.createPaintEditorDomController({store:h.store,root:h.root,document:h.doc,window:h.win,ports:{placement:()=>({left:600,top:300}),returnFocus:()=>h.trigger},onView(){}}),cb=next.callbacks(h.state().editorToken),nextControl={kind:'field',field:nextField};cb.field(nextControl,{kind:'focus',event:h.event(input)});cb.field(nextControl,{kind:'input',value:'70',composing:false});const owned=h.state().edit,finishes=h.calls.filter(c=>c[0]==='finish').length;
 old.field(control,{kind:'blur',event:h.event(input)});old.field(control,{kind:'input',value:'stale',composing:false});assert.equal(h.state().edit,owned);h.dispose();assert.equal(h.state().edit,owned);assert.equal(h.calls.filter(c=>c[0]==='finish').length,finishes);next.dispose();assert.equal(h.state().edit,null);assert.equal(h.calls.filter(c=>c[0]==='finish').at(-1)[2],'cancel');}
});

test('field ownership follows its accepted stop reorder but never a replacement native session',()=>{
 const h=fixture(),cb=h.open(),input=h.element({},h.dialog,'input'),control={kind:'gradient-field',field:'position',stopIndex:0};cb.field(control,{kind:'focus',event:h.event(input)});h.engine.preview=()=>({accepted:true,valid:true,control:{...control,stopIndex:1}});cb.field(control,{kind:'input',value:'80',composing:false});assert.equal(h.state().edit.control.stopIndex,1);h.dispose();assert.equal(h.state().edit,null);assert.equal(h.calls.filter(c=>c[0]==='finish').at(-1)[2],'cancel');
 const other=fixture(),stale=other.open(),target=other.element({},other.dialog,'input');stale.field(control,{kind:'focus',event:other.event(target)});other.state().begin(control);const replacement=other.state().edit;other.dispose();assert.equal(other.state().edit,replacement);other.state().finish('cancel');
});

function definitionFixture(){
 const h=fixture();let current=null,sequence=0;
 const snapshot=()=>({kind:'definition',tab:'variable',rows:[],collections:[],collectionMenuOpen:false});
 const ns={isCurrent:token=>token===current,read:()=>({snapshot:snapshot(),edit:null,edits:[]}),
  input(token,control,value,options){h.calls.push(['definition-input',token,control,value,options]);return{accepted:token===current,valid:true};},
  fieldKey(token,control,event){h.calls.push(['definition-key',token,control,event]);return event.isComposing?{accepted:false,handled:false}:{accepted:token===current,handled:true,focus:{kind:'dialog'}};},
  command(token,command){h.calls.push(['definition-command',token,command]);if(token!==current)return{accepted:false};if(command.kind==='definition-close'){current=null;return{accepted:true,closed:true};}return{accepted:true};},
  close(token){if(token===current)current=null;},};
 h.engine.definition=ns;h.engine.execute=(_token,command)=>command.kind==='create-definition'?{accepted:true,definitionToken:current=`definition:${++sequence}`}:{accepted:false};
 const carrier=h.element({'data-paint-host-surface':'definition'},h.root),dialog=h.element({'data-paint-nested-definition':'true',role:'dialog'},carrier);
 const name=h.element({'data-paint-nested-field':'definition-metadata:name'},dialog,'input'),color=h.element({'data-paint-nested-field':'definition-value:color'},dialog,'input');
 const open=()=>{h.open();h.flush();h.state().execute({kind:'create-definition',entryType:'variable'});return h.controller.definitionCallbacks(h.state().definitionToken);};
 return{...h,ns,definitionDialog:dialog,name,color,definitionOpen:open,retireDefinition(){current=null;h.state().publish();}};
}
test('independent definition focus and placement survive parent retirement and own field publication',()=>{
 const h=definitionFixture(),cb=h.definitionOpen(),token=h.state().definitionToken;h.flush();assert.equal(h.doc.activeElement,h.name);assert.equal(h.name.selected,true);
 const before=h.controller.getView().definition;h.state().close();assert.equal(h.state().editorToken,null);assert.equal(h.controller.getView().definitionToken,token);assert.deepEqual(h.controller.getView().definition,before);
 h.color.focus();cb.field({kind:'definition-value',field:'color'},{kind:'input',value:'ABCDEF',composing:false});assert.equal(h.calls.at(-1)[0],'definition-input');
 assert.equal(cb.field({kind:'definition-value',field:'color'},{kind:'key',event:h.event(h.color,{key:'Enter'})}),true);h.flush();assert.equal(h.doc.activeElement,h.definitionDialog);h.dispose();
});
test('definition queued focus and callbacks retire on replacement, outside focus wins, and IME is forwarded',()=>{
 const h=definitionFixture(),old=h.definitionOpen();h.outside.focus();h.flush();assert.equal(h.doc.activeElement,h.outside);
 old.field({kind:'definition-value',field:'color'},{kind:'composition-start',value:'あ',event:h.event(h.color)});assert.equal(h.calls.at(-1).at(-1).composing,true);
 old.field({kind:'definition-value',field:'color'},{kind:'composition-end',value:'AABBCC',event:h.event(h.color)});assert.equal(h.calls.at(-1).at(-1).composing,false);
 const oldToken=h.state().definitionToken;h.retireDefinition();const count=h.calls.length;old.command({kind:'definition-add'});assert.equal(h.calls.length,count);h.flush();assert.equal(h.doc.activeElement,h.outside);
 h.definitionOpen();assert.notEqual(h.state().definitionToken,oldToken);old.command({kind:'definition-close'});assert.ok(h.state().definitionToken);h.dispose();
});
test('definition Escape restores only its accepted parent and Tab cycles definition controls',()=>{
 const h=definitionFixture(),cb=h.definitionOpen();h.flush();assert.equal(cb.key('definition',h.event(h.name,{key:'Tab'})),true);assert.equal(h.doc.activeElement,h.color);
 assert.equal(cb.key('definition',h.event(h.color,{key:'Escape'})),true);assert.equal(h.state().definitionToken,null);h.flush();assert.equal(h.doc.activeElement,h.dialog);
 const next=h.definitionOpen();h.flush();h.state().close();next.key('definition',h.event(h.name,{key:'Escape'}));h.flush();assert.equal(h.doc.activeElement,h.trigger);h.dispose();
});

test('alias search Escape belongs to its alias surface and cannot close or submit the definition',()=>{
 const h=definitionFixture(),cb=h.definitionOpen(),token=h.state().definitionToken;h.flush();
 const alias=h.element({'data-paint-nested-alias':'true',role:'dialog'},h.root),search=h.element({'data-paint-nested-field':'alias-search'},alias,'input');search.focus();
 assert.equal(cb.field({kind:'alias-search'},{kind:'key',event:h.event(search,{key:'Escape'})}),true);
 assert.equal(h.calls.filter(call=>call[0]==='definition-command').at(-1)?.[2].kind,'alias-close');
 assert.equal(h.calls.some(call=>call[0]==='definition-key'),false);assert.equal(h.state().definitionToken,token);h.flush();assert.equal(h.doc.activeElement,h.definitionDialog);h.dispose();
});

test('definition navigation keeps exact clicked anchor private and never restores old picker focus over destination',()=>{
 const h=fixture(),cb=h.open(),anchor=h.element({},h.dialog,'button'),destination=h.element({},h.doc.body,'input');
 let staged=false;h.engine.navigation={isCurrent:()=>staged,open(_token,received){assert.equal(received,anchor);staged=false;destination.focus();return true;},close(){staged=false;}};
 h.engine.execute=(_token,command,operation)=>{assert.equal(operation.anchor,anchor);assert.equal(Object.hasOwn(command,'anchor'),false);staged=true;return{accepted:true,navigationToken:'destination'};};
 cb.command({kind:'edit-definition',entryType:'style',id:'style'},anchor);h.flush();
 assert.equal(h.state().editorToken,null);assert.equal(h.doc.activeElement,destination);assert.equal(h.trigger.focusCalls,0);
 const count=h.calls.length;cb.command({kind:'edit-definition',entryType:'style',id:'style'},anchor);assert.equal(h.calls.length,count);h.dispose();
});
