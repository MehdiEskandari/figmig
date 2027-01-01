import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { build } from 'esbuild';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';

const source = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const installed = (name, env) => Function('env', `with(env){return (${viewerFunctionSource(source, name)});}`)(env);
const clone = value => structuredClone(value);
// Actual mounted-controller/store code with isolated DOM and engine ports.
// Its simulated acknowledgments prove only UI ownership, never native history.
const { outputFiles } = await build({ stdin: { contents:
  `export * from './src/features/paint-editor/dom-controller';export * from './src/features/paint-editor/dom-policy';export * from './src/features/paint-editor/store';`,
  resolveDir: new URL('../', import.meta.url).pathname }, bundle: true, write: false, platform: 'node', format: 'esm' });
const api = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);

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

test('active shared gradient companion retains all native bright/dark/midpoint and transparent reference samples', () => {
  const rgbaParts = color => {
    if (color.startsWith('#')) return { r: parseInt(color.slice(1, 3), 16), g: parseInt(color.slice(3, 5), 16), b: parseInt(color.slice(5, 7), 16), a: 1 };
    const [r, g, b, a = 1] = color.match(/[\d.]+/g).map(Number);return { r, g, b, a };
  };
  const companion = installed('defaultGradientCompanionColor', {
    rgbaParts, rgbaFromPreciseParts: parts => ({ r: Math.round(parts.r), g: Math.round(parts.g), b: Math.round(parts.b), a: parts.a }),
  });
  for (const [input, rgb] of [
    ['#F12345', [139, 20, 40]], ['#D9D9D9', [115, 115, 115]], ['#334455', [112, 150, 187]],
    ['#808080', [26, 26, 26]], ['#7F7F7F', [229, 229, 229]],
  ]) assert.deepEqual(companion(input), { r: rgb[0], g: rgb[1], b: rgb[2], a: 1 }, input);
  assert.deepEqual(companion('rgba(0,0,0,0.25)'), { r: 102, g: 102, b: 102, a: .25 });
});

test('active linked Style propagation replaces complete Fill/Stroke stacks and preserves every unrelated document/local field', () => {
  const old = { type: 'SOLID', color: '#123456', opacity: .4, custom: { paint: 'old' } };
  const style = { id: 'shared-style', key: 'shared', version: 'v1', name: 'Brand', styleType: 'FILL', fills: [
    { type: 'SOLID', color: '#ABCDEF', opacity: .7, colorVariableId: 'palette-alias', boundVariables: { opacity: { id: 'private-opacity' } } },
    { type: 'GRADIENT_LINEAR', opacity: .2, visible: false, gradientStops: [{ position: 0, color: '#000000' }, { position: 1, color: '#FFFFFF' }], custom: { gradient: 'keep' } },
  ] };
  const ref = { nodeId: style.id }, legacyRef = { assetId: 'shared@v1' };
  const record = (id, extra = {}) => ({ id, pageId: 'page', width: 21.95, x: 1.23456, fills: [clone(old)], strokes: [clone(old)],
    custom: { record: id }, variableBindings: [{ field: 'WIDTH', value: { aliasId: 'private-width' } }], ...extra });
  const documents = new Map([
    ['both', record('both', { fillStyleRef: ref, strokeStyleRef: legacyRef })],
    ['fill', record('fill', { fillStyleRef: legacyRef })], ['stroke', record('stroke', { strokeStyleRef: ref })],
    ['unrelated', record('unrelated', { fillStyleRef: { nodeId: 'another-style' } })], [style.id, style],
  ]);
  const state = { localObjects: [record('local-both', { kind: 'star', points: [{ x: 1, y: 2 }], fillStyleRef: ref, strokeStyleRef: legacyRef }),
    record('local-fill', { kind: 'rectangle', fillStyleRef: ref }), record('local-unrelated', { kind: 'vector' })] };
  const before = clone({ documents: [...documents.values()], locals: state.localObjects, style });
  const writes = [];
  const env = { state, clonePaintList: clone, documentRecordsEquivalent: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    syncNodeRecord: (id, next) => { writes.push(id);documents.set(id, next); },
    replaceLocalObjectsState: (next, options) => { assert.equal(options.persist, false);state.localObjects = next; } };
  Object.defineProperty(env, 'nodes', { get: () => [...documents.values()] });
  for (const name of ['styleRefLookupKey', 'styleRefMatchesNode', 'styleRefForNode', 'paintStylePatch']) env[name] = installed(name, env);
  const propagate = installed('updateLinkedNodesForStyle', env);
  assert.equal(propagate(style), 5);
  const canonicalRef = { nodeId: 'shared-style', assetId: 'shared-style' };
  function expected(prior) {
    let next = { ...prior };
    if (['both', 'fill', 'local-both', 'local-fill'].includes(prior.id)) next = { ...next, fills: clone(style.fills), fillStyleRef: canonicalRef, fillStyleName: 'Brand' };
    if (['both', 'stroke', 'local-both'].includes(prior.id)) next = { ...next, strokes: clone(style.fills), strokeStyleRef: canonicalRef, strokeStyleName: 'Brand' };
    return next;
  }
  assert.deepEqual([...documents.values()], before.documents.map(expected));
  assert.deepEqual(state.localObjects, before.locals.map(expected));assert.deepEqual(style, before.style);
  assert.deepEqual(writes.sort(), ['both', 'fill', 'stroke']);
  assert.equal(propagate(style), 0, 'an equivalent definition does not rewrite linked records');
  assert.deepEqual(writes.sort(), ['both', 'fill', 'stroke']);
  assert.equal(propagate(null), 0);
});

test('current controller owns a second Enter on root while preserving child button activation and retired callbacks', () => {
  const h = fixture(), cb = h.open(), button = h.element({}, h.dialog, 'button');h.flush();
  const before = h.calls.length;
  assert.equal(cb.key(h.event(h.dialog, { key: 'Enter' })), true);
  assert.equal(cb.key(h.event(button, { key: 'Enter' })), false);
  assert.equal(h.calls.length, before, 'this UI key requests no engine command');
  h.state().updateUi({ gradientStopColorOpen: 1 });
  const nested = h.controller.callbacks(h.state().editorToken, 1), nestedButton = h.element({}, h.stopDialog, 'button');
  assert.equal(nested.key(h.event(h.stopDialog, { key: 'Enter' })), true);
  assert.equal(nested.key(h.event(nestedButton, { key: 'Enter' })), false);
  h.retire();assert.equal(cb.key(h.event(h.dialog, { key: 'Enter' })), false);
  assert.equal(nested.key(h.event(h.stopDialog, { key: 'Enter' })), false);
  assert.deepEqual(h.errors, []);h.dispose();
});

test('current opacity policy has independent unit/Shift/Alt, clamp, percent and invalid-modifier expectations', () => {
  for (const [draft, key, modifiers, expected] of [
    ['20', 'ArrowDown', {}, '19'], ['20', 'ArrowDown', { shiftKey: true }, '10'],
    ['20', 'ArrowUp', { altKey: true }, '21'], ['20', 'ArrowDown', { shiftKey: true, altKey: true }, '10'],
    ['45.67%', 'ArrowUp', {}, '46.67'], ['.5', 'ArrowDown', {}, '0'],
    ['100', 'ArrowUp', {}, '100'], ['0', 'ArrowDown', {}, '0'],
    ['20', 'ArrowDown', { ctrlKey: true }, null], ['20', 'ArrowDown', { metaKey: true }, null],
    ['20', 'Enter', {}, null], ['bad', 'ArrowUp', {}, null], ['', 'ArrowDown', {}, null], ['2x', 'ArrowUp', {}, null],
  ]) assert.equal(api.paintOpacityArrow(draft, key, modifiers), expected, JSON.stringify({ draft, key, modifiers }));
});

test('current opacity controller keeps text selection and rejects modified or malformed arrow edits', () => {
  const h = fixture(), cb = h.open(), input = h.element({}, h.dialog, 'input'), control = { kind: 'field', field: 'opacity' };
  cb.field(control, { kind: 'focus', event: h.event(input) });
  for (const [key, modifiers, expected] of [
    ['ArrowDown', {}, '44.67'], ['ArrowDown', { shiftKey: true }, '34.67'], ['ArrowUp', { altKey: true }, '35.67'],
  ]) {
    input.selected = false;
    assert.equal(cb.field(control, { kind: 'key', event: h.event(input, { key, ...modifiers }) }), true);
    assert.equal(h.state().edit.draft, expected);assert.equal(input.selected, true);
  }
  for (const modifiers of [{ ctrlKey: true }, { metaKey: true }]) {
    const before = h.calls.length;
    assert.equal(cb.field(control, { kind: 'key', event: h.event(input, { key: 'ArrowDown', ...modifiers }) }), false);
    assert.equal(h.calls.length, before);
  }
  cb.field(control, { kind: 'input', value: 'bad', composing: false });const before = h.calls.length;
  assert.equal(cb.field(control, { kind: 'key', event: h.event(input, { key: 'ArrowUp' }) }), false);
  assert.equal(h.calls.length, before);assert.deepEqual(h.errors, []);h.dispose();
});


test('retained ordinary and creation focus helper finds the reconciled matching carrier and rejects newer owners', () => {
  for (const [collection, dataset] of [
    ['fills', { colorPickerPopover: 'fills-0' }],
    ['fills', { colorPickerPopover: 'fills-0', colorPickerGradientStopPopover: '2' }],
    ['styleVariableDraft', { colorPickerPopover: 'styleVariableDraft-0', styleVariableDraftScope: 'scope:current' }],
  ]) {
    const editor = { nodeId: 'root', collection, index: 0 }, state = { activeColorEditor: editor }, scheduled = [];
    let focused = null;
    const oldCarrier = { dataset }, replacement = { dataset, focus: options => {
      assert.deepEqual(options, { preventScroll: true });focused = replacement;
    } };
    const wrongStop = { dataset: { ...dataset, colorPickerGradientStopPopover: '3' }, focus: () => assert.fail('wrong stop') };
    const wrongScope = { dataset: { ...dataset, styleVariableDraftScope: 'other' }, focus: () => assert.fail('wrong creation scope') };
    const focus = installed('focusActiveColorEditorDialog', { state,
      window: { requestAnimationFrame: callback => scheduled.push(callback) },
      el: { designFlyoutRoot: { querySelectorAll: () => [wrongStop, wrongScope, replacement] } },
    });
    focus(editor, oldCarrier);scheduled.shift()();assert.equal(focused, replacement);
    for (const next of [{ ...editor, nodeId: 'new-owner' }, { ...editor, collection: 'strokes' }, { ...editor, index: 1 }]) {
      focused = null;state.activeColorEditor = editor;focus(editor, oldCarrier);state.activeColorEditor = next;
      scheduled.shift()();assert.equal(focused, null, 'deferred ordinary focus cannot steal from a newer owner');
    }
  }
});


// Routing-only retained HTML coverage: callbacks are fixture ports; actual native
// command installation and history are separately tested in the native suite.
test('retained ordinary and draft Enter delegates commit, finish and return focus without blurring to BODY', () => {
  const listener = source.indexOf("el.designFlyoutRoot?.addEventListener('keydown'", source.indexOf("el.designFlyoutRoot?.addEventListener('change'"));
  const start = source.indexOf("      const input = event.target.closest('[data-color-picker-field]');", listener);
  const end = source.indexOf('    });', start);
  assert.ok(listener > 0 && start > listener && end > start, 'active ordinary field delegate is present');
  const dispatch = Function('env', 'event', 'with(env){' + source.slice(start, end) + '}');
  for (const collection of ['fills', 'strokes', 'styleVariableDraft']) for (const gradient of [false, true]) {
    const owner = { dataset: { colorPickerPopover: collection + '-0' } }, calls = [];
    const input = { closest: () => owner, blur: () => assert.fail('must not focus BODY') };
    const event = { key: 'Enter', target: { closest: selector => selector === (gradient ? '[data-color-picker-gradient-field]' : '[data-color-picker-field]') ? input : null }, preventDefault: () => calls.push('prevent') };
    const state = { activeColorEditor: { collection, index: 0 } };
    const env = { state, stepColorPickerOpacityField: () => false,
      commitFillColorPickerFieldPreview: () => calls.push('commit'), commitGradientPickerFieldPreview: () => calls.push('commit'),
      finishPaintInspectorPresentationFromInput: () => calls.push('finish'),
      focusActiveColorEditorDialog: (editor, carrier) => { assert.equal(editor, state.activeColorEditor);assert.equal(carrier, owner);calls.push('focus'); },
    };
    dispatch(env, event);assert.deepEqual(calls, ['prevent', 'commit', 'finish', 'focus']);
  }
});

test('obsolete or unknown HTML picker domains fail before reading, installing or closing an ordinary owner', () => {
  const env = { state: new Proxy({}, { set: () => assert.fail('unsupported collection must not mutate UI state') }) };
  env.colorPickerCollectionIsSupported = installed('colorPickerCollectionIsSupported', env);
  for (const collection of ['selectionColors', 'unsupported-domain']) {
    assert.equal(installed('setActiveColorEditor', env)(collection, 0), false);
    assert.equal(installed('updatePaintCollection', env)(collection, 0, () => assert.fail('unsupported mutator')), null);
    assert.equal(installed('finishPaintInspectorPresentationInteraction', env)(collection, 0), false);
    assert.equal(installed('designFillColorPickerMarkup', env)({ [collection]: [{}] }, { collection, index: 0 }, {}), '');
    assert.equal(installed('designFillColorPickerMarkup', env)({ fills: [{}] }, { collection: 'fills', index: 0 }, {}, { dataCollection: collection }), '');
  }
});
