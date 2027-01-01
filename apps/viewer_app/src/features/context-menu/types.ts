export interface EditorContextMenuScope { readonly scopeKey:string; readonly pageId:string; readonly ownerKey:string }
export interface EditorContextMenuContext extends EditorContextMenuScope { readonly available:boolean }
export type EditorContextMenuLevel=0|1|2;
export type EditorContextMenuIcon='lock'|'motionPosition'|'motionScale'|'motionRotation'|'motionOpacity'|'createSymbol'|'maskSelection'|'booleanUnion'|'booleanSubtract'|'booleanIntersect'|'booleanExclude'|'flatten'|'editObject';
export type EditorContextMenuClass=''|'context-menu--ready-dev-mode'|'context-menu--inspector-selection-actions'|'context-menu--inspector-text-actions'|'context-menu--canvas-collaboration';
export interface EditorContextMenuDivider {readonly type:'divider';readonly key:string}
export interface EditorContextMenuAction {
  readonly type:'action'; readonly key:string; readonly action:string; readonly id:string; readonly label:string;
  readonly hint:string; readonly targetPageId:string; readonly role:'menuitem'|'menuitemcheckbox'; readonly checked?:boolean;
  readonly ariaLabel:string; readonly ariaKeyshortcuts:string; readonly shortcut:readonly string[];
  readonly icon:EditorContextMenuIcon|''; readonly iconSpace:boolean; readonly active:boolean; readonly danger:boolean; readonly disabled:boolean; readonly submenu:boolean;
}
export type EditorContextMenuItem=EditorContextMenuDivider|EditorContextMenuAction;
export interface EditorContextMenuPoint {readonly x:number;readonly y:number}
export interface EditorContextMenuRect {readonly left:number;readonly right:number;readonly top:number;readonly bottom:number;readonly width:number;readonly height:number}
export interface EditorContextMenuRequest {
  readonly id:string; readonly scope:EditorContextMenuScope; readonly items:readonly EditorContextMenuItem[]; readonly x:number; readonly y:number;
  readonly surfaceClass:EditorContextMenuClass; readonly edgeInset:number; readonly focusFirstItem:boolean;
  readonly expandedTriggerElement:HTMLElement|null; readonly returnFocusElement:HTMLElement|null; readonly returnFocusTarget:'canvas-application'|'';
}
export interface EditorContextMenuModifiers {readonly shiftKey:boolean;readonly altKey:boolean;readonly metaKey:boolean;readonly ctrlKey:boolean}
export interface EditorContextMenuCommand {
  readonly requestId:string;readonly item:EditorContextMenuAction;readonly level:EditorContextMenuLevel;
  readonly path:readonly EditorContextMenuAction[];readonly modifiers:EditorContextMenuModifiers;
}
export interface EditorContextMenuCommandContext extends EditorContextMenuScope {
  readonly requestId:string;readonly returnFocusTarget:'canvas-application'|'';isCurrent():boolean;
}
export interface EditorContextMenuEngine {
  context():EditorContextMenuContext;
  children(command:EditorContextMenuCommand,expected:EditorContextMenuScope):readonly EditorContextMenuItem[];
  execute(command:EditorContextMenuCommand,context:EditorContextMenuCommandContext):boolean|void|Promise<boolean|void>;
  closed(requestId:string):void;
  focusCanvas():void;
  failed?(error:unknown):void;
}
export interface EditorContextMenuSurface {
  readonly level:EditorContextMenuLevel; readonly items:readonly EditorContextMenuItem[]; readonly parentKey:string; readonly anchor:EditorContextMenuRect|null;
  readonly activeKey:string;readonly focusKey:string;
}
