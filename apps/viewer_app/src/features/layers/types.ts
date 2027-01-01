export type LayersMode = 'layers'|'draw';
export interface LayersScope { readonly scopeKey: string; readonly pageId: string; readonly mode?: LayersMode }
export interface LayersContext extends LayersScope { readonly active: boolean; readonly query: string }
export type LayerGlyphKey = 'mask'|'section'|'slice'|'frame'|'auto-layout-vertical'|'auto-layout-horizontal-center'|'auto-layout-horizontal'|'auto-layout-grid'|'component-set'|'component'|'variant'|'instance'|'text'|'text-on-path'|'group'|'ellipse'|'polygon'|'star'|'rectangle'|'line'|'boolean'|'vector'|'image'|'video'|'shape';
export type LayerGlyph = { readonly kind: 'static'; readonly key: LayerGlyphKey } | {
  readonly kind: 'vector'; readonly key: 'vector'; readonly viewBox: readonly [number, number, number, number];
  readonly paths: readonly { readonly d: string; readonly strokeWidth: number }[];
};
export type LayerDrawPreview = Readonly<{kind:'image';src:string}> | Readonly<{kind:'color';color:string}> | Readonly<{
  kind:'paths';viewBox:readonly [number,number,number,number];
  paths:readonly Readonly<{d:string;fill:string;stroke:string;strokeWidth:number}>[];
}>;
export interface LayerRowMetadata {
  readonly id: string; readonly parentId: string | null; readonly depth: number; readonly name: string;
  readonly owner: 'document'|'local'|'virtual'; readonly sourceId: string; readonly glyph: LayerGlyph;
  readonly hasChildren: boolean; readonly expanded: boolean; readonly mask: boolean; readonly accent: boolean;
  readonly visibility: 'visible'|'hidden-direct'|'hidden-inherited'; readonly lock: 'unlocked'|'locked-direct'|'locked-inherited';
  readonly directlyHidden: boolean; readonly directlyLocked: boolean;
  readonly canRename: boolean; readonly canDrag: boolean; readonly canLock: boolean; readonly canChangeVisibility: boolean;
  readonly description?: string; readonly presentationRevision?: number;
  readonly drawPreview?: LayerDrawPreview|null;
}
export interface LayerSelectionSnapshot {
  readonly directIds: readonly string[]; readonly paintedIds: readonly string[]; readonly ancestorIds: readonly string[];
  readonly primaryId: string; readonly revealId?: string; readonly focusOwned?: boolean;
}
export interface LayerTreeSnapshot {
  readonly rows: readonly LayerRowMetadata[]; readonly totalCount: number;
  readonly empty: 'no-page'|'no-layers'|null;
  /** Sanitizes only requested disclosure IDs against the already-built tree. */
  readonly validExpandedIds: readonly string[];
  readonly selection: LayerSelectionSnapshot;
}
export interface LayerRowPaint {
  readonly selected: boolean; readonly directSelected: boolean; readonly ancestor: boolean;
  readonly linkedAbove: boolean; readonly linkedBelow: boolean; readonly tabIndex: 0|-1;
}
export interface LayerRow extends LayerRowMetadata, LayerRowPaint {}
export interface LayerBranch { readonly id:string; readonly children:readonly LayerBranch[] }
export type LayerFieldPatch = Partial<Omit<LayerRowMetadata, 'id'|'parentId'|'depth'|'hasChildren'|'expanded'>> & {readonly id:string};
export interface LayerModifiers { readonly additive?: boolean; readonly range?: boolean; readonly center?: boolean }
export interface LayerRowRect { readonly id: string; readonly left: number; readonly top: number; readonly bottom: number; readonly height: number; readonly depth: number }
export interface LayerDropTarget { readonly rowId: string; readonly parentKey: string; readonly index: number; readonly placement: 'before'|'after'|'inside'; readonly depth: number }
export interface LayerPointer { readonly x: number; readonly y: number }
export type LayersCommand =
  | ({readonly type:'select';readonly id:string} & LayerModifiers)
  | {readonly type:'rename';readonly id:string;readonly name:string}
  | {readonly type:'visibility'|'lock';readonly id:string}
  | {readonly type:'hover';readonly id:string|null}
  | {readonly type:'context-menu';readonly id:string;readonly x:number;readonly y:number}
  | {readonly type:'navigate';readonly command:string;readonly key:string;readonly shiftKey:boolean;readonly metaKey:boolean;readonly ctrlKey:boolean;readonly altKey:boolean}
  | {readonly type:'reparent';readonly ids:readonly string[];readonly primaryId:string;readonly target:LayerDropTarget};
export interface LayersEngine {
  context(): LayersContext;
  tree(expandedIds: readonly string[]): LayerTreeSnapshot;
  selection(): LayerSelectionSnapshot;
  run(command: LayersCommand, expected: LayersScope): boolean;
  dragIds(id: string, expected: LayersScope): readonly string[];
  resolveDrop(ids: readonly string[], pointer: LayerPointer, rows: readonly LayerRowRect[], expected: LayersScope): LayerDropTarget|null;
  persistDisclosure(): void;
  /** Publish native navigation order/count after the tree projection, never DOM scraping. */
  treePublished(ids:readonly string[],totalCount:number,empty:LayerTreeSnapshot['empty']):void;
  focusCanvas():void;
  revealConsumed?(id:string):void;
}
export interface LayerDisclosureChange { readonly pageId:string; readonly add?:readonly string[]; readonly remove?:readonly string[]; readonly replace?:readonly string[] }
export interface LayerDisclosureOptions { readonly publish?:boolean; readonly persist?:boolean }
