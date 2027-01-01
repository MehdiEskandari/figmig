export type InspectorRoute='design'|'prototype'|'motion'|'comments'|'dev-inspect'|'dev-plugins';
export type InspectorTab=Exclude<InspectorRoute,'comments'|'motion'>;
export type InspectorUiTab='design'|'prototype'|'motion'|'comments';
export interface InspectorUi {readonly tab:InspectorUiTab;readonly devTab:'inspect'|'plugins';readonly revision:number}
export type InspectorUiPatch=Partial<Pick<InspectorUi,'tab'|'devTab'>>;
/** Session availability is independent of whether the Editor frame is mounted. */
export interface InspectorFrameContext {
 readonly scopeKey:string;readonly pageId:string;readonly available:boolean;
 readonly frameAvailable:boolean;readonly prototype:boolean;
}
/** Derived shell metadata only: route is projected from canonical UI + native mode. */
export interface InspectorFrameSnapshot {readonly route:InspectorRoute;readonly historyOpen:boolean;readonly minimized:boolean;readonly expanded:boolean;readonly compactSelection:boolean}
export interface InspectorFrameLayout {readonly value:number;readonly min:number;readonly max:number;readonly canResize:boolean}
export interface InspectorFrameCommandContext extends InspectorFrameContext {readonly uiRevision:number;isCurrent():boolean}
export interface InspectorFrameEngine {
 context():InspectorFrameContext;
 /** Read at most once per connection, once its headless session is available. */
 initialUi():InspectorUiPatch;
 readFrame(ui:InspectorUi):InspectorFrameSnapshot;
 readLayout():InspectorFrameLayout;
 /** Cancel outgoing section interactions before canonical route identity changes. */
 beforeRouteChanged?(previous:InspectorUi,next:InspectorUi,context:InspectorFrameCommandContext):boolean|void;
 /** Synchronous native transition effects; any deferred work must check context. */
 routeChanged(previous:InspectorUi,next:InspectorUi,context:InspectorFrameCommandContext):void;
 resize(value:number,phase:'preview'|'commit'|'cancel',context:InspectorFrameCommandContext):boolean|void;
 scrolled(context:InspectorFrameCommandContext):void;
}
export interface InspectorFrameResize {readonly pointerId:number;readonly startX:number;readonly startValue:number;readonly scope:InspectorFrameContext}
export interface InspectorFrameFocus {readonly sequence:number;readonly tab:InspectorTab;readonly scope:InspectorFrameContext;readonly origin:Element|null}
