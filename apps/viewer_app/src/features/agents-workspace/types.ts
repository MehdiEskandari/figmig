export interface AgentsScope {readonly scopeKey:string;readonly pageId:string}
export interface AgentsContext extends AgentsScope {readonly available:boolean;readonly sidebarActive:boolean;readonly editable:boolean}
export type AgentPreference='mode'|'model'|'effort'|'method';
export interface AgentOption {readonly id:string;readonly label:string;readonly shortLabel?:string;readonly description:string;readonly note?:string}
export interface AgentMessage {readonly id:string;readonly role:'user'|'assistant';readonly text:string;readonly createdAt:number}
export interface AgentThread {readonly id:string;readonly title:string;readonly updatedAt:number;readonly messages:readonly AgentMessage[]}
export interface AgentsSnapshot {
  readonly connected:boolean;readonly contextLabel:string;readonly threads:readonly AgentThread[];
  readonly preferences:Readonly<Record<AgentPreference,string>>;readonly options:Readonly<Record<AgentPreference,readonly AgentOption[]>>;
}
export interface AgentPromptRequest {readonly prompt:string;readonly threadId:string;readonly preferences:AgentsSnapshot['preferences']}
export interface AgentOperation {
  readonly signal:AbortSignal;isCurrent():boolean;onStatus(status:string):void;onThread(id:string):void;publish():void;
}
export interface MakeSource {readonly nodeId:string;readonly name:string;readonly nodeType:string;readonly version:string}
export interface MakeProject extends MakeSource {readonly open:boolean;readonly view:'preview'|'code';readonly draft:string;readonly html:string;readonly messages:readonly {readonly role:'user'|'assistant';readonly text:string}[]}
export interface AgentsWorkspaceEngine {
  context():AgentsContext;snapshot():AgentsSnapshot;
  setPreference(key:AgentPreference,value:string,expected:AgentsScope):boolean;
  requestConnection(expected:AgentsScope):boolean;
  runPrompt(request:AgentPromptRequest,expected:AgentsScope,operation:AgentOperation):Promise<void>;
  dictate(expected:AgentsScope,signal:AbortSignal):Promise<string>;
  checkSetupStatus(expected:AgentsScope,signal:AbortSignal):Promise<void>;
  openAgents(expected:AgentsScope):boolean;
  makeSource(id:string):MakeSource|null;
  generateMake(source:MakeSource,prompt:string,expected:AgentsScope):string;
  copyText(value:string):Promise<boolean>;hint(message:string):void;focusCanvas():void;
}
export type AgentSetupTab='claude'|'codex'|'cursor'|'xcode'|'vscode'|'gemini'|'kiro'|'other';
