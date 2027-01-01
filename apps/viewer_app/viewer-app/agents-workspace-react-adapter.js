const required = ['connectAgentsWorkspace','publishAgentsWorkspace','isAgentsWorkspaceActive','startAgentsChat','getAgentsView','getAgentsActiveThreadId','getAgentsDraft','clearAgentsError','openAgentSetup','closeAgentSetup','openMakeWorkspace','closeMakeWorkspace'];

/** Existing host/service and design commands remain native. No transcript,
 * operation payload, scene node or generated markup is interpreted as UI code. */
export function createAgentsWorkspaceReactAdapter({
  getContext, getSnapshot, setPreference, requestConnection, runPrompt, getSetupBridge, connectSetupBridge, openAgents,
  getMakeSource, generateMake, copyText, hint, focusCanvas, createSpeechRecognition,
  editorUi = globalThis.window?.FigmigEditorUI,
}) {
  if (!editorUi || required.some(name => typeof editorUi[name] !== 'function')) throw new Error('Editor interface could not load. Refresh the page.');
  const current = expected => { const context = getContext(); return context.available && context.scopeKey === expected?.scopeKey && context.pageId === expected?.pageId; };
  const assertCurrent = (expected, signal) => { if (signal?.aborted || !current(expected)) throw new DOMException('The editor context changed.', 'AbortError'); };
  function source(id) {
    const value = getMakeSource(id);
    return value?.nodeId && value.version ? Object.freeze({nodeId:String(value.nodeId),name:String(value.name||'Untitled Make'),nodeType:String(value.nodeType||'Layer'),version:String(value.version)}) : null;
  }
  editorUi.connectAgentsWorkspace({
    context:getContext,snapshot:getSnapshot,
    setPreference(key,value,expected){return current(expected)&&['mode','model','effort','method'].includes(key)&&setPreference(key,value)!==false;},
    requestConnection(expected){return current(expected)&&requestConnection()===true;},
    async runPrompt(request,expected,operation){
      assertCurrent(expected,operation.signal);if(!String(request.prompt||'').trim())return;
      // The native operation must call this guard before every domain mutation,
      // each awaited review/repair continuation and final persistence.
      const isCurrent=()=>!operation.signal.aborted&&current(expected)&&operation.isCurrent();
      await runPrompt(request,expected,{...operation,isCurrent});
    },
    async checkSetupStatus(expected,signal){
      assertCurrent(expected,signal);const bridge=getSetupBridge();
      if(typeof bridge?.status!=='function')throw new Error('The Figmig Codex bridge is not loaded.');
      await bridge.status();assertCurrent(expected,signal);connectSetupBridge(bridge);assertCurrent(expected,signal);
    },
    dictate(expected,signal){
      assertCurrent(expected,signal);
      return new Promise((resolve,reject)=>{
        let recognition;
        try{recognition=createSpeechRecognition?.();}catch(error){reject(error);return;}
        if(!recognition){reject(new Error('Dictation is not available in this browser.'));return;}
        let done=false;
        const finish=(error,value='')=>{if(done)return;done=true;signal.removeEventListener('abort',abort);recognition.onresult=recognition.onerror=recognition.onend=null;try{recognition.abort?.();}catch{}error?reject(error):resolve(value);};
        const abort=()=>finish(new DOMException('Dictation cancelled.','AbortError'));
        recognition.interimResults=false;recognition.maxAlternatives=1;
        recognition.onresult=event=>{try{assertCurrent(expected,signal);finish(null,String(event.results?.[0]?.[0]?.transcript||''));}catch(error){finish(error);}};
        recognition.onerror=()=>finish(new Error('Dictation could not start.'));
        recognition.onend=()=>finish(new Error('Dictation ended without a transcript.'));
        signal.addEventListener('abort',abort,{once:true});
        try{assertCurrent(expected,signal);recognition.start();}catch(error){finish(error);}
      });
    },
    openAgents:expected=>current(expected)&&openAgents()!==false,
    makeSource:source,
    generateMake(value,prompt,expected){if(!current(expected))return '';const live=source(value.nodeId);if(!live||live.version!==value.version||!current(expected))return '';return String(generateMake({nodeId:live.nodeId,prompt:String(prompt)})||'');},
    copyText,hint,focusCanvas,
  });
  return Object.freeze({
    publish:()=>editorUi.publishAgentsWorkspace(),isActive:()=>editorUi.isAgentsWorkspaceActive(),
    newChat:()=>editorUi.startAgentsChat(),view:()=>editorUi.getAgentsView(),activeThreadId:()=>editorUi.getAgentsActiveThreadId(),draft:()=>editorUi.getAgentsDraft(),clearError:()=>editorUi.clearAgentsError(),
    openSetup:trigger=>editorUi.openAgentSetup(trigger),closeSetup:()=>editorUi.closeAgentSetup(),
    openMake(id){const value=source(id);return !!value&&editorUi.openMakeWorkspace(value)===true;},closeMake:()=>editorUi.closeMakeWorkspace(),
  });
}
