/** Native records stay in this private projector. React receives declared scalars only. */
export function createSelectionHeaderPresentation(d) {
  const baseButton='design-icon-button design-icon-button--ghost';
  const readActions=new Set(['select-matching-layers','open-selection-actions','toggle-component-variant-multi-edit']);
  function read(node,context) {
    const route=node?d.route(node):'empty',editable=context.editable,masked=node?.mask===true||node?.isMask===true;
    const button=(key,icon,label,extra={})=>({kind:'button',key,icon,label,title:label,className:baseButton,enabled:true,...extra});
    const action=(key,icon,label,extra={})=>button(key,icon,label,{command:{kind:'action',action:key},enabled:editable||readActions.has(key),...extra});
    const menu=(key,icon,label,extra={})=>button(key,icon,label,{command:{kind:'menu',menu:key},popup:'menu',expanded:d.menuOpen(key),...extra});
    const more=()=>action('open-selection-actions','more','More actions',{popup:'menu',expanded:false});
    const matching=()=>action('select-matching-layers','selectMatching','Select matching layers');
    const component=()=>action('create-component','createSymbol','Create component');
    const mask=()=>action('toggle-mask-selection','maskSelection',masked?'Remove mask':'Use as mask',{checked:masked});
    const multi=()=>action('toggle-component-variant-multi-edit','multiEditVariants',d.multiEdit()?'Stop multi-editing':'Multi-edit variants',{checked:d.multiEdit()});
    const group=(key,className,label,children)=>({kind:'group',key,className,label,children});
    const booleanGroup=()=>group('boolean','design-frame-boolean-group','Boolean operations',[
      button('boolean-union','boolean-union','Union',{command:{kind:'boolean',operation:'UNION'},enabled:editable}),
      button('boolean-menu','caretDown','Boolean operations',{menu:'boolean-operations',popup:'menu',expanded:false}),
    ]);
    const ready=()=>{
      const supported=d.readySupported(node),active=d.ready(node);
      const primary=button('ready','devMode',supported?'Toggle ready for dev status':'Code view',{
        className:`${baseButton} design-ready-dev-primary${!supported||!active?' design-ready-dev-primary--standalone':''}`,
        ...(supported?{command:{kind:'action',action:'toggle-ready-for-dev'},checked:active,enabled:editable}:{}),
      });
      return supported&&active?group('ready','design-ready-dev-button-group','Toggle ready for dev status',[
        primary,menu('ready-for-dev-actions','caretDown','Ready for dev actions',{className:`${baseButton} design-ready-dev-trigger`}),
      ]):primary;
    };
    const header=(section,className,title,controls,extra={})=>({section,className:`design-section ${className}`,rowClass:'design-component-header-row',
      title,titleClass:'design-component-header-title',headingClass:'design-section-heading',controls,...extra});
    const frameTitle=(title)=>menu('frame-presets','caretDown',`${title}, Frame Dimension Presets`,{className:'design-frame-header-button',showLabel:true});
    let result=null;
    if(route==='mixed-text'||route==='mixed-selection') {
      const mixed=d.mixed(node),variant=d.multiEdit(),controls=[];
      const mixedBoolean=()=>button('boolean-menu','boolean-union','Boolean operations',{menu:'boolean-operations',popup:'menu',expanded:false,
        ...(mixed.booleanShared?{value:mixed.booleanValue}:{mixed:true})});
      const mixedMask=()=>action('toggle-mask-selection','maskSelection','Use as mask',mixed.maskShared?{pressed:mixed.maskValue}:{mixed:true});
      if(route==='mixed-text') {
        if(variant)controls.push(multi());
        controls.push(action('focus-mixed-text-content','multiEditText','Multi-edit text'));
        if(!mixed.editing&&!variant)controls.push(matching());
        if(variant){controls.push({...mixedMask(),checked:undefined});if(mixed.booleanAvailable)controls.push(mixedBoolean());}
        else {controls.push(menu('text-variable','applyVariable','Apply variable',{popup:'dialog'}));
          controls.push(mixed.editing?group('component-options','design-text-header-create-component-group','Create component options',[component(),button('component-options-static','caretDown','Create component options')]):more());}
      } else if(!mixed.hideActions||variant) {
        controls.push(variant?multi():action('toggle-ready-for-dev','devMode','Ready for dev',mixed.readyShared?{pressed:mixed.readyValue}:{mixed:true}),mixedMask());
        if(mixed.booleanAvailable)controls.push(mixedBoolean());
        if(!variant)controls.push(action('convert-to-section','frame','Wrap in new section',{enabled:editable&&mixed.sectionAvailable}));
      }
      result=header(route==='mixed-text'?'text':'frame',route==='mixed-text'?'design-text-header-section design-mixed-text-header-section':'design-frame-header-section design-mixed-selection-header-section',`${mixed.count} selected`,controls,
        {rowClass:'design-text-header-row',titleClass:'design-section-title',titleHeading:true,mixed:route==='mixed-text'?'text':'selection'});
    } else if(route==='text'||route==='connector') {
      const text=route==='text',variant=text&&d.variantOwned(node),variable=text?d.textVariable(node):null;
      const controls=variant?[multi(),...(d.multiEdit()?[]:[matching()])]:[matching()];
      controls.push(menu('text-link','textLink','Create link',{className:'design-text-header-link',checked:!!d.textLink(node),popup:'true',showLabel:text}));
      if(text&&!variant&&!variable)controls.push(menu('text-variable','applyVariable','Apply variable',{popup:'dialog'}));
      if(text)controls.push(more());
      result=header(text?'text':'connector',`design-text-header-section${text?'':' design-connector-header-section'}`,text?d.title(node):String(node.name||'Connector line'),controls,{
        rowClass:'design-text-header-row',titleClass:'design-section-title',
        ...(variable?{variable:{name:variable.name,open:menu('text-variable','variableString',variable.name,{className:'design-text-bound-variable',popup:'dialog',showLabel:true}),detach:action('detach-text-variable','effectDetachStyle','Detach variable')}}:{}),
      });
    } else if(route==='freeform-frame'||route==='auto-layout-frame') {
      const features=d.frameFeatures(node),controls=[];
      if(features.native)controls.push(component(),features.hasChildren?more():mask());
      else if(d.variantOwned(node))controls.push(menu('convert-to-slot','convertToSlot','Convert to slot',{popup:'dialog'}),multi(),...(d.multiEdit()?[]:[matching()]),more());
      else if(features.nested)controls.push(matching(),component(),mask(),booleanGroup());
      else controls.push(ready(),component(),more());
      result=header('frame','design-frame-header-section',d.title(node),controls,{rowClass:'design-text-header-row',titleClass:'design-section-title',titleMenu:frameTitle(d.title(node))});
    } else if(route==='local-frame') {
      const controls=[group('ready','design-ready-dev-button-group','Toggle ready for dev status',[
        button('ready-static','devMode','Toggle ready for dev status',{className:`${baseButton} design-ready-dev-primary`}),
        button('ready-menu-static','caretDown','Ready for dev actions',{className:`${baseButton} design-ready-dev-trigger`}),
      ]),button('component-static','createSymbol','Create component'),more()];
      result=header('frame','design-frame-header-section',d.title(node),controls,{rowClass:'design-text-header-row',titleClass:'design-section-title',titleMenu:frameTitle(d.title(node))});
    } else if(route==='local-section'||route==='local-slice') {
      const section=route==='local-section',title=section?'Section':'Slice';
      result=header(section?'section':'slice',section?'design-frame-header-section':'design-primitive-header-section',title,
        section?[action('toggle-ready-for-dev','devMode',d.ready(node)?'Remove ready for dev status':'Toggle ready for dev status',{checked:d.ready(node)})]:[component()],
        section?{rowClass:'design-text-header-row',titleClass:'design-section-title',titleMenu:frameTitle(title)}:{});
    } else if(route==='local-primitive') {
      result=header('primitiveShape','design-primitive-header-section',d.localPrimitiveTitle(node),[matching(),mask(),more()],{primitiveType:String(node.kind||'').toLowerCase()});
    } else if(route==='vector'||route==='local-vector') {
      const local=route==='local-vector',vector=d.vector(node,local),label=vector.editing?'Done editing path':'Edit path';
      result=header('vectorPath','design-vector-header-section',local&&d.localVectorTitle(node)==='Arrow'?'Arrow':'Vector path',[
        action(local?'toggle-local-vector-edit-mode':'toggle-vector-edit-mode','editObject',label,{pressed:vector.editing,enabled:editable&&vector.editable}),
        matching(),component(),...(local?[mask()]:[]),more(),
      ],{...(!local?{rowClass:'design-text-header-row',maskRow:{...mask(),className:'design-header-mask-toggle',showLabel:true},hint:vector.hint}:{})});
    } else if(route==='primitive'||route==='line') {
      const family=d.primitiveFamily(node),variant=d.primitiveMulti(node),controls=[];
      if(d.video(node)) {
        if(d.cropActive(node))controls.push(action('crop-image','cropImage','Crop image',{pressed:true,testId:'toolbar-action-crop-image'}));
        else controls.push({...matching(),testId:'toolbar-action-select-matching'},action('crop-image','cropImage','Crop image',{testId:'toolbar-action-crop-image'}),{...more(),testId:'selection-actions-overflow-menu-button'});
      } else {
        if(variant)controls.push(multi());
        if(!d.multiEdit()&&(!['line','rectangle','ellipse'].includes(family)||masked&&family==='line'))controls.push(matching());
        if(['line','rectangle','ellipse'].includes(family)) {
          if(!variant)controls.push(component());controls.push(mask());if(!masked)controls.push(booleanGroup());
          controls.push(family==='line'?more():action('toggle-vector-edit-mode','editObject','Edit object'));
        } else if(family==='boolean') {controls.push(mask());if(!masked)controls.push(booleanGroup());}
      }
      result=header('primitiveShape','design-primitive-header-section',d.primitiveTitle(node),controls,{primitiveType:family,...(variant?{subtitle:'Multi-edit variants'}:{})});
    }
    if(route==='generic')result={section:'generic',className:'design-top-card',rowClass:'design-top-row',title:'',titleClass:'',headingClass:'',
      titleMenu:menu('frame-presets','caretDown',d.kindLabel(node),{className:'design-node-pill',showLabel:true}),
      controls:[...(d.readySupported(node)?[ready()]:[]),more()],
      generic:{icon:d.kindIcon(node),label:d.kindLabel(node),caption:String(node.name||'Untitled layer'),readySupported:d.readySupported(node)}};
    const boolean=d.isBoolean(node)?{value:d.booleanValue(node),label:d.booleanLabel(d.booleanValue(node)),children:d.childCount(node),
      initialOpen:d.booleanInitiallyOpen(),bodyId:d.booleanBodyId(),options:d.booleanOptions()}:null;
    return {header:context.headerActive?result:null,mask:context.maskActive&&masked?{value:d.maskValue(node),label:d.maskLabel(node),options:d.maskOptions()}:null,
      boolean:context.headerActive&&result&&boolean?boolean:null};
  }
  return Object.freeze({read});
}
