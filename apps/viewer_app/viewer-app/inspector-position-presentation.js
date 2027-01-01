import {positionConstraintUiValue} from './constraint-resize-utils.js';
/** Native-only presentation. Source records never cross the React bridge. */
export function createInspectorPositionPresentation(deps) {
 const {positionValues,rotationValue,parentForInspector,childContext,canMove,supportsConstraints,selectionBounds,autoLayoutInfo,nodeById,variantOwner,formatMetric,formatDegrees}=deps;
 const metric=(values)=>{const numbers=values.map(Number);return {mixed:!numbers.length||numbers.some(value=>!Number.isFinite(value)||Math.abs(value-numbers[0])>0.001),value:numbers[0]??0};};
 const field=(property,value,mixed,editable,scrubbable=true)=>Object.freeze({property,value:mixed?null:value,display:mixed?'Mixed':property==='rotation'?formatDegrees(value):formatMetric(value),editorValue:mixed?'Mixed':property==='rotation'?formatDegrees(value):String(value),mixed,editable:!!editable,scrubbable:!!editable&&scrubbable});
 function read({active=true,node=null,selection=null,textSelection=false,crop=false}={}){
  const empty={visible:false,multi:false,kicker:'',note:'',fields:Object.freeze([]),alignmentEnabled:false,rotateEnabled:false,flipEnabled:false,more:'none',layoutPositioning:null,autoLayoutChild:false,constraints:null};
  if(!active)return Object.freeze(empty);
  if(selection?.isMulti){
   const entries=selection.entries||[],nodes=entries.map(entry=>entry.inspectorNode).filter(Boolean);
   if(!selectionBounds(selection))return Object.freeze(empty);
   const movable=entries.length>0&&entries.every(entry=>entry.movable===true);
   const flow=nodes.map(item=>!!autoLayoutInfo(nodeById.get(item.parentId))&&String(item.layoutPositioning||item.positioning||'').toUpperCase()!=='ABSOLUTE');
   const allFlow=flow.length>0&&flow.every(Boolean),positions=nodes.map(positionValues),x=metric(positions.map(item=>item.x)),y=metric(positions.map(item=>item.y)),rotation=metric(nodes.map(rotationValue));
   return Object.freeze({...empty,visible:true,multi:true,kicker:textSelection?'':`${nodes.length} layers`,note:flow.some(Boolean)&&!textSelection?'Auto layout children follow their parent layout unless absolute positioned.':'',fields:Object.freeze([field('x',x.value,x.mixed,movable&&!allFlow,false),field('y',y.value,y.mixed,movable&&!allFlow,false),field('rotation',rotation.value,rotation.mixed,movable)]),alignmentEnabled:!allFlow,rotateEnabled:movable,flipEnabled:movable,more:'selection',layoutPositioning:textSelection&&allFlow?'FLOW':null,autoLayoutChild:textSelection&&allFlow});
  }
  if(!node)return Object.freeze(empty);
  const parent=parentForInspector(node),child=childContext(node,parent),flow=child.isAutoLayoutChild&&!child.isAbsolute,kind=String(node.kind||node.type||'').toUpperCase(),parentKind=String(parent?.type||parent?.kind||'').toUpperCase();
  const section=kind==='SECTION',componentSet=kind==='COMPONENT_SET'||String(node.type||'').toUpperCase()==='FRAME'&&Array.isArray(node.componentPropDefs)&&node.componentPropDefs.length>0;
  const pageParent=parentKind==='PAGE'||parentKind==='CANVAS',pageFrame=kind==='FRAME'&&pageParent;
  const position=positionValues(node),movable=canMove(node),constraintsAvailable=!section&&!flow&&typeof supportsConstraints==='function'?supportsConstraints(node):!flow;
  const constraints=constraintsAvailable?Object.freeze({horizontal:positionConstraintUiValue(node.constraints?.horizontal??node.horizontalConstraint??'LEFT','horizontal'),vertical:positionConstraintUiValue(node.constraints?.vertical??node.verticalConstraint??'TOP','vertical'),forcedOpen:child.isAbsolute===true}):null;
  return Object.freeze({...empty,visible:true,fields:Object.freeze([field('x',position.x,false,movable&&!flow),field('y',position.y,false,movable&&!flow),...(!section?[field('rotation',rotationValue(node),false,movable)]:[])]),alignmentEnabled:!section&&!flow&&!componentSet&&!!parent&&(pageFrame||!pageParent),rotateEnabled:!section&&kind!=='CONNECTOR'&&!crop,flipEnabled:!section&&!crop,more:kind==='VARIANT'||variantOwner(node)?'variant':'none',layoutPositioning:child.isAutoLayoutChild?(child.isAbsolute?'ABSOLUTE':'FLOW'):null,autoLayoutChild:child.isAutoLayoutChild===true,constraints});
 }
 return Object.freeze({read});
}
