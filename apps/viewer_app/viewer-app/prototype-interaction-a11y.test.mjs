import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { projectPrototypeInteractionFixture, prototypeInteractionActionFixture,
  prototypeInteractionContext, prototypeTestUi, renderPrototypeComponent, renderPrototypeInteraction } from './prototype-react-render-test-support.mjs';

// Execute the actual Atomic Menu handlers with isolated ref/effect cells.
// Element focus and scroll are observable ports; no browser mount is claimed.
// Separate SSR below uses the unmodified React hooks/component.
const { outputFiles } = await build({
  stdin: { contents: `export { PrototypeInteractionMenu } from './src/components/molecules/PrototypeInteractionMenu';
    export * from 'prototype-menu-test-hooks';`, resolveDir: fileURLToPath(new URL('..', import.meta.url)) },
  bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic',
  banner: { js: `import { createRequire } from 'node:module'; const require = createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` },
  plugins: [{ name: 'isolated-menu-ref-cells', setup(builder) {
    builder.onResolve({ filter: /^prototype-menu-test-hooks$/ }, () => ({ path: 'menu-cells', namespace: 'menu-contract' }));
    builder.onResolve({ filter: /^react$/ }, args => args.importer.endsWith('/PrototypeInteractionMenu.tsx')
      ? { path: 'menu-cells', namespace: 'menu-contract' } : null);
    builder.onLoad({ filter: /.*/, namespace: 'menu-contract' }, () => ({ contents: `
      let effects=[];
      export function beginMenuHooks(){effects=[];}
      export function useRef(value){return {current:value};}
      export function useEffect(effect){effects.push(effect);}
      export function runMenuEffects(){const pending=effects;effects=[];pending.forEach(effect=>effect());}`, loader: 'js' }));
  } }],
});
const ui = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
function elements(root) {
  const result=[], pending=[root];
  while(pending.length){const element=pending.pop();if(Array.isArray(element)){pending.push(...element);continue;}if(!element?.props)continue;result.push(element);pending.push(element.props.children);}
  return result;
}
function event(key, extras={}) {
  return {key,keyCode:0,nativeEvent:{isComposing:false},prevented:0,stopped:0,
    preventDefault(){this.prevented++;},stopPropagation(){this.stopped++;},...extras};
}
function menuHarness({ owned=false }={}) {
  const snapshot=projectPrototypeInteractionFixture({actions:[prototypeInteractionActionFixture(owned?'PLAY_PAUSE_MEDIA':'NAVIGATE')]}),
    original=owned?snapshot.activeAction.menus['media-playback-behavior']:snapshot.activeAction.menus.trigger;
  const actual=original.entries.filter(entry=>entry.kind==='option');
  // A denied option remains visible; navigation must skip its capability.
  const values=owned?actual.slice(0,3):actual.slice(0,4), entries=values.map((entry,index)=>({...entry,selected:index===(owned?0:1),disabled:!owned&&index===2}));
  const menu={...original,entries,value:entries[owned?0:1].value,activeOptionId:entries[owned?0:1].id};
  assert.equal(menu.focusModel,owned?'active-descendant':'roving');
  const uiState={menu:{kind:menu.kind,address:owned?snapshot.activeAction.address:null},menuActiveOptionId:''};
  const intents=[],choices=[],nodes=new Map(entries.map(entry=>[entry.id,{focusCalls:0,scrollCalls:[],focus(options){this.focusCalls++;this.focusOptions=options;},scrollIntoView(options){this.scrollCalls.push(options);}}]));
  const triggerNode={focusCalls:0,focus(options){this.focusCalls++;this.focusOptions=options;}},carrier={scrollTop:0,scrollHeight:120,clientHeight:60,dataset:{}};
  const control={visible:true,enabled:true,label:owned?'Behavior':'Trigger',selector:'data-prototype-interaction-menu',inputMode:'text'};
  let tree,trigger,options;
  function render(){
    ui.beginMenuHooks();tree=ui.PrototypeInteractionMenu({context:prototypeInteractionContext(snapshot,uiState,{onUi(intent){intents.push(intent);if(intent.kind==='menu-active-option')uiState.menuActiveOptionId=intent.id;}}),menu,
      address:owned?snapshot.activeAction.address:null,control,valueLabel:entries.find(entry=>entry.selected).label,choose:value=>choices.push(value)});
    const all=elements(tree);trigger=all.find(element=>element.props.role===(owned?'listbox':'combobox')&&element.type==='button');
    trigger.props.ref.current=triggerNode;
    const list=all.find(element=>element.type==='div'&&element.props.role==='listbox');list.props.ref.current=carrier;
    options=all.filter(element=>element.props.role==='option');for(const option of options){const value=option.props['data-prototype-interaction-value'];option.props.ref(nodes.get(entries.find(entry=>entry.value===value).id));}
    return tree;
  }
  render();ui.runMenuEffects();
  return {snapshot,menu,entries,intents,choices,nodes,triggerNode,carrier,uiState,control,render,
    key(key,extras={}){render();const value=event(key,extras);trigger.props.onKeyDown(value);return value;},
    option(value){render();return options.find(element=>element.props['data-prototype-interaction-value']===value);},
    markup(){return renderPrototypeComponent('PrototypeInteractionMenu',{context:prototypeInteractionContext(snapshot,uiState),menu,address:owned?snapshot.activeAction.address:null,control,valueLabel:'Fixture value',choose(){}});},
  };
}

test('actual React roving listbox starts selected, skips denied options, wraps and handles Home/End without changing selection',()=>{
  const h=menuHarness(),[first,selected,disabled,last]=h.entries;
  assert.equal(h.nodes.get(selected.id).focusCalls,1);assert.equal(h.nodes.get(disabled.id).focusCalls,0);
  h.key('ArrowDown');assert.equal(h.uiState.menuActiveOptionId,last.id);assert.equal(h.nodes.get(last.id).focusCalls,1);
  h.key('ArrowDown');assert.equal(h.uiState.menuActiveOptionId,first.id);
  h.key('ArrowUp');assert.equal(h.uiState.menuActiveOptionId,last.id);
  h.key('Home');assert.equal(h.uiState.menuActiveOptionId,first.id);assert.equal(h.carrier.scrollTop,0);
  h.key('End');assert.equal(h.uiState.menuActiveOptionId,last.id);assert.equal(h.carrier.scrollTop,120);
  assert.deepEqual(h.nodes.get(last.id).scrollCalls.at(-1),{block:'nearest'});assert.equal(h.nodes.get(disabled.id).focusCalls,0);
  assert.deepEqual(h.choices,[]);assert.deepEqual(h.entries.map(entry=>entry.selected),[false,true,false,false]);
  const html=h.markup();assert.match(html,new RegExp(`tabindex="0"[^>]*aria-selected="false"[^>]*data-prototype-interaction-value="${last.value}"`));
  assert.match(html,new RegExp(`aria-selected="true"[^>]*data-prototype-interaction-value="${selected.value}"`));
  assert.match(html,/aria-disabled="true" disabled=""/);assert.equal(h.carrier.dataset.prototypeInteractionOptionMenuScroll,'start');
});

test('actual media listbox keeps focus on its owner while aria-activedescendant moves and authored selection stays fixed',()=>{
  const h=menuHarness({owned:true}),[first,second,last]=h.entries;
  assert.equal(h.triggerNode.focusCalls,1);assert.equal([...h.nodes.values()].reduce((sum,node)=>sum+node.focusCalls,0),0);
  h.key('ArrowDown');assert.equal(h.uiState.menuActiveOptionId,second.id);
  h.key('End');assert.equal(h.uiState.menuActiveOptionId,last.id);
  h.key('ArrowDown');assert.equal(h.uiState.menuActiveOptionId,first.id);
  h.key('ArrowUp');assert.equal(h.uiState.menuActiveOptionId,last.id);
  const html=h.markup();assert.match(html,new RegExp(`aria-controls="${h.menu.id}" aria-owns="${h.menu.id}" aria-activedescendant="${last.id}"`));
  const options=[...html.matchAll(/<button\b[^>]*role="option"[^>]*>/g)].map(match=>match[0]);assert.equal(options.length,3);
  for(const option of options)assert.match(option,/tabindex="-1"/);
  assert.equal([...h.nodes.values()].reduce((sum,node)=>sum+node.focusCalls,0),0);assert.equal(h.entries[0].selected,true);assert.deepEqual(h.choices,[]);
});

test('actual Menu Enter/Space choose only enabled options; Escape restores owner, Tab closes without stealing focus, and IME is ignored',()=>{
  const h=menuHarness(),denied=h.entries[2];h.option(denied.value).props.onClick();assert.deepEqual(h.choices,[]);assert.deepEqual(h.intents,[]);
  h.key('End');h.key('Enter');h.key(' ');assert.deepEqual(h.choices,[h.entries[3].value,h.entries[3].value]);
  assert.deepEqual(h.intents.filter(intent=>intent.kind==='menu-close').map(intent=>intent.restoreFocus),[true,true]);
  const escape=h.key('Escape');assert.equal(escape.prevented,1);assert.equal(escape.stopped,1);assert.equal(h.intents.at(-1).restoreFocus,true);
  const tab=h.key('Tab');assert.equal(tab.prevented,0);assert.equal(h.intents.at(-1).restoreFocus,false);
  const before=h.intents.length;h.key('ArrowDown',{nativeEvent:{isComposing:true}});h.key('Enter',{keyCode:229});assert.equal(h.intents.length,before);
  for(const intent of h.intents)assert.equal(intent.authorityKey,h.snapshot.authorityKey);
});

test('actual Interaction dialog consumes drag then menu then Close under the exact opening authority',()=>{
  const snapshot=projectPrototypeInteractionFixture(),commands=[],intents=[];
  const dialog=uiState=>elements(prototypeTestUi.PrototypeInteractionEditor({snapshot,...prototypeInteractionContext(snapshot,uiState,{onCommand:command=>commands.push(command),onUi:intent=>intents.push(intent)})})).find(element=>element.props.role==='dialog');
  dialog({drag:{sourceIndex:0,overIndex:null,placement:null},menu:{kind:'trigger',address:null}}).props.onKeyDown(event('Escape'));
  dialog({menu:{kind:'trigger',address:null}}).props.onKeyDown(event('Escape'));dialog({}).props.onKeyDown(event('Escape'));
  dialog({}).props.onKeyDown(event('Escape',{nativeEvent:{isComposing:true}}));dialog({}).props.onKeyDown(event('Escape',{keyCode:229}));
  assert.deepEqual(intents,[{kind:'drag-cancel',authorityKey:snapshot.authorityKey},{kind:'menu-close',authorityKey:snapshot.authorityKey,restoreFocus:true}]);
  assert.deepEqual(commands,[{kind:'interaction-close',authorityKey:snapshot.authorityKey,reason:'escape'}]);
  const html=renderPrototypeInteraction(snapshot);assert.match(html,/role="dialog" aria-label="Interaction"[^>]*tabindex="-1"[^>]*data-prototype-interaction-editor/);
  const media=projectPrototypeInteractionFixture({actions:[prototypeInteractionActionFixture('PLAY_PAUSE_MEDIA')]}),markup=renderPrototypeInteraction(media,{menu:{kind:'media-target',address:media.activeAction.address}});
  assert.match(markup,/role="listbox" aria-label="Video"[^>]*aria-controls="prototype-interaction-options-media-target"[^>]*aria-owns="prototype-interaction-options-media-target"[^>]*aria-activedescendant=/);
});
