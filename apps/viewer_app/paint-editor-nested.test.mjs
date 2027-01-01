import { DESIGN_SHADER_FILL_PRESETS as shaderPresets } from './viewer-app/shader-presets.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createPaintEditorPresentation } from './viewer-app/paint-editor-presentation.js';
import { viewerFunctionSource } from './viewer-app/viewer-function-test-support.mjs';
import * as utils from './core/utils.js';
import * as contrast from './viewer-app/color-contrast-utils.js';
import * as library from './viewer-app/color-variable-library-picker.js';
import * as styleCatalog from './viewer-app/page-style-catalog-utils.js';
import { providerFillStylesForFilter } from './viewer-app/provider-fill-style-catalogs.js';
import { documentStyleDescription } from './viewer-app/document-style-metadata.js';
import { COLOR_MODELS, colorModelLabelForValue } from './viewer-app/color-model-data.js';
import { imageEditorScaleMode } from './viewer-app/image-toolbar-presets.js';
import { APPEARANCE_BLEND_MODE_GROUPS, DESIGN_FILL_SWATCHES } from './viewer-app/inspector-options-data.js';
import { ASSET_LIBRARY_SWATCHES } from './viewer-app/assets-data.js';
import { DRAW_COLOR_SWATCHES } from './viewer-app/palette-data.js';
import { paintColorVariableId } from './data/paint-variable-bindings.js';
import { createVariableResolver, createVariableIdentityMap } from './data/variable-resolver.js';
import { variableManagerValueForMode, variableManagerValueRecord } from './viewer-app/variable-manager-model.js';
import { fontWeightForStyle } from './viewer-app/typography-mutation-utils.js';

const source = readFileSync(new URL('./viewer-app.js', import.meta.url), 'utf8');
const native = (name, env) => Function('env', `with(env){return (${viewerFunctionSource(source, name)});}`)(env);
const solid = (extra = {}) => ({ type: 'SOLID', color: '#336699', opacity: .4567, ...extra });
const shape = (paint = solid(), collection = 'fills', extra = {}) => ({ id: 'shape', type: 'RECTANGLE', [collection]: [paint], ...extra });
const defaultUi = { tab: 'custom', model: 'hex' };
const uiToState = { tab: 'colorPickerTab', model: 'colorPickerColorModel', blendMenuOpen: 'colorPickerBlendMenuOpen', modelMenuOpen: 'colorPickerModelMenuOpen', contrastOpen: 'colorPickerContrastOpen', contrastDetailsOpen: 'colorPickerContrastDetailsOpen', contrastSettingsOpen: 'colorPickerContrastSettingsOpen', contrastCategory: 'colorPickerContrastCategory', contrastLevel: 'colorPickerContrastLevel', activeGradientStop: 'colorPickerActiveGradientStop', gradientTypeMenuOpen: 'colorPickerGradientTypeMenuOpen', gradientStopColorOpen: 'colorPickerGradientStopColorOpen', mediaScaleMenuOpen: 'colorPickerMediaScaleMenuOpen', patternSourcePicking: 'colorPickerPatternSourcePicking', librarySearch: 'colorPickerLibrarySearch', libraryFilter: 'colorPickerLibraryFilter', libraryMenuOpen: 'colorPickerLibraryMenuOpen', librariesGrid: 'colorPickerLibrariesGrid', swatchSet: 'colorPickerSwatchSet', swatchMenuOpen: 'colorPickerSwatchMenuOpen', shaderOpen: 'colorPickerShaderOpen', shaderSearch: 'colorPickerShaderSearch', shaderUpgradeOpen: 'colorPickerShaderUpgradeOpen', providerStyleViewerId: 'providerFillStyleViewerId' };
function fixture({ variables = [], variableCollections = [], styles = [], providerStyles = [], libraries = [], modes = new Map(), node = shape(), editor = { collection: 'fills', index: 0 }, input = {}, ui = {}, background = '#ffffff' } = {}) {
  const calls = [], state = Object.fromEntries(Object.entries({ ...defaultUi, ...ui }).map(([key, value]) => [uiToState[key] || key, value]));
  const env = { nativeColorStyleEditor: null, ...library, ...styleCatalog, ...contrast, utils, state, COLOR_MODELS, colorModelLabelForValue, imageEditorScaleMode, APPEARANCE_BLEND_MODE_GROUPS,
    DESIGN_FILL_SWATCHES, ASSET_LIBRARY_SWATCHES, DRAW_COLOR_SWATCHES, DESIGN_SHADER_FILL_PRESETS: shaderPresets, shaderPresets,
    variableManagerValueForMode, variableManagerValueRecord, fontWeightForStyle, paintColorVariableId, providerFillStylesForFilter, documentStyleDescription,
    window: { innerWidth: 1440, innerHeight: 1000 }, figmaIconMarkup: () => '',
    escapeHtml: value => String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'),
    variableById: createVariableIdentityMap(variables), variableCollectionById: new Map(variableCollections.map(record => [record.id, record])), variableResolver: createVariableResolver({ variables, variableCollections }), variableCollections, variables,
    variableLibraries: libraries, providerFillStyles: providerStyles, providerFillStyleById: new Map(providerStyles.map(style => [style.id, style])),
    activeVariableModesForNode: record => { calls.push(['modes', record]);return modes; },
    variableCollectionRows: () => { calls.push(['catalog']);return variableCollections.map(collection => ({ ...collection, variables: variables.filter(variable => variable.collectionId === collection.id) })); },
    localStyleNodes: () => styles,
    designVariableDisplayName: variable => variable.name,
    isPrimitiveShapeDesignSelection: record => record.type === 'RECTANGLE',
    selectionColorVariableIsCompatible: variable => !variable.scopes?.length || variable.scopes.includes('ALL_FILLS'),
    readPaintCollection: (record, collection) => record[collection] || [],
    selectionColorStackPreview: paints => paints.map(paint => paint.color).join(', '),
    styleRefMatchesNode: (ref, style) => ref?.id === style.id,
    sceneDocumentImageHref: paint => { calls.push(['asset', paint]);return paint.imageUrl || paint.posterUrl || ''; },
    sceneDocumentVideoHref: paint => paint.videoUrl || '',
    shortType: value => text(value).toLowerCase().replaceAll('_', ' '),
    selectedLocalInspectorTarget: () => null, selectedNode: () => node, contrastSelectionNode: () => node,
    contrastBackgroundColorForNode: () => background,
    inspectorVariableColorPickerPopoverPosition: () => ({ left: 500, top: 80 }), mediaColorPickerPopoverPosition: () => ({ left: 500, top: 80 }), colorPickerPopoverPosition: () => ({ left: 500, top: 80 }), designInspectorSidePopoverPosition: () => ({ left: 500, top: 80 }),
    cloneVariableDefinitionState: value => value, variableDefinitionStateSignature: () => 'definitions', designVariablesPreviewImportedSignature: 'definitions', variablesPreviewDefinitionsUnchanged: () => true,
    currentPageColorSwatches: () => [{ hex: '000000', bordered: true, usageCount: 3 }, { hex: 'FF0000', opacity: .5, checker: true }],
    wcagContrastRatio: contrast.contrastRatio,
  };
  for (const name of ['rgbaParts', 'figmaColorChannelByte', 'rgbaToHex', 'colorHexToken', 'rgbaFromParts', 'rgbaFromPreciseParts', 'rgbToHsv', 'hsvToRgb', 'paintDisplayColor', 'paintPreviewBackground', 'assetPreviewUrlForPaint', 'videoPreviewUrlForPaint', 'designColorPickerVariantForEditor', 'gradientStopsForPaint', 'defaultGradientCompanionColor', 'defaultPaintForType', 'roundMetric', 'imageAdjustmentValues', 'imageAdjustmentFilter', 'imageAdjustmentFilterStyle', 'imageTransformRotationDegrees', 'normalizeLayoutGuide', 'selectedLayoutGuides', 'variableResolvedType', 'variableValueForMode', 'variableValueColor', 'colorContrastRatio', 'paintCssColorWithOpacity']) env[name] = native(name, env);
  const projector = createPaintEditorPresentation(env), args = { active: true, editable: true, node, editor, ...input }, currentUi = { ...defaultUi, ...ui };
  const result = () => projector.read(args, currentUi);
  const html = () => native('designFillColorPickerMarkup', env)(node, editor, { left: 900, right: 920, top: 100, bottom: 124 }, {
    variant: input.variantOverride, itemOverride: input.itemOverride, allowMissingPaint: input.allowMissingPaint,
    dataCollection: input.dataCollection, dataIndex: input.dataIndex, gradientStopIndex: input.gradientStopIndex, activePickerTabOverride: input.activePickerTabOverride,
  });
  return { projector, args, ui: currentUi, env, calls, node, result, html };
}
const text = value => value == null ? '' : String(value);
const deepFreeze = value => { if (value && typeof value === 'object') { Object.values(value).forEach(deepFreeze);Object.freeze(value); }return value; };
function tagWith(html, attribute, value) { return [...html.matchAll(/<[^>]+>/g)].map(match => match[0]).find(tag => tag.includes(`${attribute}="${value}"`)); }
function attr(tag, name) { return tag?.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1]; }
const drawVariant = { name: 'drawColor', popoverClassName: 'design-color-picker-popover--draw-color', customTabLabel: 'Solid', librariesTabLabel: 'Gradient', showLibrariesTab: true, showCreateStyleAction: false, showPaintTypeControls: false, showBlendControls: false, showContrastControls: false, allowColorModelMenu: true, allowNonSolidPaintTypes: false, customHeight: 444 };
const stopVariant = { name: 'gradientStop', showLibrariesTab: true, showCreateStyleAction: false, showPaintTypeControls: false, showBlendControls: false, showContrastControls: false, allowColorModelMenu: true, allowNonSolidPaintTypes: false };


import { createPaintEditorNestedPresentation } from './viewer-app/paint-editor-nested-presentation.js';
import { colorStylePreviewBackground, colorStyleNodeWithEditorField, colorStylePaintsAfterAction } from './viewer-app/color-style-editor.js';
import { figmaIconMarkup } from './viewer-app/figma-icon-markup.js';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const {outputFiles}=await build({stdin:{contents:`
export * from './src/features/paint-editor/components/nested';
export * from './src/features/paint-editor/components/nested/atoms/PaintNestedField';
export * from './src/features/paint-editor/components/nested/atoms/PaintNestedIcon';
export {createElement} from 'react';export {renderToStaticMarkup} from 'react-dom/server';`,resolveDir:fileURLToPath(new URL('.',import.meta.url))},bundle:true,write:false,platform:'node',format:'esm',jsx:'automatic',banner:{js:`import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});`}});
const api=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const render=(component,props)=>api.renderToStaticMarkup(api.createElement(component,props));
function leaves(element){if(element==null||typeof element!=='object')return[];if(Array.isArray(element))return element.flatMap(leaves);if(typeof element.type==='function')return leaves(element.type(element.props));return[element,...leaves(element.props?.children)];}
function event(extra={}){return{key:'',button:0,ctrlKey:false,metaKey:false,nativeEvent:{isComposing:false},currentTarget:{value:''},target:{},prevented:0,stopped:0,preventDefault(){this.prevented++;},stopPropagation(){this.stopped++;},...extra};}
const labels=(nodes,label)=>nodes.filter(n=>n.props?.['aria-label']===label);
const field=(nodes,key)=>nodes.find(n=>n.props?.['data-paint-nested-field']===key);
const attrs=(html,key)=>[...html.matchAll(new RegExp(`\\b${key}="([^"]*)"`,'g'))].map(m=>m[1]);
const classTags=(html,className)=>[...html.matchAll(/<[^>]+>/g)].map(m=>m[0]).filter(tag=>attr(tag,'class')?.split(' ').includes(className));
const variable=(id,name,collectionId='palette',extra={})=>({id,name,collectionId,resolvedType:'COLOR',scopes:['ALL_FILLS'],values:[{modeId:'light',value:{color:'#123456'}}],...extra});
const collections=()=>[
 {id:'target',name:'Target',modes:[{id:'light',name:'Light'}]},
 {id:'palette',name:'Palette',modes:[{id:'light',name:'Light'},{id:'dark',name:'Dark'}]},
 {id:'foreign',name:'Foreign',readOnly:true,modes:[{id:'light',name:'Light'}]},
 {id:'deleted',name:'Deleted',isSoftDeleted:true,modes:[{id:'light',name:'Light'}]},
 {id:'empty',name:'No modes',modes:[]},
];
function nestedFixture(options={}){
 const node=options.node||shape(solid());
 const style=options.style||{id:'style',styleType:'FILL',name:'Surface/Card',description:'Shared surface',fills:[solid()]};
 const draft=options.draft||{scope:{key:'captured'},tab:'variable',collection:'fills',paintIndex:0,collectionId:'target',name:'Color',description:'',aliasVariableId:'',detached:false,aliasPickerOpen:false,aliasPickerTab:'libraries',aliasSearch:'',aliasLibraryMenuOpen:false,sourceColor:'rgba(17,34,51,.4567)',draftPaint:solid(),stylePaints:[solid()],left:500,top:80};
 const styleDraft=options.styleDraft||{styleId:style.id,name:String(style.name||''),description:documentStyleDescription(style),left:500,top:80};
 const h=fixture({node,variables:options.variables||[],variableCollections:options.variableCollections||collections(),modes:options.modes||new Map(),ui:options.ui||{}}),env=h.env;
 Object.assign(env,{figmaIconMarkup,colorStylePreviewBackground,
   clamp:utils.clamp,clonePaintList:value=>structuredClone(value||[]),clonePaint:value=>structuredClone(value),nodeById:new Map([[style.id,style]]),
   selectionColorScopeIsCurrent:scope=>scope===draft.scope&&options.current!==false,
   styleVariableCreateSourceNode:()=>node,
 });
 env.state.styleVariableCreateDialog=draft;
 for(const name of ['variableManagerCollectionIsWritable','styleVariableCreateCollectionRows'])env[name]=native(name,env);
 env.selectionColorStackPreview=native('selectionColorStackPreview',env);
 const projector=createPaintEditorNestedPresentation({...env,collectionRows:env.styleVariableCreateCollectionRows,
   readDraftPicker:(sourceNode,currentDraft,editable)=>{
     const paint=(currentDraft.tab==='style'?currentDraft.stylePaints[currentDraft.stylePaintIndex]:currentDraft.draftPaint)||solid({color:currentDraft.sourceColor,opacity:1});
     return createPaintEditorPresentation(env).read({active:true,editable,node:{...sourceNode,styleVariableDraft:[paint]},editor:{collection:'styleVariableDraft',index:0},itemOverride:paint,activePickerTabOverride:'custom',variantOverride:{name:'styleVariableDraft',showLibrariesTab:true,showCreateStyleAction:false,showPaintTypeControls:false,showBlendControls:false,showContrastControls:false,allowColorModelMenu:true,allowNonSolidPaintTypes:false,customHeight:496,popoverClassName:'design-style-variable-alias-picker'}},options.ui||{});
   },
 });
 const input={active:true,current:options.current!==false,editable:options.editable!==false,node,draft,librariesGrid:options.ui?.librariesGrid===true};
 const calls=[],callbacks=Object.fromEntries(['command','field','key','menuKey'].map(key=>[key,(...args)=>{calls.push([key,...args]);return options.accept===true;}]));
 const customCallbacks=Object.fromEntries(['command','request','updateUi','selectTab','close','key','gradientStrip','field','pointer','sliderKey','menuKey','drag','description','surface'].map(key=>[key,(...args)=>{calls.push(['custom-'+key,...args]);return false;} ]));
 const position={left:500,top:80,availableHeight:904,extraHeight:Math.min(Math.max(0,(draft.stylePaints.length||1)-1)*32,586)};
 const styleInput={active:true,current:options.current!==false,editable:options.editable!==false,style,draft:styleDraft};
 const props=(kind='create')=>({snapshot:kind==='style'?projector.readStyle(styleInput):kind==='alias'?projector.readAlias(input):projector.readCreate(input),callbacks,customCallbacks,position,idPrefix:'nested-test'});
 const component=kind=>kind==='style'?api.PaintLocalStyleEditor:kind==='alias'?api.PaintDefinitionAlias:api.PaintDefinitionForm;
 return{...h,env,style,draft,styleDraft,input,styleInput,projector,calls,callbacks,customCallbacks,props,
   nodes:(kind,overrides={})=>leaves(api.createElement(component(kind),{...props(kind),...overrides})),
   html:(kind,overrides={})=>render(component(kind),{...props(kind),...overrides}),
   old:kind=>native(kind==='alias'?'styleVariableCreateAliasPickerMarkup':'styleVariableCreateDialogMarkup',env)(node),
 };
}

test('cold inactive/current/type/provider guards do not inspect any native helpers or catalog',()=>{
 const poison=new Proxy({}, {get(){assert.fail('cold dependency access');}}),p=createPaintEditorNestedPresentation(poison);
 for(const input of [null,{}, {active:false,node:poison,draft:poison},{active:true,current:false,node:poison,draft:poison},{active:true,current:true,node:null,draft:{}}]){assert.equal(p.readStyle(input),null);assert.equal(p.readCreate(input),null);assert.equal(p.readAlias(input),null);}
 for(const style of [{id:'s',styleType:'TEXT'},{id:'s',styleType:'FILL',catalogOnly:true},{id:'other',styleType:'FILL'}])assert.equal(p.readStyle({active:true,current:true,style,draft:{styleId:'s'}}),null);
 assert.equal(p.readAlias({active:true,current:true,node:{},draft:{collection:'fills',aliasPickerOpen:false}}),null);
});

test('local style projection keeps complete native row/order/preview/metadata and rounded opacity contracts',()=>{
 const paints=[solid({opacity:.4567}),{type:'IMAGE',imageUrl:'/private/a.png',opacity:.1234},{type:'GRADIENT_RADIAL',gradientStops:[{position:0,color:'#123456'},{position:1,color:'#abcdef'}],visible:false}];
 const h=nestedFixture({style:{id:'style',styleType:'FILL',name:'Surface/Card',styleDescription:'Shared',fills:paints}}),dto=h.projector.readStyle(h.styleInput),html=h.html('style');
 assert.deepEqual(dto.rows.map(row=>row.sourceIndex),[2,1,0]);assert.equal(dto.rows[2].opacityLabel,'46');assert.equal(dto.description,'Shared');assert.equal(dto.height,332);
 assert.equal(classTags(html,'design-color-style-editor-row').length,3);assert.equal(classTags(html,'design-color-style-editor-swatch').length,3);assert.equal(classTags(html,'design-color-style-editor-kind').length,2);assert.equal(classTags(html,'design-color-style-editor-color').length,1);assert.equal(classTags(html,'design-text-style-editor-meta').length,1);assert.equal(classTags(html,'design-color-style-editor-visibility').length,3);
 assert(attrs(html,'d').length>0);
 assert.ok(html.includes('height:332px'));assert.equal(dto.preview,colorStylePreviewBackground(paints,{imageUrlForPaint:h.env.assetPreviewUrlForPaint,backgroundForPaint:paint=>paint.type==='SOLID'?h.env.paintCssColorWithOpacity(paint,'transparent'):h.env.paintPreviewBackground(paint,h.env.paintDisplayColor(paint,'transparent'))}));
 assert.deepEqual(paints,h.style.fills);
});

test('empty and tall local style forms preserve native empty state and height cap without fake paint controls',()=>{
 for(const count of [0,20]){const h=nestedFixture({style:{id:'style',styleType:'FILL',fills:Array.from({length:count},()=>solid())}}),dto=h.projector.readStyle(h.styleInput);assert.equal(dto.height,count?448:264);assert.equal(classTags(h.html('style'),'design-color-style-editor-row').length,count);assert.equal(h.html('style').includes('No fills'),!count);}
});

test('creation style form preserves fractions, reverse source indices, variable labels and non-solid navigation',()=>{
 const h=nestedFixture({variables:[variable('color','Brand/Surface')]});h.draft.tab='style';h.draft.stylePaints=[solid({opacity:.4567}),solid({colorVariableId:'color'}),{type:'GRADIENT_LINEAR',gradientStops:[{position:0,color:'#fff'},{position:1,color:'#000'}],opacity:.12345},{type:'IMAGE',imageUrl:'/private/image.png'}];
 const dto=h.projector.readCreate(h.input),old=h.old(),html=h.html(),nodes=h.nodes();
 assert.deepEqual(dto.rows.map(r=>r.sourceIndex),[3,2,1,0]);assert.equal(dto.rows[3].opacityLabel,'45.67');assert.equal(dto.rows[2].label,'Brand/Surface');assert.equal(dto.rows[2].colorInput,false);assert.equal(dto.rows[1].label,'linear');
 for(const cls of ['design-style-variable-create-paint-row','design-style-variable-create-paint-label','design-style-variable-create-visibility','design-style-variable-create-paint-opacity'])assert.equal(classTags(html,cls).length,classTags(old,cls).length,cls);
 assert.equal(field(nodes,'definition-paint:0:opacity').props.value,'45.67');assert.equal(field(nodes,'definition-paint:1:color'),undefined);assert.ok(html.includes('Create style'));
});

test('variable form shows direct color alpha or the resolved alias without materializing source records',()=>{
 const vars=[variable('white','Base/White','palette',{values:[{modeId:'light',value:{color:'#fff'}}]}),variable('black','Base/Black','palette',{values:[{modeId:'light',value:{color:'#000'}}]}),variable('surface','UI/Surface','palette',{values:[{modeId:'light',value:{type:'ALIAS',aliasId:'white'}},{modeId:'dark',value:{type:'ALIAS',aliasId:'black'}}]})];
 const h=nestedFixture({variables:vars,modes:new Map([['palette','dark']])});let dto=h.projector.readCreate(h.input);assert.equal(dto.direct.hex,'112233');assert.equal(dto.direct.opacityLabel,'45.67');assert.equal(field(h.nodes(),'definition-value:opacity').props.value,'45.67');h.draft.aliasVariableId='surface';dto=h.projector.readCreate(h.input);assert.equal(dto.alias.color,'#000');assert.equal(dto.alias.shown,true);assert.equal(field(h.nodes(),'definition-value:color'),undefined);assert.ok(h.old().includes('UI/Surface'));assert.ok(h.html().includes('UI/Surface'));
 h.draft.detached=true;assert.equal(h.projector.readCreate(h.input).alias.shown,false);assert.equal(h.draft.sourceColor,'rgba(17,34,51,.4567)');
});

test('writable collections and no-collection auto-create presentation follow actual native policy',()=>{
 const h=nestedFixture();h.draft.collectionMenuOpen=true;const dto=h.projector.readCreate(h.input);assert.deepEqual(dto.collections.map(row=>row.id),['target','palette']);assert.equal(dto.collectionLabel,'Target');assert.equal(classTags(h.html(),'design-style-variable-create-collection-menu').length,1);assert.equal(classTags(h.old(),'design-style-variable-create-collection-menu').length,1);
 const empty=nestedFixture({variableCollections:[]});empty.draft.collectionId='';assert.ok(empty.html().includes('has-no-collections'));assert.equal(labels(empty.nodes(),'Collection').length,0);assert.ok(empty.html().includes('Create variable'));
 h.draft.collectionId='removed';assert.equal(h.projector.readCreate(h.input).collectionLabel,'Target','native presentation fallback only');assert.equal(h.draft.collectionId,'removed','projector must not replace stale captured target');
});

test('alias catalog excludes target/read-only/deleted collections and obeys native scopes, modes and nested folders',()=>{
 const variables=[variable('own','Own','target'),variable('a','Base/A'),variable('z','Base/Z','palette',{sortPosition:'a'}),variable('deleted','Gone','palette',{isSoftDeleted:true}),variable('stroke','Stroke','palette',{scopes:['STROKE']}),variable('text','Text','palette',{scopes:['TEXT_FILL']}),variable('foreign','Foreign','foreign'),variable('none','Unscoped','palette',{scopes:[]})];
 const h=nestedFixture({variables});h.draft.aliasPickerOpen=true;h.draft.aliasVariableId='a';const dto=h.projector.readAlias(h.input),old=h.old('alias'),html=h.html('alias');
 assert.deepEqual(dto.groups.flatMap(g=>g.rows).map(r=>r.id),['a','none','z']);assert.equal(dto.groups[0].rows.find(r=>r.id==='a').selected,true);
 for(const cls of ['design-color-picker-library-section-heading','design-color-picker-library-group-row','design-color-picker-library-variable-row'])assert.equal(classTags(html,cls).length,classTags(old,cls).length,cls);
 h.draft.collection='strokes';assert.deepEqual(h.projector.readAlias(h.input).groups.flatMap(g=>g.rows).map(r=>r.id),['stroke','none']);
});

test('alias search/list-grid/source affordances preserve the local-only native limitation',()=>{
 const h=nestedFixture({variables:[variable('a','Base/A'),variable('b','Base/B')],ui:{librariesGrid:true}});h.draft.aliasPickerOpen=true;h.draft.aliasLibraryMenuOpen=true;let dto=h.projector.readAlias(h.input);assert.equal(dto.grid,true);assert.deepEqual(dto.sources.filter(s=>s.selected).map(s=>s.value),['local']);assert.equal(dto.sources.length,5);
 assert.equal(classTags(h.html('alias'),'design-color-picker-library-grid-row').length,classTags(h.old('alias'),'design-color-picker-library-grid-row').length);h.draft.aliasSearch='base/a';dto=h.projector.readAlias(h.input);assert.equal(dto.grid,false);assert.equal(dto.gridRequested,true);assert.equal(dto.gridToggleVisible,false);assert.equal(dto.groups[0].headingVisible,false);assert.deepEqual(dto.groups[0].rows.map(r=>r.id),['a']);h.draft.aliasSearch='not present';assert.equal(h.projector.readAlias(h.input).emptyText,'No matching color variables.');
});

test('Custom alias branch composes the actual shared picker projection and controls rather than a placeholder',()=>{
 const h=nestedFixture();h.draft.aliasPickerOpen=true;h.draft.aliasPickerTab='custom';const dto=h.projector.readAlias(h.input);assert.equal(dto.kind,'custom');assert.equal(dto.picker.target.collection,'styleVariableDraft');assert.equal(dto.picker.paintType.visible,false);assert.equal(dto.picker.create.visible,false);assert.equal(dto.picker.metrics.height,496);assert.ok(h.html('alias').includes('design-color-spectrum'));
 const input=h.nodes('alias').find(n=>n.props?.['data-paint-editor-control']==='field:hex');input.props.onFocus(event());assert.equal(h.calls[0][0],'custom-field');assert.deepEqual(h.calls[0][1],{kind:'field',field:'hex'});
});

test('all nested snapshots are detached JSON-only immutable data and helper reads do not rewrite native drafts',()=>{
 const h=nestedFixture({variables:[variable('a','Base/A')]});h.draft.aliasPickerOpen=true;const before=structuredClone({draft:h.draft,style:h.style,styleDraft:h.styleDraft});
 for(const dto of [h.projector.readStyle(h.styleInput),h.projector.readCreate(h.input),h.projector.readAlias(h.input)]){const visit=value=>{if(value&&typeof value==='object'){assert.ok(Object.isFrozen(value));assert.ok(![h.draft,h.style,h.styleDraft,h.node].includes(value));Object.values(value).forEach(visit);}else{assert.ok(['string','boolean','number','undefined'].includes(typeof value)||value===null);}};visit(dto);assert.deepEqual(JSON.parse(JSON.stringify(dto)),dto);}
 assert.deepEqual({draft:h.draft,style:h.style,styleDraft:h.styleDraft},before);
});

test('local metadata and paint inputs forward only raw controlled events and native source indices',()=>{
 const h=nestedFixture({style:{id:'style',styleType:'FILL',fills:[solid(),solid({color:'#abcdef'})]}}),nodes=h.nodes('style'),name=field(nodes,'style-metadata:name'),color=field(nodes,'style-paint:1:color');
 name.props.onFocus(event());name.props.onChange(event({currentTarget:{value:'  Draft / Name  '}}));name.props.onBlur(event());
 color.props.onChange(event({currentTarget:{value:'xyz'}}));const enter=event({key:'Enter'});color.props.onKeyDown(enter);
 assert.deepEqual(h.calls.map(([kind,control,e])=>[kind,control,e.kind,e.value]),[
 ['field',{kind:'style-metadata',field:'name'},'focus',undefined],['field',{kind:'style-metadata',field:'name'},'input','  Draft / Name  '],['field',{kind:'style-metadata',field:'name'},'blur',undefined],['field',{kind:'style-paint',sourceIndex:1,field:'color'},'input','xyz'],['field',{kind:'style-paint',sourceIndex:1,field:'color'},'key',undefined]]);
 assert.equal(enter.stopped,1);assert.equal(enter.prevented,0);assert.equal(h.styleDraft.name,'','components do not patch the captured draft');assert.equal(h.style.fills[1].color,'#abcdef');
});

test('matching control owns raw invalid/IME draft; unrelated rows retain projected values',()=>{
 const h=nestedFixture(),edit={control:{kind:'definition-value',field:'color'},draft:'未完成',composing:true,invalid:true},nodes=h.nodes(undefined,{edit}),input=field(nodes,'definition-value:color'),opacity=field(nodes,'definition-value:opacity');
 assert.equal(input.props.value,'未完成');assert.equal(input.props['aria-invalid'],true);assert.equal(opacity.props.value,'45.67');assert.equal(opacity.props['aria-invalid'],undefined);
 input.props.onCompositionStart(event({currentTarget:{value:'未'}}));input.props.onChange(event({currentTarget:{value:'未完成'}}));input.props.onKeyDown(event({key:'Enter'}));input.props.onCompositionEnd(event({currentTarget:{value:'AABBCC'}}));
 assert.deepEqual(h.calls.map(call=>call[2].kind),['composition-start','input','composition-end']);assert.equal(h.calls[1][2].composing,true);assert.equal(h.draft.sourceColor,'rgba(17,34,51,.4567)');
});

test('read-only inputs block mutations but still route Escape and Tab to their surface owner',()=>{
 const h=nestedFixture({editable:false,accept:true}),input=field(h.nodes('style'),'style-metadata:name');
 input.props.onFocus(event());input.props.onBlur(event());input.props.onChange(event({currentTarget:{value:'no'}}));input.props.onCompositionEnd(event());
 assert.equal(h.calls.length,0);for(const key of ['Escape','Tab']){const e=event({key});input.props.onKeyDown(e);assert.equal(e.stopped,1);assert.equal(e.prevented,1);}
 assert.deepEqual(h.calls.map(call=>call.slice(0,2)),[['key','local-style'],['key','local-style']]);
 input.props.onKeyDown(event({key:'Enter'}));assert.equal(h.calls.length,2,'read-only Enter cannot invoke a commit or submit');
});

test('visibility checkboxes preserve native Space activation but route Escape to the nested owner',()=>{
 for(const [kind,surface]of [['style','local-style'],[undefined,'definition']]){const h=nestedFixture({accept:true});h.draft.tab='style';const box=h.nodes(kind).find(n=>n.type==='input'&&n.props.type==='checkbox');
 const escape=event({key:'Escape'});box.props.onKeyDown(escape);assert.equal(escape.prevented,1);assert.equal(escape.stopped,1);assert.equal(h.calls[0][0],'key');assert.equal(h.calls[0][1],surface);
 const space=event({key:' '});box.props.onKeyDown(space);assert.equal(space.prevented,0);box.props.onChange(event({currentTarget:{checked:false}}));assert.equal(h.calls.at(-1)[1].visible,false);
 }
});

test('local style actions emit exactly one explicit intent with reverse displayed source indices',()=>{
 const h=nestedFixture({style:{id:'style',styleType:'FILL',fills:[solid(),solid()]}}),nodes=h.nodes('style');
 for(const label of ['Delete style','Close','Add fill'])labels(nodes,label)[0].props.onClick(event());
 labels(nodes,'Remove')[0].props.onClick(event());nodes.find(n=>n.type==='input'&&n.props.type==='checkbox').props.onChange(event({currentTarget:{checked:false}}));
 assert.deepEqual(h.calls.map(call=>call[1]),[{kind:'style-delete'},{kind:'style-close'},{kind:'style-add'},{kind:'style-remove',sourceIndex:1},{kind:'style-toggle',sourceIndex:1,visible:false}]);assert.equal(h.style.fills.length,2);
 const readonly=nestedFixture({editable:false}),readonlyNodes=readonly.nodes('style');for(const label of ['Delete style','Add fill','Remove']){const button=labels(readonlyNodes,label)[0];assert.equal(button.props.disabled,true);button.props.onClick(event());}assert.equal(readonly.calls.length,0);labels(readonlyNodes,'Close')[0].props.onClick(event());assert.deepEqual(readonly.calls[0][1],{kind:'style-close'});
});

test('creation tabs, collection choices, alias detach and submit have distinct single-shot intents',()=>{
 const h=nestedFixture({variables:[variable('a','Alias')]});h.draft.aliasVariableId='a';h.draft.collectionMenuOpen=true;let nodes=h.nodes();
 nodes.find(n=>n.props.role==='tab'&&n.props['aria-selected']===false).props.onClick(event());labels(nodes,'Collection').find(n=>n.type==='button').props.onClick(event());nodes.find(n=>n.props.role==='option'&&!n.props['aria-selected']).props.onClick(event());labels(nodes,'Alias')[0].props.onClick(event());labels(nodes,'Detach alias')[0].props.onClick(event());nodes.find(n=>n.type==='button'&&n.props.children?.[1]==='Create variable').props.onClick(event());
 assert.deepEqual(h.calls.map(call=>call[1]),[{kind:'definition-tab',tab:'style'},{kind:'definition-collection-toggle'},{kind:'definition-collection',id:'palette'},{kind:'alias-open',tab:'libraries'},{kind:'alias-detach'},{kind:'definition-submit'}]);assert.equal(h.draft.tab,'variable');assert.equal(h.draft.detached,false);
 h.calls.length=0;h.draft.tab='style';nodes=h.nodes();labels(nodes,'Add fill')[0].props.onClick(event());labels(nodes,'Remove')[0].props.onClick(event());nodes.find(n=>n.props.className==='design-style-variable-create-paint-swatch').props.onClick(event());assert.deepEqual(h.calls.map(call=>call[1]),[{kind:'definition-add'},{kind:'definition-remove',sourceIndex:0},{kind:'definition-paint-open',sourceIndex:0}]);
});

test('read-only creation preserves color inspection and close, blocks definition writes',()=>{
 const h=nestedFixture({editable:false}),nodes=h.nodes();for(const n of nodes.filter(n=>n.type==='button'&&n.props.disabled))n.props.onClick(event());assert.equal(h.calls.length,0);nodes.find(n=>n.props['aria-label']?.startsWith('Solid color hex:')).props.onClick(event());labels(nodes,'Close')[0].props.onClick(event());assert.deepEqual(h.calls.map(call=>call[1]),[{kind:'alias-open',tab:'custom'},{kind:'definition-close'}]);
});

test('alias navigation, source dismiss-only actions and search retain separate owners',()=>{
 const h=nestedFixture({variables:[variable('a','Brand/A')]});h.draft.aliasPickerOpen=true;h.draft.aliasLibraryMenuOpen=true;const nodes=h.nodes('alias');
 nodes.find(n=>n.props.role==='tab'&&!n.props['aria-selected']).props.onClick(event());labels(nodes,'Close')[0].props.onClick(event());labels(nodes,'Variable set').find(n=>n.type==='button').props.onClick(event());nodes.filter(n=>n.props.role==='option').at(-1).props.onClick(event());labels(nodes,'Show as grid')[0].props.onClick(event());nodes.find(n=>n.props.className?.includes('design-color-picker-library-variable-row')).props.onClick(event());
 const input=field(nodes,'alias-search');input.props.onChange(event({currentTarget:{value:'Brand/A'}}));
 assert.deepEqual(h.calls.map(call=>call[1]),[{kind:'alias-tab',tab:'custom'},{kind:'alias-close'},{kind:'alias-source-toggle'},{kind:'alias-source-dismiss',sourceId:'simple'},{kind:'alias-grid-toggle'},{kind:'alias-select',id:'a'},{kind:'alias-search'}]);assert.equal(h.draft.aliasSearch,'');assert.equal(h.draft.aliasVariableId,'');
});

test('menu and surface keyboard boundaries preserve composition and owner acceptance',()=>{
 const h=nestedFixture({accept:true});h.draft.collectionMenuOpen=true;const nodes=h.nodes(),trigger=labels(nodes,'Collection').find(n=>n.type==='button'),root=nodes.find(n=>n.props['data-paint-nested-definition']);
 const down=event({key:'ArrowDown'});trigger.props.onKeyDown(down);assert.equal(down.prevented,1);assert.equal(down.stopped,1);assert.deepEqual(h.calls[0].slice(0,2),['menuKey','definition-collection']);
 const escape=event({key:'Escape'});root.props.onKeyDown(escape);assert.equal(escape.prevented,1);assert.deepEqual(h.calls[1].slice(0,2),['key','definition']);
 const composing=event({key:'Enter',nativeEvent:{isComposing:true}});trigger.props.onKeyDown(composing);assert.equal(composing.prevented,0);assert.equal(h.calls.length,2);
 const close=labels(nodes,'Close')[0],space=event({key:' '});close.props.onKeyDown(space);assert.equal(space.stopped,1);assert.equal(space.prevented,0,'native button activation owns one click');
});

test('controlled nested markup escapes metadata and never emits legacy delegated action attributes',()=>{
 const h=nestedFixture({style:{id:'style',styleType:'FILL',name:'<script>bad</script>',fills:[solid()]}});h.draft.name='<img src=x onerror=bad>';h.draft.aliasPickerOpen=true;for(const kind of ['style',undefined,'alias']){const html=h.html(kind);assert.doesNotMatch(html,/data-(?:color-style-editor|style-variable-create|color-picker-)[\w-]*=/);assert.doesNotMatch(html,/<script>|<img src=x/);}
 assert.ok(h.html('style').includes('&lt;script&gt;'));assert.ok(h.html().includes('&lt;img src=x onerror=bad&gt;'));
});

test('native creation paint boundary commits Add/Remove consumers but ordinary paint fields stay private drafts',()=>{
 const h=nestedFixture(),entry={owner:'document',sourceId:h.node.id,key:'document:shape',paintUsages:[{collection:'fills',paintIndex:0}]};h.draft.tab='style';h.draft.scope.selection={entries:[entry]};h.env.nodeById.set(h.node.id,h.node);
 const effects=[];Object.assign(h.env,{colorStylePaintsAfterAction,documentRecordsEquivalent:(a,b)=>JSON.stringify(a)===JSON.stringify(b),
 nodeWithDetachedPaintStyle:(node,collection,paints)=>({...node,[collection]:paints,fillStyleId:undefined}),patchPaintAuxiliaryRecord:(draft,patch)=>{Object.assign(draft,patch);effects.push(['draft',patch]);},renderDesignFlyouts:()=>effects.push(['render']),
 commitStyleVariableCreateTargets:(draft,prepared,options)=>{effects.push(['commit',options.historyLabel,structuredClone(prepared.get(entry.key))]);options.afterRecordCommit();return true;}});
 const update=native('updateStyleVariableCreatePaint',h.env);assert.equal(update('opacity',0,'12.34',{render:false}),true);assert.equal(h.draft.stylePaints[0].opacity,.1234);assert.deepEqual(effects.map(e=>e[0]),['draft']);assert.equal(h.node.fills[0].opacity,.4567);
 effects.length=0;assert.equal(update('add'),true);assert.deepEqual(effects.map(e=>e[0]),['commit','draft','render']);assert.equal(effects[0][1],'add color style paint');assert.equal(effects[0][2].fills.length,2);assert.equal(effects[0][2].fills[1].opacity,.2);
 effects.length=0;h.input.current=false;h.env.selectionColorScopeIsCurrent=()=>false;assert.equal(update('remove',0),false);assert.equal(effects.length,0,'retired creation must not commit or rewrite draft');
});

test('raw nested values preserve existing native validation distinctions for their future command adapter',()=>{
 const h=nestedFixture(),validate=native('styleVariableCreateFieldIsValid',h.env),input={value:'#abc',setAttribute(name,value){this[name]=value;}};assert.equal(validate(input,'color'),true);assert.equal(input['aria-invalid'],'false');
 assert.deepEqual(colorStylePaintsAfterAction([solid()],'color',0,'#abc'),[solid()],'native style-paint helper requires six hex digits despite its creation validator accepting three');
 assert.equal(colorStylePaintsAfterAction([solid()],'opacity',0,'12.345%')[0].opacity,.12345);assert.equal(colorStyleNodeWithEditorField(h.style,'name','   ').name,h.style.name);assert.equal(colorStyleNodeWithEditorField(h.style,'description','  Desc  ').description,'Desc');
 input.value='garbage';assert.equal(validate(input,'opacity'),false);assert.equal(input['aria-invalid'],'true');
});
