export interface AssetsScope { readonly scopeKey:string; readonly pageId:string }
export interface AssetsContext extends AssetsScope {
  readonly mode:'assets'|'components'|'none'; readonly componentQuery:string;
  /** Cheap native registry/metadata revision, never computed by walking a closed catalog. */
  readonly catalogRevision:string|number; readonly editable:boolean;
}
export interface AssetItem {
  readonly id:string; readonly kind:'set'|'standalone'|'variant'; readonly name:string; readonly pageName:string;
  readonly entryVersion:string; readonly sourceId:string; readonly sourceVersion:string; readonly canInsert:boolean;
  readonly variantCount:number; readonly properties:readonly string[];
}
export interface AssetDetails extends AssetItem { readonly description:string }
export interface AssetLibrary {
  readonly key:string; readonly name:string; readonly components:number; readonly art:'ios'|'material'|'simple'; readonly nodeId:string;
}
export interface ComponentBrowserRow extends AssetItem {
  readonly parentSetId:string; readonly expanded:boolean; readonly summary:string; readonly chips:readonly string[];
}
export interface ComponentBrowserSection { readonly label:string; readonly count:number; readonly rows:readonly ComponentBrowserRow[] }
export interface AssetsProjection {
  readonly libraries:readonly AssetLibrary[]; readonly results:readonly AssetItem[]; readonly sections:readonly ComponentBrowserSection[];
  readonly validSetIds:readonly string[];
  readonly localCount:number; readonly variableCount:number; readonly familyCount:number; readonly variantCount:number; readonly totalComponents:number;
}
export interface AssetsSelection { readonly selectedId:string; readonly parentSetId:string; readonly ancestorIds:readonly string[]; readonly revealId?:string }
export interface AssetsPoint { readonly x:number; readonly y:number }
export type AssetsSetting='local-components'|'team-library'|'variables';
export type AssetsCommand =
  | {readonly type:'insert';readonly sourceId:string;readonly sourceVersion:string;readonly swapSelected:boolean;readonly point?:AssetsPoint}
  | {readonly type:'select-source';readonly id:string}
  | {readonly type:'context-menu';readonly id:string;readonly x:number;readonly y:number;readonly selectBeforeOpen:boolean}
  | {readonly type:'hover';readonly id:string|null}
  | {readonly type:'library';readonly key:string}
  | {readonly type:'setting';readonly action:AssetsSetting};
export interface AssetsEngine {
  context():AssetsContext;
  project(query:string,expandedIds:readonly string[]):AssetsProjection;
  selection():AssetsSelection;
  details(id:string):AssetDetails|null;
  sourceVersion(id:string):string;
  run(command:AssetsCommand,expected:AssetsScope):boolean;
  published(ids:readonly string[],title:string,count:string):void;
  focusCanvas():void;
  revealConsumed?(id:string,expected:AssetsScope):void;
}
export interface ComponentDisclosureChange { readonly add?:readonly string[]; readonly remove?:readonly string[]; readonly replace?:readonly string[] }
