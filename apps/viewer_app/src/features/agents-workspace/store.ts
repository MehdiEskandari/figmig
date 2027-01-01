import {createStore} from 'zustand/vanilla';
import {copyAgentsSnapshot,focusMayApply,isSetupTab,makeAssistantReply,setupTabForKey} from './policy';
import type {AgentPreference,AgentsContext,AgentsScope,AgentsSnapshot,AgentsWorkspaceEngine,AgentSetupTab,MakeProject,MakeSource} from './types';
interface Focus {sequence:number;target:'none'|'draft'|'setup-tab'|'setup-return'|'make-input'|'canvas';origin:Element|null}
export interface AgentsWorkspaceState {
  ready:boolean;context:AgentsContext;snapshot:AgentsSnapshot;view:'chats'|'thread';activeThreadId:string;search:string;draft:string;error:string;
  menu:'none'|'settings'|'context';settingsSection:''|'model'|'effort'|'method';sending:boolean;sendingStatus:string;dictating:boolean;
  setupOpen:boolean;setupTab:AgentSetupTab;setupStatus:'idle'|'checking'|'ready'|'offline';setupMessage:string;setupReturn:HTMLElement|null;
  make:MakeProject|null;focus:Focus;
  connect(engine:AgentsWorkspaceEngine):void;disconnect():void;publish():void;isActive():boolean;getView():'chats'|'thread';clearError():void;
  newChat():void;openThread(id:string):void;back():void;setSearch(value:string):void;setDraft(value:string,focus?:boolean):void;
  toggleMenu(menu:'settings'|'context'):void;closeMenus(focus?:boolean):void;toggleSection(section:'model'|'effort'|'method'):void;
  choosePreference(key:AgentPreference,value:string):void;requestConnection():void;submit():Promise<void>;dictate():Promise<void>;
  openSetup(trigger?:HTMLElement|null):void;closeSetup(restore?:boolean):void;selectSetupTab(id:string,focus?:boolean):void;navigateSetupTab(key:string):void;refreshSetup():Promise<void>;openAgentsFromSetup():void;
  openMake(source:MakeSource):boolean;closeMake():void;setMakeView(view:'preview'|'code'):void;setMakeDraft(value:string):void;generateMake(prompt?:string):boolean;copy(value:string,kind?:'make'|'setup'):Promise<void>;
  canApplyFocus(sequence:number):boolean;consumeFocus(sequence:number):void;applyCanvasFocus(sequence:number):void;
}
const emptyContext:AgentsContext=Object.freeze({scopeKey:'',pageId:'',available:false,sidebarActive:false,editable:false});
const emptySnapshot:AgentsSnapshot=Object.freeze({connected:false,contextLabel:'Current page',threads:[],preferences:{mode:'standard',model:'gpt-5.6-sol',effort:'medium',method:'adaptive'},options:{mode:[],model:[],effort:[],method:[]}});
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
export function createAgentsWorkspaceStore({focusEnvironment=()=>({activeElement:typeof document==='undefined'?null:document.activeElement,body:typeof document==='undefined'?null:document.body})}:{focusEnvironment?:()=>{activeElement:Element|null;body:Element|null}}={}) {
  let engine:AgentsWorkspaceEngine|null=null,epoch=0,viewEpoch=0,prompt:AbortController|null=null,dictation:AbortController|null=null,setup:AbortController|null=null;
  return createStore<AgentsWorkspaceState>()((set,get)=>{
    const scope=():AgentsScope=>({scopeKey:get().context.scopeKey,pageId:get().context.pageId});
    const focus=(target:Focus['target']):Focus=>({sequence:get().focus.sequence+1,target,origin:target==='none'?null:focusEnvironment().activeElement});
    const cancel=()=>{prompt?.abort();dictation?.abort();setup?.abort();prompt=dictation=setup=null;};
    function context(){if(!engine)return false;const next=Object.freeze({...engine.context()}),old=get().context;
      if(next.scopeKey!==old.scopeKey||next.pageId!==old.pageId||old.available&&!next.available){epoch++;cancel();set({context:next,snapshot:emptySnapshot,view:'chats',activeThreadId:'',search:'',draft:'',error:'',menu:'none',settingsSection:'',sending:false,sendingStatus:'',dictating:false,setupOpen:false,setupStatus:'idle',setupMessage:'',setupReturn:null,make:null,focus:focus('none')});}
      else if(!same(next,old)){if(old.sidebarActive&&!next.sidebarActive){dictation?.abort();dictation=null;set({menu:'none',settingsSection:'',dictating:false,focus:focus('none')});}set({context:next});}return next.available;
    }
    const current=(owner:AgentsWorkspaceEngine,ticket:number)=>engine===owner&&epoch===ticket&&context()&&epoch===ticket;
    function publish(){
      if(!context()||!engine)return;
      const owner=engine,ticket=epoch,make=get().make;
      // Make may remain open (or cached for reopen) while the sidebar is File.
      // Validate only its source identity; inactive publication never projects chats.
      if(make){const source=owner.makeSource(make.nodeId);if(!current(owner,ticket)||get().make!==make)return;
        if(!source||source.nodeId!==make.nodeId||source.version!==make.version)set({make:null,...(['make-input','canvas'].includes(get().focus.target)?{focus:focus('none')}:{})});
      }
      if(!get().context.sidebarActive)return;
      const value=copyAgentsSnapshot(owner.snapshot());if(!current(owner,ticket))return;if(!same(value,get().snapshot))set({snapshot:value});if(get().activeThreadId&&!value.threads.some(thread=>thread.id===get().activeThreadId)&&!get().sending)set({activeThreadId:'',draft:'',error:''});
    }
    function sidebar(){return context()&&get().context.sidebarActive;}
    function retireDictation(){dictation?.abort();dictation=null;set({dictating:false});}
    return {
      ready:false,context:emptyContext,snapshot:emptySnapshot,view:'chats',activeThreadId:'',search:'',draft:'',error:'',menu:'none',settingsSection:'',sending:false,sendingStatus:'',dictating:false,
      setupOpen:false,setupTab:'codex',setupStatus:'idle',setupMessage:'',setupReturn:null,make:null,focus:{sequence:0,target:'none',origin:null},
      connect(next){get().disconnect();engine=next;set({ready:true});context();publish();},
      disconnect(){epoch++;cancel();engine=null;set({ready:false,context:emptyContext,snapshot:emptySnapshot,view:'chats',activeThreadId:'',search:'',draft:'',error:'',menu:'none',settingsSection:'',sending:false,sendingStatus:'',dictating:false,setupOpen:false,setupStatus:'idle',setupMessage:'',setupReturn:null,make:null,focus:focus('none')});},
      publish,isActive:()=>context()&&get().context.sidebarActive,
      getView(){context();return get().view;},
      clearError(){if(context()&&get().error)set({error:''});},
      newChat(){if(!sidebar())return;viewEpoch++;retireDictation();set({view:'thread',activeThreadId:'',draft:'',error:'',menu:'none',settingsSection:'',focus:focus('draft')});},
      openThread(id){if(!sidebar()||!get().snapshot.threads.some(thread=>thread.id===id))return;viewEpoch++;retireDictation();set({view:'thread',activeThreadId:id,draft:'',error:'',menu:'none',settingsSection:'',focus:focus('none')});},
      back(){if(!sidebar())return;viewEpoch++;retireDictation();set({view:'chats',activeThreadId:'',draft:'',error:'',menu:'none',settingsSection:'',focus:focus('none')});},
      setSearch(search){if(sidebar())set({search});},setDraft(draft,shouldFocus=false){if(sidebar())set({draft,error:'',...(shouldFocus?{focus:focus('draft')}:{})});},
      toggleMenu(menu){if(sidebar())set({menu:get().menu===menu?'none':menu,settingsSection:''});},
      closeMenus(restore=false){if(get().menu!=='none')set({menu:'none',settingsSection:'',...(restore?{focus:focus('draft')}:{})});},
      toggleSection(section){if(sidebar())set({settingsSection:get().settingsSection===section?'':section});},
      choosePreference(key,value){if(!sidebar()||!engine||!get().snapshot.options[key].some(option=>option.id===value))return;engine.setPreference(key,value,scope());set({settingsSection:'',...(key==='mode'?{menu:'none',focus:focus('draft')}:{})});publish();},
      requestConnection(){if(!sidebar()||!engine)return;set({error:''});const connected=engine.requestConnection(scope());publish();if(!connected)set({error:'No Codex bridge is connected yet. The host can call window.FigmigAgents.connect(bridge).'});},
      async submit(){if(!sidebar()||!engine||get().sending)return;const value=get().draft.trim();if(!value)return;retireDictation();const owner=engine,ticket=epoch,controller=new AbortController();prompt=controller;
        const requestView=viewEpoch,request={prompt:value,threadId:get().activeThreadId,preferences:get().snapshot.preferences};const isCurrent=()=>!controller.signal.aborted&&prompt===controller&&current(owner,ticket);
        set({draft:'',error:'',sending:true,sendingStatus:request.preferences.mode==='instant'?'Designing directly on the canvas':'Working on your design'});
        try{await owner.runPrompt(request,scope(),{signal:controller.signal,isCurrent,onStatus(status){if(isCurrent())set({sendingStatus:String(status)});},onThread(id){if(isCurrent()&&requestView===viewEpoch&&get().view==='thread'&&get().activeThreadId===request.threadId)set({activeThreadId:String(id)});},publish(){if(isCurrent())publish();}});}catch(error){if(isCurrent()&&requestView===viewEpoch)set({error:error instanceof Error?error.message:'The agent could not respond.'});}finally{if(isCurrent()){prompt=null;set({sending:false,sendingStatus:''});publish();}}
      },
      async dictate(){if(!sidebar()||!engine)return;retireDictation();const owner=engine,ticket=epoch,controller=new AbortController();dictation=controller;set({dictating:true,error:''});const valid=()=>dictation===controller&&!controller.signal.aborted&&current(owner,ticket)&&get().context.sidebarActive;
        try{const draft=await owner.dictate(scope(),controller.signal);if(valid())set({draft,error:''});}catch(error){if(valid())set({error:error instanceof Error?error.message:'Dictation could not start.'});}finally{if(valid()){dictation=null;set({dictating:false});}}
      },
      openSetup(trigger=null){if(!context())return;setup?.abort();set({setupOpen:true,setupTab:'codex',setupStatus:'idle',setupMessage:'',setupReturn:trigger,menu:'none',focus:focus('setup-tab')});void get().refreshSetup();},
      closeSetup(restore=true){if(!get().setupOpen)return;setup?.abort();setup=null;set({setupOpen:false,setupStatus:'idle',setupMessage:'',focus:focus(restore?'setup-return':'none')});},
      selectSetupTab(id,shouldFocus=false){if(!context()||!get().setupOpen||!isSetupTab(id))return;set({setupTab:id,...(shouldFocus?{focus:focus('setup-tab')}:{})});},
      navigateSetupTab(key){if(['ArrowUp','ArrowDown','Home','End'].includes(key))get().selectSetupTab(setupTabForKey(get().setupTab,key),true);},
      async refreshSetup(){if(!context()||!get().setupOpen||!engine)return;setup?.abort();const owner=engine,ticket=epoch,controller=new AbortController();setup=controller;set({setupStatus:'checking',setupMessage:''});const valid=()=>setup===controller&&!controller.signal.aborted&&current(owner,ticket)&&get().setupOpen;
        try{await owner.checkSetupStatus(scope(),controller.signal);if(valid())set({setupStatus:'ready'});}catch(error){if(valid())set({setupStatus:'offline',setupMessage:error instanceof Error?error.message:'The local Figmig agent service is unavailable.'});}finally{if(valid()){setup=null;publish();}}
      },
      openAgentsFromSetup(){if(!context()||!engine)return;get().closeSetup(false);engine.openAgents(scope());publish();get().newChat();},
      openMake(source){if(!context()||!engine)return false;const owner=engine,ticket=epoch,live=owner.makeSource(source.nodeId);if(!live||live.version!==source.version||!current(owner,ticket))return false;
        const previous=get().make;if(previous?.nodeId===source.nodeId&&previous.version===source.version&&previous.html){set({make:{...previous,open:true},focus:focus('make-input')});return true;}
        const html=owner.generateMake(live,'',scope());if(!current(owner,ticket)||!html)return false;set({make:Object.freeze({nodeId:String(live.nodeId),name:String(live.name),nodeType:String(live.nodeType),version:String(live.version),open:true,view:'preview',draft:'',html,messages:Object.freeze([{role:'assistant' as const,text:'Your selected design is attached. Describe the interaction, responsive behavior, or prototype you want to create.'}])}),focus:focus('make-input')});return true;
      },
      closeMake(){if(!get().make?.open)return;set({make:{...get().make!,open:false},focus:focus('canvas')});},
      setMakeView(view){if(context()&&get().make?.open)set({make:{...get().make!,view}});},
      setMakeDraft(draft){if(context()&&get().make?.open)set({make:{...get().make!,draft}});},
      generateMake(value){if(!context()||!engine||!get().make?.open)return false;const owner=engine,ticket=epoch,make=get().make!,prompt=String(value??make.draft).trim();if(!prompt)return false;const source=owner.makeSource(make.nodeId);if(!source||source.version!==make.version){set({make:null,focus:focus('none')});return false;}const html=owner.generateMake(source,prompt,scope());if(!current(owner,ticket)||get().make!==make||!html)return false;set({make:{...make,html,draft:'',view:'preview',messages:[...make.messages,{role:'user',text:prompt},{role:'assistant',text:makeAssistantReply(prompt)}]}});return true;},
      async copy(value,kind='setup'){
        if(!context()||!engine)return;
        const owner=engine,ticket=epoch,make=kind==='make'?get().make:null;
        const valid=()=>{
          if(!current(owner,ticket))return false;
          if(kind!=='make')return true;
          // A rendered button can outlive its source for one event turn. Copy
          // only the still-open project, and never report a retired request's
          // completion against a reopened or newly generated workspace.
          if(!make?.open||get().make!==make||make.html!==value)return false;
          const source=owner.makeSource(make.nodeId);
          if(!current(owner,ticket)||get().make!==make)return false;
          if(source?.nodeId===make.nodeId&&source.version===make.version)return true;
          set({make:null,...(['make-input','canvas'].includes(get().focus.target)?{focus:focus('none')}:{})});
          return false;
        };
        if(!valid())return;
        let copied=false;try{copied=await owner.copyText(value);}catch{}
        if(valid())owner.hint(kind==='make'?(copied?'Prototype HTML copied.':'Clipboard access was blocked.'):(copied?'Copied to clipboard.':'Copy is unavailable in this browser.'));
      },
      canApplyFocus(sequence){if(!context()||get().focus.sequence!==sequence||get().focus.target==='none')return false;const current=focusEnvironment();return focusMayApply(get().focus.origin,current.activeElement,current.body);},
      consumeFocus(sequence){if(get().focus.sequence===sequence)set({focus:{...get().focus,target:'none',origin:null}});},
      applyCanvasFocus(sequence){if(get().canApplyFocus(sequence)&&get().focus.target==='canvas')engine?.focusCanvas();get().consumeFocus(sequence);},
    };
  });
}
export const agentsWorkspaceStore=createAgentsWorkspaceStore();
