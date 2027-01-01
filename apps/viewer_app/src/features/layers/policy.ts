import type { LayerBranch, LayerDrawPreview, LayerGlyph, LayerRowMetadata, LayerRowPaint, LayerSelectionSnapshot } from './types';

export const EMPTY_ROW_PAINT: LayerRowPaint = Object.freeze({ selected:false,directSelected:false,ancestor:false,linkedAbove:false,linkedBelow:false,tabIndex:-1 });
// The order is immutable for the life of a projection. Selection and field
// updates reuse this index, including when a collapsed child has no visible row.
const positions = new WeakMap<readonly string[], ReadonlyMap<string, number>>();
function layerPositions(order: readonly string[]) {
  let index = positions.get(order);
  if (!index) {
    index = new Map(order.map((id, i) => [id, i]));
    if (Object.isFrozen(order)) positions.set(order, index);
  }
  return index;
}

export function visibleLayerFocus(order: readonly string[], selection: LayerSelectionSnapshot) {
  const index = layerPositions(order);
  if (index.has(selection.primaryId)) return selection.primaryId;
  // The native trail is ordered from the selected layer toward the page.
  return selection.ancestorIds.find(id => index.has(id)) ?? order[0];
}

/** Only rows with non-default paint. Missing rows use EMPTY_ROW_PAINT. */
export function layerSelectionPaint(order: readonly string[], selection: LayerSelectionSnapshot): ReadonlyMap<string, LayerRowPaint> {
  const positions = layerPositions(order);
  const focus = visibleLayerFocus(order, selection);
  const selected = new Set(selection.paintedIds);
  const direct = new Set(selection.directIds);
  const ancestors = new Set(selection.ancestorIds);
  const ids = new Set([...selected, ...direct, ...ancestors]);
  if (focus) ids.add(focus);
  const paint = new Map<string, LayerRowPaint>();
  for (const id of ids) {
    const index = positions.get(id);
    if (index === undefined) continue;
    const active = selected.has(id);
    paint.set(id, {
      selected: active, directSelected: direct.has(id), ancestor: !active && ancestors.has(id),
      linkedAbove: active && index > 0 && selected.has(order[index - 1]!),
      linkedBelow: active && index + 1 < order.length && selected.has(order[index + 1]!),
      tabIndex: id === focus ? 0 : -1,
    });
  }
  return paint;
}
export function sameLayerPaint(a:LayerRowPaint,b:LayerRowPaint) {
  return a.selected===b.selected&&a.directSelected===b.directSelected&&a.ancestor===b.ancestor&&a.linkedAbove===b.linkedAbove&&a.linkedBelow===b.linkedBelow&&a.tabIndex===b.tabIndex;
}
export function sameIds(a:readonly string[],b:readonly string[]) {return a.length===b.length&&a.every((id,index)=>id===b[index]);}
export function copyLayerGlyph(glyph:LayerGlyph):LayerGlyph {
  if(glyph.kind==='static')return Object.freeze({kind:'static',key:glyph.key});
  return Object.freeze({kind:'vector',key:'vector',viewBox:Object.freeze([...glyph.viewBox]) as readonly [number,number,number,number],paths:Object.freeze(glyph.paths.map(path=>Object.freeze({d:path.d,strokeWidth:path.strokeWidth})))});
}
function copyDrawPreview(preview:LayerDrawPreview|null):LayerDrawPreview|null {
  if(!preview)return null;
  if(preview.kind==='image')return Object.freeze({kind:'image',src:preview.src});
  if(preview.kind==='color')return Object.freeze({kind:'color',color:preview.color});
  return Object.freeze({kind:'paths',viewBox:Object.freeze([...preview.viewBox]) as readonly [number,number,number,number],
    paths:Object.freeze(preview.paths.map(path=>Object.freeze({d:path.d,fill:path.fill,stroke:path.stroke,strokeWidth:path.strokeWidth})))});
}
export function copyLayerMetadata(row:LayerRowMetadata):LayerRowMetadata {
  return Object.freeze({id:row.id,parentId:row.parentId,depth:row.depth,name:row.name,owner:row.owner,sourceId:row.sourceId,glyph:copyLayerGlyph(row.glyph),
    hasChildren:row.hasChildren,expanded:row.expanded,mask:row.mask,accent:row.accent,visibility:row.visibility,lock:row.lock,
    directlyHidden:row.directlyHidden,directlyLocked:row.directlyLocked,canRename:row.canRename,canDrag:row.canDrag,canLock:row.canLock,canChangeVisibility:row.canChangeVisibility,
    ...(row.description===undefined?{}:{description:row.description}),...(row.presentationRevision===undefined?{}:{presentationRevision:row.presentationRevision}),
    ...(row.drawPreview===undefined?{}:{drawPreview:copyDrawPreview(row.drawPreview)})});
}
export function sameLayerMetadata(a:LayerRowMetadata,b:LayerRowMetadata) {
  const keys:readonly (keyof LayerRowMetadata)[]=['id','parentId','depth','name','owner','sourceId','hasChildren','expanded','mask','accent','visibility','lock','directlyHidden','directlyLocked','canRename','canDrag','canLock','canChangeVisibility','description','presentationRevision'];
  return keys.every(key=>a[key]===b[key])&&sameLayerGlyph(a.glyph,b.glyph)&&sameDrawPreview(a.drawPreview,b.drawPreview);
}
function sameDrawPreview(a:LayerDrawPreview|null|undefined,b:LayerDrawPreview|null|undefined) {
  if(a===b)return true;if(!a||!b||a.kind!==b.kind)return false;
  if(a.kind==='image'&&b.kind==='image')return a.src===b.src;
  if(a.kind==='color'&&b.kind==='color')return a.color===b.color;
  return a.kind==='paths'&&b.kind==='paths'&&a.viewBox.every((value,index)=>value===b.viewBox[index])&&a.paths.length===b.paths.length
    &&a.paths.every((path,index)=>{const other=b.paths[index];return !!other&&path.d===other.d&&path.fill===other.fill&&path.stroke===other.stroke&&path.strokeWidth===other.strokeWidth;});
}
function sameLayerGlyph(a:LayerGlyph,b:LayerGlyph) {
  if(a.kind!==b.kind||a.key!==b.key)return false;
  if(a.kind==='static'||b.kind==='static')return true;
  return a.viewBox.every((value,index)=>value===b.viewBox[index])&&a.paths.length===b.paths.length&&a.paths.every((path,index)=>path.d===b.paths[index]?.d&&path.strokeWidth===b.paths[index]?.strokeWidth);
}
export function layerRowClasses(row:LayerRowMetadata&LayerRowPaint,renaming=false,dragSource=false,drop?:{placement:string}) {
  return ['layer-row',row.selected&&'is-selected',row.selected&&!row.directSelected&&'is-selected-descendant',row.ancestor&&'is-ancestor',row.linkedAbove&&'is-linked-above',row.linkedBelow&&'is-linked-below',renaming&&'is-renaming',row.mask&&'has-trail',row.accent&&'layer-row--accent',row.visibility!=='visible'&&'layer-row--hidden',row.visibility!=='visible'&&`layer-row--${row.visibility}`,row.lock!=='unlocked'&&'layer-row--locked',row.lock!=='unlocked'&&`layer-row--${row.lock}`,dragSource&&'is-drag-source',drop&&'is-drop-target',drop&&`is-drop-${drop.placement}`].filter(Boolean).join(' ');
}

/** Preserve the existing nested .layer-item DOM without subscribing its topology to selection paint. */
export function layerBranches(rows: readonly LayerRowMetadata[], previous: readonly LayerBranch[] = []): readonly LayerBranch[] {
  // Close branches bottom-up. Reuse unchanged sibling subtrees so expanding
  // one group does not invalidate every memoized row in the document.
  const priorById = new Map<string, LayerBranch>();
  const pending = [...previous];
  while (pending.length) {
    const branch = pending.pop()!;
    priorById.set(branch.id, branch);
    for (const child of branch.children) pending.push(child);
  }
  const roots: LayerBranch[] = [];
  const stack: { id: string; depth: number; children: LayerBranch[] }[] = [];
  function closeBranch() {
    const { id, children } = stack.pop()!;
    const prior = priorById.get(id);
    const branch = prior && prior.children.length === children.length && children.every((child, i) => child === prior.children[i])
      ? prior : Object.freeze({ id, children: Object.freeze(children) });
    (stack.at(-1)?.children ?? roots).push(branch);
  }
  for (const row of rows) {
    while (stack.length && stack[stack.length - 1]!.depth >= row.depth) closeBranch();
    stack.push({ id: row.id, depth: row.depth, children: [] });
  }
  while (stack.length) closeBranch();
  return Object.freeze(roots);
}

/** Allow the original focus owner or the automatic body blur caused by its removal or dismissal. */
export function layerFocusMayApply(origin:Element|null,current:Element|null,body:Element|null) {
  return current===origin || current===body && !!origin && (!origin.isConnected || !!origin.closest?.('[hidden],[inert]') || origin.getClientRects?.().length===0);
}
