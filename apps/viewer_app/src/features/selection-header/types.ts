export type HeaderAction='select-matching-layers'|'open-selection-actions'|'toggle-component-variant-multi-edit'|'create-component'|'toggle-mask-selection'|'toggle-vector-edit-mode'|'toggle-local-vector-edit-mode'|'toggle-ready-for-dev'|'detach-text-variable'|'crop-image'|'focus-mixed-text-content'|'convert-to-section';
export type HeaderExternalMenu='frame-presets'|'ready-for-dev-actions'|'text-link'|'text-variable'|'convert-to-slot';
export type HeaderMenu='mask-type'|'boolean-operations';
export type HeaderBooleanOperation='UNION'|'SUBTRACT'|'INTERSECT'|'EXCLUDE';
export type HeaderMaskType='ALPHA'|'VECTOR'|'LUMINANCE';
export type SelectionHeaderCommand=Readonly<{kind:'action';action:HeaderAction}>
  |Readonly<{kind:'menu';menu:HeaderExternalMenu}>
  |Readonly<{kind:'boolean';operation:HeaderBooleanOperation;set?:boolean}>
  |Readonly<{kind:'boolean-release'}>|Readonly<{kind:'flatten'}>|Readonly<{kind:'mask-type';value:HeaderMaskType}>;
export interface SelectionHeaderContext {readonly scopeKey:string;readonly pageId:string;readonly selectionKey:string;readonly available:boolean;readonly editable:boolean;readonly headerActive:boolean;readonly maskActive:boolean}
export interface HeaderButton {
  readonly kind:'button';readonly key:string;readonly icon:string;readonly label:string;readonly title:string;readonly className:string;
  readonly command?:SelectionHeaderCommand;readonly menu?:HeaderMenu;readonly checked?:boolean;readonly pressed?:boolean;
  readonly expanded?:boolean;readonly popup?:'menu'|'dialog'|'true'|'listbox';readonly enabled:boolean;readonly showLabel?:boolean;readonly testId?:string;readonly mixed?:boolean;readonly value?:string;
  readonly id?:string;readonly role?:'combobox';
}
export interface HeaderGroup {readonly kind:'group';readonly key:string;readonly className:string;readonly label:string;readonly children:readonly HeaderControl[]}
export type HeaderControl=HeaderButton|HeaderGroup;
export interface SelectionHeaderSnapshot {
  readonly header:null|Readonly<{section:string;className:string;rowClass:string;title:string;titleClass:string;headingClass:string;
    titleMenu?:HeaderButton;subtitle?:string;controls:readonly HeaderControl[];maskRow?:HeaderButton;hint?:string;primitiveType?:string;mixed?:'text'|'selection';titleHeading?:boolean;
    variable?:Readonly<{name:string;open:HeaderButton;detach:HeaderButton}>;
    generic?:Readonly<{icon:string;label:string;caption:string;readySupported:boolean}>}>;
  readonly mask:null|Readonly<{value:HeaderMaskType;label:string;options:readonly Readonly<{value:HeaderMaskType;label:string}>[]}>;
  readonly boolean:null|Readonly<{value:HeaderBooleanOperation;label:string;children:number;initialOpen:boolean;bodyId:string;options:readonly Readonly<{value:HeaderBooleanOperation;label:string}>[]}>;
}
export interface HeaderMenuLayout {readonly left:number;readonly top:number;readonly width:number}
export interface HeaderAnchorRect {readonly left:number;readonly right:number;readonly top:number;readonly bottom:number}
export interface SelectionHeaderOperation {readonly signal:AbortSignal;isCurrent():boolean}
/** All document/history/canvas actions remain canonical native commands. */
export interface SelectionHeaderEngine {
  context():SelectionHeaderContext;
  read():SelectionHeaderSnapshot|null;
  openMenu(menu:HeaderMenu,anchor:HeaderAnchorRect,expected:SelectionHeaderContext):HeaderMenuLayout|null;
  run(command:SelectionHeaderCommand,expected:SelectionHeaderContext,operation:SelectionHeaderOperation,anchor?:HTMLElement):boolean|Promise<boolean>;
  persistBooleanDisclosure?(open:boolean,expected:SelectionHeaderContext):void;
  focusCanvas():void;
}
