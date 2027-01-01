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
import { COLOR_MODELS, colorModelLabelForValue, pickerHsv } from './viewer-app/color-model-data.js';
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
  const env = { pickerHsv, legacyPickerPosition: null, nativeColorStyleEditor: null, ...library, ...styleCatalog, ...contrast, utils, state, COLOR_MODELS, colorModelLabelForValue, imageEditorScaleMode, APPEARANCE_BLEND_MODE_GROUPS,
    DESIGN_FILL_SWATCHES, ASSET_LIBRARY_SWATCHES, DRAW_COLOR_SWATCHES, DESIGN_SHADER_FILL_PRESETS: shaderPresets, shaderPresets,
    variableManagerValueForMode, variableManagerValueRecord, fontWeightForStyle, paintColorVariableId, providerFillStylesForFilter, documentStyleDescription,
    window: { innerWidth: 1440, innerHeight: 1000 }, figmaIconMarkup: () => '',
    escapeHtml: value => String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'),
    variableById: createVariableIdentityMap(variables), variableResolver: createVariableResolver({ variables, variableCollections }), variableCollections, variables,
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
  for (const name of ['currentPickerHsv', 'colorPickerCollectionIsSupported', 'rgbaParts', 'figmaColorChannelByte', 'rgbaToHex', 'colorHexToken', 'rgbaFromParts', 'rgbaFromPreciseParts', 'rgbToHsv', 'hsvToRgb', 'paintDisplayColor', 'paintPreviewBackground', 'assetPreviewUrlForPaint', 'videoPreviewUrlForPaint', 'designColorPickerVariantForEditor', 'gradientStopsForPaint', 'defaultGradientCompanionColor', 'defaultPaintForType', 'roundMetric', 'imageAdjustmentValues', 'imageAdjustmentFilter', 'imageAdjustmentFilterStyle', 'imageTransformRotationDegrees', 'normalizeLayoutGuide', 'selectedLayoutGuides', 'variableResolvedType', 'variableValueForMode', 'variableValueColor', 'colorContrastRatio', 'paintCssColorWithOpacity']) env[name] = native(name, env);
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


import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { figmaIconMarkup } from './viewer-app/figma-icon-markup.js';
const {outputFiles}=await build({stdin:{contents:`
export * from './src/features/paint-editor/components/organisms/PaintEditor';
export * from './src/features/paint-editor/components/atoms/PaintEditorControls';
export * from './src/features/paint-editor/components/atoms/PaintEditorIcon';
export * from './src/features/paint-editor/components/molecules/PaintEditorSolidGradient';
export * from './src/features/paint-editor/components/molecules/PaintEditorMediaPattern';
export * from './src/features/paint-editor/components/organisms/PaintEditorLibraries';
export * from './src/features/paint-editor/components/organisms/PaintEditorAuxiliary';
export {createElement} from 'react';export {renderToStaticMarkup} from 'react-dom/server';`,resolveDir:fileURLToPath(new URL('.',import.meta.url))},bundle:true,write:false,platform:'node',format:'esm',jsx:'automatic',banner:{js:`import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});`}});
const api=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const render=(component,props)=>api.renderToStaticMarkup(api.createElement(component,props));
function leaves(element){if(element==null||typeof element!=='object')return[];if(Array.isArray(element))return element.flatMap(leaves);if(typeof element.type==='function')return leaves(element.type(element.props));return[element,...leaves(element.props?.children)];}
function event(extra={}){return{key:'',button:0,ctrlKey:false,metaKey:false,nativeEvent:{isComposing:false},currentTarget:{value:''},target:{},prevented:0,stopped:0,preventDefault(){this.prevented++;},stopPropagation(){this.stopped++;},...extra};}
function harness(options={}){
  const native=fixture(options);native.env.figmaIconMarkup=figmaIconMarkup;
  const calls=[];const callbacks=Object.fromEntries(['command','request','updateUi','selectTab','close','key','gradientStrip','field','pointer','sliderKey','menuKey','drag','description','surface'].map(key=>[key,(...args)=>{calls.push([key,...args]);return options.accept===true;}]));
  const props={snapshot:native.result(),callbacks,position:{left:500,top:80,availableHeight:904},idPrefix:'test-paint'};
  return{...native,props,calls,callbacks,html:()=>render(api.PaintEditor,props),old:native.html,nodes:component=>leaves(api.createElement(component||api.PaintEditor,props))};
}
const byLabel=(nodes,label)=>nodes.find(node=>node.props?.['aria-label']===label);
const byControl=(nodes,key)=>nodes.find(node=>node.props?.['data-paint-editor-control']===key);
const attrs=(html,key)=>[...html.matchAll(new RegExp(`\\b${key}="([^"]*)"`,'g'))].map(m=>m[1]);
const classTags=(html,className)=>[...html.matchAll(/<[^>]+>/g)].map(m=>m[0]).filter(tag=>attr(tag,'class')?.split(' ').includes(className));

test('all ten native target variants render projected controls without native event delegation attributes',()=>{
  for(const collection of ['fills','strokes','selectionColors','pageBackground','drawColor','designPencilStrokes','effects','layoutGrids','styleVariableDraft','gradientStopColor']){
    const h=harness({node:shape(solid(),collection),editor:{collection,index:0},input:{variantOverride:collection==='drawColor'?drawVariant:collection==='gradientStopColor'?stopVariant:undefined}});
    const old=h.old(),html=h.html();
    if(collection==='selectionColors'){
      assert.equal(h.env.colorPickerCollectionIsSupported(collection),false);assert.equal(old,'','Retired palette HTML never renders');
      const expectedCounts={'design-fill-picker-tab':2,'design-fill-type-button':2,'design-color-spectrum':1,'design-color-picker-swatches':1,'design-color-picker-format-row':1};
      for(const [cls,count] of Object.entries(expectedCounts))assert.equal(classTags(html,cls).length,count,`${collection}:${cls}`);
      const nodes=h.nodes(),root=nodes.find(node=>node.props?.['data-paint-editor-root']);
      assert.equal(root.props['data-paint-editor-collection'],'selectionColors');assert.ok(root.props.className.includes('design-color-picker-popover--selection-colors'));
      assert.equal(root.props.style.width,240);assert.equal(root.props.style.height,473);
      assert.deepEqual(nodes.filter(node=>node.props?.role==='tab').map(node=>[[].concat(node.props.children).filter(value=>typeof value==='string').join(''),node.props['aria-selected'],node.props.disabled]),[['Custom',true,false],['Libraries',false,false]]);
      assert.deepEqual(nodes.filter(node=>node.props?.role==='radio').map(node=>[node.props['aria-label'],node.props['aria-checked'],node.props.disabled]),[['Solid',true,false],['Gradient',false,false]]);
      for(const label of ['New style or variable','Blend mode','Check color contrast','Sample color','Color format'])assert.equal(byLabel(nodes,label).props.disabled,false,label);
      assert.equal(byControl(nodes,'field:hex').props.value,'336699');assert.equal(byControl(nodes,'field:opacity').props.value,'46');
      assert.equal(byControl(nodes,'alpha').props['aria-valuenow'],46);
      assert.deepEqual(h.props.snapshot.create,{visible:true,enabled:true,collection:'selectionColors'});
    }else{
      for(const cls of ['design-fill-picker-tab','design-fill-type-button','design-color-spectrum','design-color-picker-swatches','design-color-picker-format-row'])assert.equal(classTags(html,cls).length,classTags(old,cls).length,`${collection}:${cls}`);
    }
    assert.ok(!/data-(?:color-picker|design-|provider-fill-style)/.test(html),'no retired native event attributes');
    assert.ok(html.includes('data-paint-editor-root="true"'));assert.ok(!html.includes('[object Object]'));
    assert.equal(attr(classTags(html,'design-color-picker-popover')[0],'style').includes(`height:${h.props.snapshot.metrics.height}px`),true);
  }
});

test('Selection Colors React metrics and controls route current typed callbacks without mutating captured paint',()=>{
  for(const contrastOpen of [false,true]){
    const h=harness({accept:true,node:deepFreeze(shape(solid(),'selectionColors')),editor:{collection:'selectionColors',index:0},ui:{contrastOpen,modelMenuOpen:true,blendMenuOpen:true}});
    const nodes=h.nodes(),root=nodes.find(node=>node.props?.['data-paint-editor-root']);
    assert.equal(h.old(),'');assert.equal(root.props.style.width,240);assert.equal(root.props.style.height,contrastOpen?521:473);
    assert.equal(classTags(h.html(),'design-color-model-menu').length,1);assert.equal(classTags(h.html(),'design-color-picker-mode-popover').length,1);
    byLabel(nodes,'New style or variable').props.onClick(event());assert.deepEqual(h.calls.at(-1),['surface','create-definition']);
    byLabel(nodes,'Solid').props.onClick(event());assert.deepEqual(h.calls.at(-1),['command',{kind:'paint-type',value:'SOLID'}]);
    byLabel(nodes,'Gradient').props.onClick(event());assert.deepEqual(h.calls.at(-1),['command',{kind:'paint-type',value:'GRADIENT_LINEAR'}]);
    byLabel(nodes,'Blend mode').props.onClick(event());assert.deepEqual(h.calls.at(-1),['updateUi',{blendMenuOpen:false}]);
    byLabel(nodes,'Check color contrast').props.onClick(event());assert.deepEqual(h.calls.at(-1),['updateUi',{contrastOpen:!contrastOpen}]);
    byLabel(nodes,'Color format').props.onClick(event());assert.deepEqual(h.calls.at(-1),['updateUi',{modelMenuOpen:false}]);
    const hex=byControl(nodes,'field:hex');hex.props.onChange(event({currentTarget:{value:'ff0099'}}));assert.deepEqual(h.calls.at(-1),['field',{kind:'field',field:'hex'},{kind:'input',value:'ff0099',composing:false}]);
    for(const kind of ['spectrum','hue','alpha']){const e=event();byControl(nodes,kind).props.onPointerDown(e);assert.deepEqual(h.calls.at(-1).slice(0,2),['pointer',{kind}]);assert.equal(e.prevented,1);}
    byLabel(nodes,'Sample color').props.onClick(event());assert.deepEqual(h.calls.at(-1),['request',{kind:'eyedropper'}]);
    nodes.find(node=>node.props?.role==='tab'&&node.props.children?.includes?.('Libraries')).props.onClick(event());assert.deepEqual(h.calls.at(-1),['selectTab','libraries']);
    assert.deepEqual(h.node.selectionColors[0],solid(),'React callbacks never own native record mutation');
  }
  const libraries=harness({node:shape(solid(),'selectionColors'),editor:{collection:'selectionColors',index:0},ui:{tab:'libraries'}});
  const root=libraries.nodes().find(node=>node.props?.['data-paint-editor-root']);
  assert.equal(libraries.old(),'');assert.equal(root.props.style.width,240);assert.equal(root.props.style.height,427);
  assert.equal(classTags(libraries.html(),'design-color-picker-libraries-panel').length,1);assert.equal(classTags(libraries.html(),'design-fill-type-button').length,0);
  assert.deepEqual(libraries.nodes().filter(node=>node.props?.role==='tab').map(node=>[[].concat(node.props.children).filter(value=>typeof value==='string').join(''),node.props['aria-selected']]),[['Custom',false],['Libraries',true]]);
});

test('five color-model carriers, labels and native projected display values are preserved',()=>{
  for(const model of ['hex','rgb','css','hsl','hsb']){
    const h=harness({ui:{model,modelMenuOpen:true},node:shape(solid({color:'rgba(17,34,51,.2)',opacity:.4567}))}),nodes=h.nodes(),old=h.old(),html=h.html();
    for(const field of h.props.snapshot.color.model.fields){const oldTag=tagWith(old,'data-color-picker-field',field.key);const input=nodes.find(n=>n.type==='input'&&n.props['aria-label']===field.label);assert.equal(input.props.value,attr(oldTag,'value'));assert.equal(input.props.className,attr(oldTag,'class'));}
    for(const cls of ['design-color-model-check','design-fill-picker-inputs','design-fill-picker-opacity-wrap'])assert.deepEqual(classTags(html,cls).map(t=>attr(t,'class')),classTags(old,cls).map(t=>attr(t,'class')));
  }
  assert.deepEqual(api.colorFieldControl('b','hsb'),{kind:'field',field:'brightness'});assert.deepEqual(api.colorFieldControl('b','rgb'),{kind:'field',field:'blue'});assert.equal(api.colorFieldControl('record','rgb'),null);
});

test('controlled drafts and IME stay raw and route only the captured semantic field',()=>{
  const h=harness({accept:true});h.props.edit={control:{kind:'field',field:'hex'},draft:'raw#色',composing:true,invalid:true};
  let input=byControl(h.nodes(),'field:hex');assert.equal(input.props.value,'raw#色');assert.equal(input.props['aria-invalid'],true);
  input.props.onFocus(event());input.props.onCompositionStart(event({currentTarget:{value:'色'}}));input.props.onChange(event({currentTarget:{value:'色彩'}}));
  const ime=event({key:'Enter'});input.props.onKeyDown(ime);assert.equal(ime.prevented,0);assert.equal(ime.stopped,1);
  input.props.onCompositionEnd(event({currentTarget:{value:'ff00aa'}}));assert.deepEqual(h.calls.map(c=>c[2].kind),['focus','composition-start','input','composition-end']);assert.equal(h.calls[2][2].composing,true);
  h.props.edit={...h.props.edit,composing:false};input=byControl(h.nodes(),'field:hex');const key=event({key:'Enter'});input.props.onKeyDown(key);assert.equal(key.prevented,1);input.props.onBlur(event());assert.deepEqual(h.calls.at(-1).slice(0,2),['field',{kind:'field',field:'hex'}]);
  assert.equal(h.node.fills[0].color,'#336699');
});

test('button Enter and Space isolate native shortcuts but preserve browser button activation',()=>{
  const h=harness(),button=byLabel(h.nodes(),'Solid');for(const key of ['Enter',' ']){const e=event({key});button.props.onKeyDown(e);assert.equal(e.stopped,1);assert.equal(e.prevented,0);}
  button.props.onClick(event());assert.deepEqual(h.calls,[['command',{kind:'paint-type',value:'SOLID'}]]);
  const e=event({key:'Enter',metaKey:true});button.props.onKeyDown(e);assert.equal(e.stopped,0);
});

test('menu and top-level key handling delegates acceptance without native global fallthrough',()=>{
  const h=harness({accept:true,ui:{blendMenuOpen:true}});const nodes=h.nodes();const trigger=byLabel(nodes,'Blend mode');let e=event({key:'Escape'});trigger.props.onKeyDown(e);assert.equal(e.stopped,1);assert.equal(e.prevented,1);assert.equal(h.calls[0][0],'menuKey');
  const root=nodes.find(node=>node.props?.['data-paint-editor-root']);e=event({key:'Tab'});root.props.onKeyDown(e);assert.equal(h.calls.at(-1)[0],'key');assert.equal(e.prevented,1);
});

test('spectrum/hue/alpha forward actual carrier samples and native scalar fractions remain visible',()=>{
  const h=harness({accept:true}),nodes=h.nodes();for(const key of ['spectrum','hue','alpha']){const node=byControl(nodes,key);const e=event();node.props.onPointerDown(e);assert.equal(h.calls.at(-1)[1].kind,key);assert.equal(e.prevented,1);}
  const alpha=byControl(nodes,'alpha');assert.equal(alpha.props['aria-valuenow'],46);const e=event({key:'ArrowRight'});alpha.props.onKeyDown(e);assert.equal(e.stopped,1);assert.equal(h.calls.at(-1)[0],'sliderKey');
  const thumb=leaves(alpha).find(node=>node.props?.className==='design-color-slider-thumb');assert.equal(thumb.props.style['--slider-value'],.4567);
});

test('all four gradients preserve native stop rows, exact indices, one-stop guard and controlled nested open',()=>{
  for(const type of ['GRADIENT_LINEAR','GRADIENT_RADIAL','GRADIENT_ANGULAR','GRADIENT_DIAMOND']){
    const h=harness({node:shape({type,gradientStops:[{position:.805,color:'rgba(255,0,0,.335)'},{position:.123,color:'#00ff00'}]}),ui:{gradientTypeMenuOpen:true,activeGradientStop:1}}),old=h.old(),html=h.html(),nodes=h.nodes();
    for(const cls of ['design-color-picker-stop-row','design-color-picker-mini-actions','design-fill-picker-input--compact','design-color-picker-gradient-type-field'])assert.deepEqual(classTags(html,cls).map(t=>attr(t,'class')),classTags(old,cls).map(t=>attr(t,'class')),`${type}:${cls}`);
    for(const key of ['gradient-field:0:position','gradient-field:1:opacity'])assert.ok(byControl(nodes,key));
    byLabel(nodes,'Add gradient stop').props.onClick(event());assert.deepEqual(h.calls.at(-1),['command',{kind:'gradient-add'}]);
    byLabel(nodes,'Solid color hex: 00FF00').props.onClick(event());assert.deepEqual(h.calls.at(-1),['updateUi',{gradientStopColorOpen:0}]);
    assert.equal(byControl(nodes,'gradient-field:1:opacity').props.value,'34');
  }
  const h=harness({node:shape({type:'GRADIENT_LINEAR',stops:[{position:.5,color:'#fff'}]})});assert.equal(byLabel(h.nodes(),'Delete gradient stop'),undefined);
});

test('gradient strip owns only background presses; stop and opacity scrubs preserve exact control index',()=>{
  const h=harness({accept:true,node:shape({type:'GRADIENT_LINEAR',stops:[{position:0,color:'#fff'},{position:1,color:'#000'}]})}),nodes=h.nodes();const strip=nodes.find(n=>n.props?.className==='design-color-picker-gradient-preview');const carrier={};let e=event({target:carrier,currentTarget:carrier});strip.props.onPointerDown(e);assert.equal(h.calls.at(-1)[0],'gradientStrip');assert.equal(e.prevented,1);
  const before=h.calls.length;strip.props.onPointerDown(event());assert.equal(h.calls.length,before);
  byControl(nodes,'gradient-stop:1').props.onPointerDown(event());assert.deepEqual(h.calls.at(-1)[1],{kind:'gradient-stop',stopIndex:1});
});

test('Image preserves actual asset/filter/rotation, scale options and all seven adjustments',()=>{
  const h=harness({node:shape({type:'IMAGE',imageUrl:'/private/a.png',imageScaleMode:'TILE',scale:1.23456,rotation:450,imageAdjustments:{exposure:25,tint:-130}}),ui:{mediaScaleMenuOpen:true}}),html=h.html(),old=h.old(),nodes=h.nodes();
  const img=nodes.find(n=>n.type==='img');assert.equal(img.props.src,'/private/a.png');assert.equal(img.props.style.transform,'rotate(90deg)');assert.ok(img.props.style.filter.includes('brightness'));
  assert.equal(byLabel(nodes,'Tile scale').props.value,'123.46%');assert.equal(classTags(html,'design-color-picker-media-adjust-row').length,7);
  for(const cls of ['design-color-picker-media-preview-image','design-color-picker-media-scale-option','design-color-picker-media-adjust-row'])assert.equal(classTags(html,cls).length,classTags(old,cls).length);
  byLabel(nodes,'Rotate 90º').props.onClick(event());assert.deepEqual(h.calls.at(-1),['command',{kind:'media-rotate'}]);const make=nodes.find(n=>n.props?.['data-paint-editor-capability']==='unavailable-hint');make.props.onClick(event());assert.deepEqual(h.calls.at(-1),['command',{kind:'make-image'}]);
});

test('Video controls are resource-aware and file selection stays outside the leaf tree',()=>{
  for(const hasResource of [true,false]){const h=harness({node:shape({type:'VIDEO',imageUrl:hasResource?'/poster.png':'',videoUrl:hasResource?'/clip.mp4':'',mediaName:'Clip'})}),nodes=h.nodes();assert.equal(nodes.some(n=>n.type==='video'),hasResource);assert.equal(nodes.some(n=>n.props?.className==='design-color-picker-media-adjustments'),false);const upload=nodes.find(n=>n.props?.className==='design-color-picker-upload-button');upload.props.onClick(event());assert.deepEqual(h.calls.at(-1),['surface','upload-video']);assert.equal(nodes.some(n=>n.type==='input'&&n.props.type==='file'),false);}
});

test('Pattern preserves actual metadata-only controls without claiming renderer support',()=>{
  const h=harness({node:shape({type:'PATTERN',patternTileType:'HEXAGONAL',patternScale:1.25,patternSpacingX:7,patternSpacingY:9,patternAnchor:'BOTTOM_RIGHT'})}),nodes=h.nodes(),html=h.html(),old=h.old();
  assert.equal(classTags(html,'design-color-picker-pattern-anchor-button').length,9);assert.equal(classTags(html,'design-color-picker-pattern-segment').length,2);assert.ok(html.includes('data-paint-editor-renderer-supported="false"'));
  for(const key of ['scale','spacing-x','spacing-y'])assert.equal(byControl(nodes,`pattern-field:${key}`).props.value,attr(tagWith(old,'data-color-picker-pattern-field',key),'value'));
  byLabel(nodes,'Hexagonal').props.onClick(event());assert.deepEqual(h.calls.at(-1),['command',{kind:'pattern-setting',field:'tile-type',value:'HEXAGONAL'}]);byLabel(nodes,'Align top left').props.onClick(event());assert.deepEqual(h.calls.at(-1),['command',{kind:'pattern-setting',field:'anchor',value:'TOP_LEFT'}]);
});

test('read-only and inert projected capabilities fence manual callback invocation without blocking allowed browsing',()=>{
  for(const inert of [false,true]){const h=harness({input:{editable:false,inert}}),nodes=h.nodes();for(const label of ['Solid','Sample color'])byLabel(nodes,label).props.onClick(event());const input=byControl(nodes,'field:hex');input.props.onFocus(event());input.props.onChange(event({currentTarget:{value:'000000'}}));byControl(nodes,'spectrum').props.onPointerDown(event());assert.equal(h.calls.length,0);assert.equal(input.props.readOnly,true);const blend=byLabel(nodes,'Blend mode');blend.props.onClick(event());assert.equal(h.calls.length,inert?0:1);}
});

test('native scalar options retain disabled contrast levels, colors, ratio and autocorrect command',()=>{
  const h=harness({node:shape(solid({color:'#eeeeee',opacity:1})),ui:{contrastOpen:true,contrastDetailsOpen:true,contrastSettingsOpen:true,contrastCategory:'graphics'}}),html=h.html(),old=h.old(),nodes=h.nodes();
  for(const cls of ['design-color-picker-contrast-details-row','design-color-picker-contrast-settings-option'])assert.equal(classTags(html,cls).length,classTags(old,cls).length);
  assert.ok(html.includes(h.props.snapshot.contrast.ratioLabel));const standard=nodes.find(n=>n.props?.className==='design-color-picker-contrast-standard');standard.props.onClick(event());assert.equal(h.calls.at(-1)[1].kind,'contrast-autocorrect');
  const disabled=nodes.find(n=>n.props?.className?.includes('design-color-picker-contrast-settings-option is-disabled'));assert.ok(disabled);const count=h.calls.length;disabled.props.onClick(event());assert.equal(h.calls.length,count);
});

test('native icon paths are retained as static JSX and unsafe text is escaped',()=>{
  for(const name of ['paintSolid','paintGradient','paintPattern','paintImage','paintVideo','paintShader','appearanceBlendMode','gradientFlip','gradientRotate','paintDropper','rotate90Right','close'])assert.deepEqual(attrs(render(api.PaintEditorIcon,{name}),'d'),attrs(figmaIconMarkup(name),'d'),name);
  const h=harness({node:shape({type:'VIDEO',mediaName:'<script>private</script>'})});assert.ok(h.html().includes('&lt;script&gt;private&lt;/script&gt;'));assert.ok(!h.html().includes('<script>'));
});

const catalog=()=>({variableCollections:[{id:'theme',name:'Theme',modes:[{id:'light',name:'Light'},{id:'dark',name:'Dark'}]}],variables:[
 {id:'white',name:'Base/White',collectionId:'theme',resolvedType:'COLOR',scopes:['ALL_FILLS'],values:[{modeId:'light',value:{color:'#fff'}}]},
 {id:'black',name:'Base/Black',collectionId:'theme',resolvedType:'COLOR',scopes:['ALL_FILLS'],values:[{modeId:'light',value:{color:'#000'}}]},
 {id:'surface',name:'UI/Surface',identityAliases:['published-surface'],collectionId:'theme',resolvedType:'COLOR',scopes:['SHAPE_FILL'],values:[{modeId:'light',value:{type:'ALIAS',aliasId:'white'}},{modeId:'dark',value:{type:'ALIAS',aliasId:'black'}}]}
],modes:new Map([['theme','dark']]),styles:[{id:'style-a',name:'Surface/Card',index:1,fills:[solid({color:'#123456'})],description:'First card'},{id:'style-b',name:'Surface/Card',index:2,fills:[solid({color:'#654321'})]}],providerStyles:[{id:'provider-style',name:'Remote/Matte',sourceLibraryKey:'provider',catalogOnly:true,fills:[solid()],thumbnailUrl:'/private/style.png',outlined:true,description:'Provider description',applicationStatus:'ready'}],libraries:[{key:'provider',name:'iOS and iPadOS 27'}]});

test('variable alias modes, nested folders and duplicate style identities render exact native list/grid carriers',()=>{
 for(const grid of [false,true]){const h=harness({...catalog(),node:shape(solid({colorVariableId:'published-surface'})),ui:{tab:'libraries',librariesGrid:grid,libraryMenuOpen:true}}),html=h.html(),old=h.old(),nodes=h.nodes();
  for(const cls of ['design-color-picker-library-grid-row','design-color-picker-library-group-row','design-color-picker-library-section-heading','design-color-picker-library-style-row','design-color-picker-library-style-edit','design-color-style-description-tooltip'])assert.equal(classTags(html,cls).length,classTags(old,cls).length,`${grid}:${cls}`);
  assert.equal(h.props.snapshot.libraries.variableGroups.flatMap(g=>g.rows).find(r=>r.id==='surface').color,'#000');assert.ok(html.includes('background:#000'));assert.ok(old.includes('background:#000'));assert.ok(html.includes('Base'));assert.ok(html.includes('UI'));assert.ok(html.includes('Surface'));
  const selected=nodes.find(n=>n.type==='button'&&n.props.className?.includes('design-color-picker-library-variable-row is-active'));selected.props.onClick(event());assert.deepEqual(h.calls.at(-1),['command',{kind:'library-selection',entryType:'variable',id:'surface'}]);
  for(const description of ['First card','Provider description']){const tooltip=nodes.find(n=>n.props?.role==='tooltip'&&n.props.children===description);assert.ok(tooltip);assert.ok(nodes.some(n=>n.props?.['aria-describedby']===tooltip.props.id));}
 }
});

test('library source/search/grid transitions preserve controlled state without performing paint commands',()=>{
 const h=harness({...catalog(),ui:{tab:'libraries',libraryMenuOpen:true,librariesGrid:true,librarySearch:'surface'}}),nodes=h.nodes(),html=h.html();
 assert.equal(h.props.snapshot.libraries.grid,false);assert.equal(classTags(html,'design-color-picker-library-grid-toggle').length,0);
 const search=nodes.find(n=>n.type==='input'&&n.props['aria-label']==='Search');search.props.onChange(event({currentTarget:{value:'new query'}}));assert.deepEqual(h.calls.at(-1),['updateUi',{librarySearch:'new query'}]);
 const source=nodes.find(n=>n.props?.role==='option'&&leaves(n).some(c=>c.props?.children==='Created in this file'));source.props.onClick(event());assert.deepEqual(h.calls.at(-1),['updateUi',{libraryFilter:'local',libraryMenuOpen:false}]);assert.equal(h.calls.some(c=>c[0]==='command'),false);
});

test('readonly library navigation remains reachable and provider viewer is inert with native row variants',()=>{
 const provider={id:'provider-placeholder',name:'Image Placeholder',sourceLibraryKey:'provider',catalogOnly:true,description:'No local image bytes',definitionStatus:'missing-image-resource',fills:[{type:'IMAGE',opacity:.2},solid({color:'#e3e3e3',providerVariableBindingUnresolved:true}),solid({color:'#010203',visible:false})]};
 const h=harness({providerStyles:[provider],input:{editable:false},ui:{tab:'libraries',providerStyleViewerId:provider.id}}),nodes=h.nodes();
 const anchor={isConnected:true},click=event({currentTarget:anchor,target:{}});byLabel(nodes,'Edit style').props.onClick(click);assert.deepEqual(h.calls.at(-1),['command',{kind:'open-definition',entryType:'style',id:provider.id},anchor]);
 const html=render(api.PaintEditorProviderViewer,h.props),old=h.old(),viewer=h.nodes(api.PaintEditorProviderViewer);
 for(const cls of ['design-provider-fill-style-viewer-row','design-provider-fill-style-viewer-action','design-provider-fill-style-viewer-variable','design-provider-fill-style-viewer-value--image','design-provider-fill-style-viewer-color'])assert.equal(classTags(html,cls).length,classTags(old,cls).length,cls);
 assert.ok(html.includes('is-missing-resource'));assert.ok(html.includes('height:392px'));const prior=h.calls.length;for(const node of viewer.filter(n=>n.props?.['data-paint-editor-inert']))node.props.onClick?.(event());assert.equal(h.calls.length,prior);assert.ok(viewer.filter(n=>n.type==='input').every(n=>n.props.readOnly));
 const local=harness({styles:[{id:'local-style',name:'Local',fills:[solid()]}],input:{editable:false},ui:{tab:'libraries'}}),edit=byLabel(local.nodes(),'Edit style');
 assert.equal(edit.props.disabled,true);edit.props.onClick(event());assert.equal(local.calls.length,0,'Local editing does not inherit provider inspection permission');
});

test('Shader preset/catalog and upgrade controls retain unsupported native command meanings',()=>{
 const h=harness({node:shape({type:'CUSTOM'}),ui:{shaderOpen:true,shaderUpgradeOpen:true}}),nodes=h.nodes(api.PaintEditorShader),html=render(api.PaintEditorShader,h.props);
 assert.ok(html.includes('data-paint-editor-renderer-supported="false"'));assert.equal(classTags(html,'design-shader-fill-tile').length,h.props.snapshot.shader.presets.length+1);
 const create=nodes.find(n=>n.props?.className==='design-shader-fill-tile is-create');create.props.onClick(event());assert.deepEqual(h.calls.at(-1),['command',{kind:'shader-action',action:'create'}]);byLabel(nodes,'Create with agents').props.onClick(event());assert.deepEqual(h.calls.at(-1),['command',{kind:'shader-action',action:'agents'}]);
 const preset=nodes.find(n=>n.props?.className==='design-shader-fill-tile');preset.props.onClick(event());assert.deepEqual(h.calls.at(-1),['command',{kind:'shader-preset',id:h.props.snapshot.shader.presets[0].id}]);
 const upgrade=h.nodes(api.PaintEditorShaderUpgrade);upgrade.find(n=>n.type==='button'&&n.props.children?.includes?.('How to apply a preset')).props.onClick(event());assert.deepEqual(h.calls.at(-1),['command',{kind:'shader-action',action:'upgrade'}]);assert.equal(upgrade.find(n=>n.type==='a').props.href,'/design/assets/help.html#agents');
});

test('swatch fractional opacity stays separate and tab changes belong to the native-aware owner',()=>{
 const h=harness({ui:{swatchMenuOpen:true}}),nodes=h.nodes();byLabel(nodes,'Solid color hex: FF0000').props.onClick(event());assert.deepEqual(h.calls.at(-1),['command',{kind:'swatch',color:'#FF0000',opacity:.5}]);
 const library=nodes.find(n=>n.props?.role==='tab'&&n.props.children?.includes?.('Libraries'));library.props.onClick(event());assert.deepEqual(h.calls.at(-1),['selectTab','libraries']);assert.equal(h.calls.some(c=>c[0]==='updateUi'),false);
});

test('controlled native commands never append stale UI changes after a reentrant command callback',()=>{
 const h=harness({ui:{blendMenuOpen:true}});h.props.callbacks={...h.callbacks,command(command){h.calls.push(['retired',command]);}};const node=h.nodes().find(n=>n.props?.role==='menuitemcheckbox'&&n.props['aria-checked']);node.props.onClick(event());assert.equal(h.calls.length,1);assert.equal(h.calls[0][0],'retired');
 const blank=harness({node:shape({type:'GRADIENT_LINEAR',stops:[{position:0,color:'#fff'},{position:1,color:'#000'}]})});const row=blank.nodes().find(n=>n.props?.['data-paint-editor-stop']===1);row.props.onClick(event({target:{closest:()=>null}}));assert.deepEqual(blank.calls.at(-1),['command',{kind:'gradient-select',stopIndex:1}]);const count=blank.calls.length;row.props.onClick(event({target:{closest:()=>({})}}));assert.equal(blank.calls.length,count);
});

test('position-field scrub preserves ordinary input focus while media range claims native pointer control',()=>{
 const h=harness({accept:true,node:shape({type:'GRADIENT_LINEAR',stops:[{position:0,color:'#fff'},{position:1,color:'#000'}]})});const e=event();byControl(h.nodes(),'gradient-field:1:position').props.onPointerDown(e);assert.equal(e.prevented,0);assert.deepEqual(h.calls.at(-1)[1],{kind:'gradient-field',stopIndex:1,field:'position'});
 const media=harness({accept:true,node:shape({type:'IMAGE'})});const pointer=event();byControl(media.nodes(),'media-adjustment:exposure').props.onPointerDown(pointer);assert.equal(pointer.prevented,1);assert.deepEqual(media.calls.at(-1)[1],{kind:'media-adjustment',field:'exposure'});
 const readonly=harness({input:{editable:false},node:shape({type:'IMAGE'})});const range=byControl(readonly.nodes(),'media-adjustment:exposure');assert.equal(range.props.disabled,true);range.props.onPointerDown(event());range.props.onChange(event());assert.equal(readonly.calls.length,0);
});

test('drag and nested hosts remain controlled resources and never steal button/input activation',()=>{
 const h=harness({accept:true}),head=h.nodes().find(n=>n.props?.className==='design-color-picker-head');const e=event({target:{closest:()=>null}});head.props.onPointerDown(e);assert.equal(e.prevented,1);assert.equal(h.calls[0][0],'drag');const count=h.calls.length;head.props.onPointerDown(event({target:{closest:()=>({})}}));assert.equal(h.calls.length,count);
 h.props.nested=api.createElement('section',{'data-test-owned-nested':'true'},'Scoped dialog');assert.ok(h.html().includes('data-test-owned-nested="true"'));assert.equal(h.calls.length,count);
});

test('style descriptions expose scoped hover/focus events and controlled fixed geometry only',()=>{
 for(const grid of [false,true]){const h=harness({...catalog(),ui:{tab:'libraries',librariesGrid:grid}});h.props.descriptionTooltip={styleId:'style-a',left:190,top:85};const nodes=h.nodes(),tooltip=nodes.find(n=>n.props?.['data-paint-editor-description-tooltip']==='style-a');assert.equal(tooltip.props.className,'design-color-style-description-tooltip is-visible');assert.deepEqual(tooltip.props.style,{left:190,top:85});
 const row=nodes.find(n=>n.props?.['data-paint-editor-description-row']&&leaves(n).includes(tooltip));row.props.onPointerEnter(event({pointerType:'mouse'}));assert.deepEqual(h.calls.at(-1).slice(0,3),['description','style-a','enter']);row.props.onPointerLeave(event());assert.equal(h.calls.at(-1)[2],'leave');const count=h.calls.length;row.props.onPointerEnter(event({pointerType:'touch'}));assert.equal(h.calls.length,count);row.props.onBlur(event({currentTarget:{contains:()=>true}}));assert.equal(h.calls.length,count);row.props.onBlur(event({currentTarget:{contains:()=>false}}));assert.equal(h.calls.at(-1)[2],'leave');
 }
});

test('library and Shader search keep text keys native but delegate Escape/Tab to the scoped owner',()=>{
 for(const shader of [false,true]){const h=harness({accept:true,ui:{tab:'libraries',shaderOpen:true}}),input=h.nodes(shader?api.PaintEditorShader:api.PaintEditorLibraries).find(n=>n.type==='input'&&n.props['aria-label']==='Search');for(const key of ['Escape','Tab']){const e=event({key});input.props.onKeyDown(e);assert.equal(e.prevented,1);assert.equal(e.stopped,1);assert.equal(h.calls.at(-1)[0],'key');}const count=h.calls.length;for(const key of ['a','ArrowLeft'])input.props.onKeyDown(event({key}));input.props.onKeyDown(event({key:'Escape',nativeEvent:{isComposing:true}}));assert.equal(h.calls.length,count);}
});

test('local style navigation forwards the actual button currentTarget instead of nested icon or a recreated anchor',()=>{
 const h=harness({...catalog(),ui:{tab:'libraries'}}),button=h.nodes().find(node=>node.props?.className==='design-color-picker-library-style-edit');
 assert.ok(button);const anchor={isConnected:true},icon={parentElement:anchor};
 button.props.onClick(event({currentTarget:anchor,target:icon}));
 const call=h.calls.at(-1);assert.equal(call[0],'command');assert.equal(call[1].kind,'edit-definition');
 assert.equal(call[2],anchor);assert.notEqual(call[2],icon);assert.equal(Object.hasOwn(call[1],'anchor'),false);
});
