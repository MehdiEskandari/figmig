export type ToolbarMode='design'|'illustration'|'motion'|'handoff';
export type ToolGroup='move'|'frame'|'shape'|'pen'|'text';
export type ToolbarMenu=''|'move-tools'|'region-tools'|'shape-tools'|'creation-tools'|'type-tools'|'actions';
export type ToolbarMenuName=ToolbarMenu|'draw'|'vectorMore'|'imageMore'|'crop';
export type DrawTool='pen'|'brush'|'pencil';
export type ActionCategory='all'|'assets'|'plugins';
export interface ToolbarContext {readonly scopeKey:string;readonly pageId:string;readonly ownerKey:string;readonly available:boolean}
/** Literal presentation only; active tools, geometry, image sessions and history remain native. */
export interface QuickToolbarSnapshot {
 readonly mode:ToolbarMode;readonly readonly:boolean;readonly activeTool:string;readonly groups:Readonly<Record<ToolGroup,string>>;readonly drawTool:DrawTool|'';
 readonly vector:{readonly visible:boolean;readonly coexist:boolean;readonly widthProfile:boolean;readonly activeTool:string};
 readonly draw:{readonly visible:boolean;readonly tool:DrawTool;readonly label:string;readonly size:number;readonly presetId:string;readonly color:string;readonly colorPreview:string;readonly paintType:'solid'|'gradient';readonly colorLabel:string;readonly colorExpanded:boolean};
 readonly image:{readonly visible:boolean;readonly video:boolean;readonly mode:''|'crop'|'select-area';readonly cropZoom:number;readonly cropScale:number;readonly cropPreset:string;readonly areaSelected:boolean};
 readonly editAccess:{readonly visible:boolean;readonly pending:boolean;readonly busy:boolean;readonly label:string;readonly title:string};
 readonly copyColorsEnabled:boolean;readonly actions:Readonly<Record<string,boolean>>;
 readonly meta:{readonly label:string;readonly status:string;readonly tone:string;readonly hint:string};
}
export interface ToolbarModifiers {readonly altKey:boolean;readonly shiftKey:boolean;readonly ctrlKey:boolean;readonly metaKey:boolean}
export type ToolbarCommand=
 |{readonly kind:'tool';readonly tool:ToolGroup|'comment'}
 |{readonly kind:'group';readonly group:ToolGroup;readonly value:string}
 |{readonly kind:'mode';readonly mode:ToolbarMode}
 |{readonly kind:'draw-tool';readonly tool:DrawTool}
 |{readonly kind:'action'|'plugin';readonly id:string;readonly modifiers:ToolbarModifiers}
 |{readonly kind:'draw-size';readonly value:string}
 |{readonly kind:'draw-preset';readonly tool:'brush'|'pencil';readonly id:string}
 |{readonly kind:'draw-color'|'draw-close'|'request-edit'|'copy-colors'}
 |{readonly kind:'vector-tool';readonly tool:'move'|'lasso'|'paint'|'bend'|'cut'|'shape-builder'|'variable-width'|'close'}
 |{readonly kind:'vector-more';readonly tool:'shape-builder'|'variable-width'}
 |{readonly kind:'image-action';readonly action:'crop'|'select-area'|'remove-background'|'edit-prompt'}
 |{readonly kind:'image-more';readonly action:'expand'|'boost-resolution'|'vectorize'}
 |{readonly kind:'image-secondary';readonly action:'cancel'|'done'|'fit'|'erase'|'isolate'}
 |{readonly kind:'crop-preset';readonly value:string};
export interface ToolbarCommandContext extends ToolbarContext {isCurrent():boolean}
export interface QuickToolbarEngine {
 context():ToolbarContext;read():QuickToolbarSnapshot;
 execute(command:ToolbarCommand,context:ToolbarCommandContext,anchor?:HTMLElement):boolean|void|Promise<boolean|void>;
 beginCropDrag(event:PointerEvent,slider:HTMLElement,context:ToolbarCommandContext):boolean;
 importFiles(files:FileList,input:HTMLInputElement,context:ToolbarCommandContext):void|Promise<void>;
 failed?(error:unknown):void;
}
export interface ToolbarMenus {readonly toolbar:ToolbarMenu;readonly draw:''|'brush'|'pencil';readonly vectorMore:boolean;readonly imageMore:boolean;readonly crop:boolean;readonly cropSubmenu:''|'landscape'|'portrait'}
export interface ToolbarFocus {readonly sequence:number;readonly selector:string;readonly origin:Element|null;readonly scope:ToolbarContext;readonly revealOnly:boolean}
