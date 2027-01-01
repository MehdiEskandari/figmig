import type {AgentsSnapshot,AgentSetupTab} from './types';
export const SETUP_TABS=Object.freeze([
  {id:'claude',label:'Claude Desktop',shortLabel:'Claude'},{id:'codex',label:'Codex',shortLabel:'Codex'},
  {id:'cursor',label:'Cursor',shortLabel:'Cursor'},{id:'xcode',label:'Xcode',shortLabel:'Xcode'},
  {id:'vscode',label:'VS Code',shortLabel:'VS'},{id:'gemini',label:'Gemini',shortLabel:'Gemini'},
  {id:'kiro',label:'Kiro',shortLabel:'Kiro'},{id:'other',label:'Other agents',shortLabel:'MCP'},
] as const);
export const isSetupTab=(value:string):value is AgentSetupTab=>SETUP_TABS.some(tab=>tab.id===value);
export function setupTabForKey(id:AgentSetupTab,key:string):AgentSetupTab {
  const index=SETUP_TABS.findIndex(tab=>tab.id===id),next=key==='Home'?0:key==='End'?SETUP_TABS.length-1:(index+(key==='ArrowDown'?1:-1)+SETUP_TABS.length)%SETUP_TABS.length;
  return SETUP_TABS[next]!.id;
}
export const setupCommand=(tab:AgentSetupTab)=>tab==='codex'?'/plugins':tab==='claude'?'claude mcp add figmig -- npm run agent:mcp':'npm run agent:mcp';
export function relativeAgentTime(timestamp:number,now=Date.now()) {const elapsed=Math.max(now-timestamp,0);return elapsed<60000?'now':elapsed<3600000?`${Math.max(Math.round(elapsed/60000),1)} min ago`:elapsed<86400000?`${Math.max(Math.round(elapsed/3600000),1)} hr ago`:`${Math.max(Math.round(elapsed/86400000),1)} d ago`;}
export const MAKE_SUGGESTIONS=Object.freeze([
  {label:'Make responsive',prompt:'Make this responsive for mobile and desktop'},
  {label:'Add interactions',prompt:'Add hover feedback and a click toggle interaction'},
  {label:'Add motion',prompt:'Add a subtle floating animation on a dark background'},
]);
export function makeAssistantReply(prompt:string) {
  const value=prompt.toLowerCase(),changes=[];
  if(/responsive|mobile|desktop|screen|viewport/.test(value))changes.push('responsive layout');
  if(/hover|lift|glow|highlight/.test(value))changes.push('hover feedback');
  if(/click|tap|toggle|button|interactive/.test(value))changes.push('click interaction');
  if(/animate|animation|motion|spin|pulse|float|move/.test(value))changes.push('motion');
  if(/dark|night|black background/.test(value))changes.push('dark presentation');
  return changes.length?`Updated the prototype with ${changes.join(', ')}. The preview and editable HTML are ready.`:'Applied the prompt as prototype context and regenerated the editable HTML preview.';
}
export function copyAgentsSnapshot(value:AgentsSnapshot):AgentsSnapshot {
  const option=(key:keyof AgentsSnapshot['options'])=>Object.freeze(value.options[key].map(item=>Object.freeze({id:String(item.id),label:String(item.label),description:String(item.description),...(item.shortLabel===undefined?{}:{shortLabel:String(item.shortLabel)}),...(item.note===undefined?{}:{note:String(item.note)})})));
  return Object.freeze({connected:value.connected===true,contextLabel:String(value.contextLabel),
    preferences:Object.freeze({mode:String(value.preferences.mode),model:String(value.preferences.model),effort:String(value.preferences.effort),method:String(value.preferences.method)}),
    options:Object.freeze({mode:option('mode'),model:option('model'),effort:option('effort'),method:option('method')}),
    threads:Object.freeze(value.threads.map(thread=>Object.freeze({id:String(thread.id),title:String(thread.title),updatedAt:Number(thread.updatedAt)||0,messages:Object.freeze(thread.messages.map(message=>Object.freeze({id:String(message.id),role:message.role==='user'?'user' as const:'assistant' as const,text:String(message.text),createdAt:Number(message.createdAt)||0})))}))),
  });
}
export function focusMayApply(origin:Element|null,current:Element|null,body:Element|null) {return current===origin||current===body&&!!origin&&(!origin.isConnected||!!origin.closest?.('[hidden],[inert]')||origin.getClientRects?.().length===0);}
