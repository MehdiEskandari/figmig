import type {LayerGlyph} from '../layers/types';

/** Scalar UI presentation; code generation, canonical records, native selection,
 * export/clipboard/version services and command authority stay behind the engine. */
export type DevLanguage = 'css'|'swiftui'|'uikit'|'compose'|'xml'|'json';
export type DevUnit = 'px'|'rem'|'pt'|'dp'|'sp';
export type DevPluginId = 'figma-to-code'|'variables-to-css'|'design-lint'|'anima';
export interface DevModeUi {
  readonly view:'list'|'code'; readonly language:DevLanguage; readonly unit:DevUnit;
  readonly query:string;
}
export interface DevModeContext {
  readonly scopeKey:string; readonly pageId:string; readonly selectionKey:string;
  readonly available:boolean; readonly inspectorVisible:boolean; readonly readyVisible:boolean;
}
export interface DevOption {readonly value:string;readonly label:string}
export interface DevProperty {readonly index:number;readonly property:string;readonly value:string}
export interface DevPropertyGroup {readonly title:string;readonly rows:readonly DevProperty[]}
export interface DevColor {readonly index:number;readonly css:string;readonly source:string}
export interface DevAsset {readonly index:number;readonly name:string;readonly detail:string;readonly type:string}
export interface DevPlugin {readonly id:DevPluginId;readonly name:string;readonly description:string;readonly tone:string}
export interface DevPluginResult {readonly title:string;readonly lines:readonly string[];readonly canCopy:boolean}
export interface DevBoxModel {
  readonly x:string;readonly y:string;readonly width:string;readonly height:string;
  readonly top:string;readonly right:string;readonly bottom:string;readonly left:string;
  readonly border:string;readonly gap:string;
}
export interface DevHandoff {readonly tone:'unpinned'|'stale'|'pinned';readonly title:string;readonly detail:string}
export interface DevCodeConnect {readonly componentName:string;readonly source:string;readonly snippet:string}
export interface DevInspectorSnapshot {
  readonly visible:boolean;readonly tab:'inspect'|'plugins';readonly empty:boolean;readonly emptyTitle:string;
  readonly targetId:string;readonly name:string;readonly type:string;readonly glyph:string;
  readonly view:'list'|'code';readonly language:DevLanguage;readonly unit:DevUnit;
  readonly languages:readonly DevOption[];readonly units:readonly DevOption[];
  readonly code:string;readonly codeLabel:string;readonly properties:readonly DevPropertyGroup[];
  readonly colors:readonly DevColor[];readonly assets:readonly DevAsset[];
  readonly box:DevBoxModel;readonly handoff:DevHandoff;readonly codeConnect:DevCodeConnect|null;
  readonly plugins:readonly DevPlugin[];readonly pluginResult:DevPluginResult|null;
  readonly canCopyCode:boolean;readonly canCopyLink:boolean;readonly canCopyColors:boolean;
  readonly canRunPlugin:boolean;
}
export interface DevReadyRow {
  readonly id:string;readonly parentId:string|null;readonly depth:number;readonly name:string;
  readonly iconClass:string;readonly glyph:LayerGlyph;readonly selected:boolean;
  readonly status:'ready'|'completed'|null;readonly hasChildren:boolean;
}
export interface DevReadySnapshot {
  readonly visible:boolean;readonly empty:'no-page'|'no-ready'|null;readonly rows:readonly DevReadyRow[];
}
export interface DevModeSnapshot {
  readonly version:number;readonly context:DevModeContext;
  readonly inspector:DevInspectorSnapshot;readonly ready:DevReadySnapshot;
}
export type DevModeCommand =
  | {readonly kind:'copy-code'|'copy-colors'|'copy-link'|'copy-code-connect'|'copy-plugin-result'}
  | {readonly kind:'copy-color'|'copy-property'|'download-asset';readonly index:number}
  | {readonly kind:'run-plugin';readonly id:DevPluginId}
  | {readonly kind:'ready-select';readonly id:string;readonly additive:boolean;readonly range:boolean}
  | {readonly kind:'ready-context-menu';readonly id:string;readonly x:number;readonly y:number};
/** An opaque private lease identity. No source records or native receipts cross. */
export interface DevNativeToken {readonly id:string}
export interface DevModeOperation {readonly signal:AbortSignal;readonly isCurrent:()=>boolean}
export interface DevModeEngine {
  context():DevModeContext;
  read(ui:DevModeUi):DevModeSnapshot|null;
  capture(command:DevModeCommand,ui:DevModeUi,expected:DevModeContext):DevNativeToken|null;
  current(token:DevNativeToken):boolean;
  execute(token:DevNativeToken,command:DevModeCommand,operation:DevModeOperation):boolean|Promise<boolean>;
  release(token:DevNativeToken):void;
}
export interface DevModeActions {
  /** Version fences callbacks from an obsolete rendered presentation. */
  begin(command:DevModeCommand,version:number):string|null;
  cancel(receipt:string):void;
  run(command:DevModeCommand,version:number,receipt?:string):Promise<boolean>;
  changeUi(patch:Partial<DevModeUi>):boolean;
}
export interface DevModeUiProps {
  readonly snapshot:DevModeSnapshot;readonly ui:DevModeUi;readonly actions:DevModeActions;
  readonly pending:boolean;
}
