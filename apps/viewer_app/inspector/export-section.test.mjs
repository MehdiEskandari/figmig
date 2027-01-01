import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { createInspectorExportNativeTestHarness as harness, renderInspectorExportHost, renderInspectorExportMenus, renderInspectorExportNode } from '../viewer-app/inspector-export-react-test-support.mjs';
import {
  EXPORT_COLOR_PROFILE_OPTIONS,
  EXPORT_CONSTRAINT_OPTIONS,
  EXPORT_FORMAT_OPTIONS,
  EXPORT_RESAMPLING_OPTIONS,
} from '../viewer-app/inspector-options-data.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.resolve(here, '..', 'viewer-app.js'), 'utf8');

function viewerFunctionSource(name, nextName) {
  const start = viewerSource.indexOf(`    function ${name}(`);
  const nextOffsets = [
    viewerSource.indexOf(`    function ${nextName}(`, start + 1),
    viewerSource.indexOf(`    async function ${nextName}(`, start + 1),
  ].filter((offset) => offset !== -1);
  const end = nextOffsets.length ? Math.min(...nextOffsets) : -1;
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${nextName} must follow ${name}`);
  return viewerSource.slice(start, end);
}

function viewerAsyncFunctionSource(name, nextName) {
  const start = viewerSource.indexOf(`    async function ${name}(`);
  const end = viewerSource.indexOf(`    function ${nextName}(`, start + 1);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${nextName} must follow ${name}`);
  return viewerSource.slice(start, end);
}

function viewerNormalizeExportSetting() {
  const normalizeSource = viewerFunctionSource('normalizeExportSetting', 'createDefaultExportSetting');
  const buildNormalize = new Function(
    'EXPORT_CONSTRAINT_OPTIONS',
    'EXPORT_FORMAT_OPTIONS',
    'EXPORT_COLOR_PROFILE_OPTIONS',
    'EXPORT_RESAMPLING_OPTIONS',
    `${normalizeSource}; return normalizeExportSetting;`,
  );
  return buildNormalize(
    EXPORT_CONSTRAINT_OPTIONS,
    EXPORT_FORMAT_OPTIONS,
    EXPORT_COLOR_PROFILE_OPTIONS,
    EXPORT_RESAMPLING_OPTIONS,
  );
}

function defaultSetting(overrides = {}) {
  return {
    constraintMode: 'scale',
    constraintValue: 1,
    format: 'PNG',
    suffix: '',
    colorProfile: 'sRGB (same as file)',
    imageResampling: 'Detailed',
    ignoreOverlappingLayers: false,
    includeBoundingBox: false,
    ...overrides,
  };
}



test('empty Export keeps the passive baseline while title and plus share the add owner', () => {
  const node={id:'empty',name:'Messages',pageId:'page',type:'RECTANGLE',width:100,height:60};
  const h=harness({documents:[node],locals:[]}),markup=renderInspectorExportHost(h.store);
  assert.match(markup,/data-inspector-export="react"/);assert.match(markup,/design-export-section--empty/);
  assert.match(markup,/aria-expanded="false"/);assert.match(markup,/aria-label="Add export settings"/);assert.doesNotMatch(markup,/design-export-row/);
  assert.equal(h.store.getState().command(h.token,{kind:'add'}),true);assert.equal(h.env.nodeById.get(node.id).exportSettings.length,1);
  assert.equal(h.env.localHistory.undo.length,1);assert.deepEqual(h.errors,[]);
});

test('the first local Export preset renders the same 1x PNG interaction surface', () => {
  const markup=renderInspectorExportNode({id:'messages',name:'Messages',exportSettings:[defaultSetting()]});
  assert.match(markup,/<strong>1x<\/strong>/);assert.doesNotMatch(markup,/design-input is-scrubbable/);
  assert.match(markup,/Export file type/);assert.match(markup,/>PNG<\/span>/);assert.match(markup,/aria-label="Advanced export settings"/);
  assert.match(markup,/aria-label="Remove"/);assert.match(markup,/>Export Messages<\/button>/);assert.match(markup,/>Preview<\/span>/);
});

test('multiple Export presets retain independent row indices and advanced suffix state', () => {
  const settings=[defaultSetting({constraintValue:3,format:'PNG',imageResampling:'Basic',ignoreOverlappingLayers:true}),defaultSetting({constraintMode:'width',constraintValue:512,format:'JPG',suffix:'@large'})];
  const h=harness({documents:[{id:'lockscreen',name:'Lockscreen',type:'FRAME',pageId:'page',width:100,height:60,exportSettings:settings}],locals:[]});
  const content=renderInspectorExportHost(h.store),advanced=renderInspectorExportMenus(h.store,{kind:'advanced',index:1});
  for(const index of [0,1]){assert.ok(content.includes('data-design-menu-trigger="export-constraint-'+index+'"'));assert.ok(content.includes('data-design-menu-trigger="export-format-'+index+'"'));assert.ok(content.includes('data-design-export-remove="'+index+'"'));}
  assert.match(content,/<strong>3x<\/strong>/);assert.match(content,/<strong>512w<\/strong>/);assert.match(advanced,/data-design-index="1"/);assert.match(advanced,/value="@large"/);
});

test('nested advanced Export menus return to the dialog on Escape', () => {
  const h=harness(),s=h.store.getState();
  for(const kind of ['color-profile','resampling']){
    assert.equal(s.openMenu(h.token,{kind:'advanced',index:0}),true);assert.equal(s.openMenu(h.token,{kind,index:0}),true);
    assert.equal(s.closeMenu(h.token,true),true);assert.deepEqual(h.store.getState().menu,{kind:'advanced',index:0});
    assert.equal(s.closeMenu(h.token),true);assert.equal(h.store.getState().menu,null);
  }
  assert.equal(h.env.localHistory.undo.length,0);assert.deepEqual(h.errors,[]);
});

test('Include bounding box is offered only for text export owners', () => {
  for(const type of ['FRAME','TEXT']){const h=harness({documents:[{id:'export-owner',name:'Label',type,pageId:'page',width:100,height:60,exportSettings:[defaultSetting()]}],locals:[]});
    const markup=renderInspectorExportMenus(h.store,{kind:'advanced',index:0});assert.equal(markup.includes('Include bounding box'),type==='TEXT');
    assert.equal(h.store.getState().command(h.token,{kind:'checkbox',index:0,field:'includeBoundingBox',value:true}),type==='TEXT');
  }
});

test('Export preview uses the same overlap and bounding-box setting state as output', () => {
  const calls=[],h=harness({documents:[{id:'label',name:'Label',type:'TEXT',pageId:'page',width:100,height:60,exportSettings:[defaultSetting({ignoreOverlappingLayers:false,includeBoundingBox:true})]}],locals:[],
    ports:{buildCurrentFrameExportPayload:(node,options)=>{calls.push({node,options});return null;}}});
  assert.equal(h.store.getState().togglePreview(h.token),true);assert.equal(calls.length,1);assert.equal(calls[0].options.ignoreOverlappingLayers,false);assert.equal(calls[0].options.includeBoundingBox,true);
});

test('Export choices and add/remove/suffix edits retain the shared persistence owner', () => {
  assert.deepEqual(EXPORT_CONSTRAINT_OPTIONS.map(option=>option.label),['0.5x','0.75x','1x','1.5x','2x','3x','4x','512w','512h']);
  assert.deepEqual(EXPORT_FORMAT_OPTIONS.map(option=>option.label),['PNG','JPEG','SVG','PDF']);
  assert.deepEqual(EXPORT_COLOR_PROFILE_OPTIONS.map(option=>option.label),['sRGB (same as file)','sRGB','Display P3']);assert.deepEqual(EXPORT_RESAMPLING_OPTIONS.map(option=>option.label),['Detailed','Basic']);
  const h=harness();for(const command of [{kind:'add'},{kind:'remove',index:0},{kind:'field',field:'suffix',index:0,value:'-persisted'}])assert.equal(h.store.getState().command(h.token,command),true);
  assert.equal(h.env.nodeById.get('rect').exportSettings[0].suffix,'-persisted');assert.equal(h.env.localHistory.undo.length,3);
  assert.equal(h.events.filter(event=>event[0]==='persist').length,3);assert.ok(h.events.filter(event=>event[0]==='persist').every(event=>event[2]===true));assert.deepEqual(h.errors,[]);
});

test('Export defaults to ignoring overlaps and routes an explicit opt-out through selection-scoped local rendering', () => {
  const defaultSource = viewerFunctionSource('createDefaultExportSetting', 'selectedNodeExportSettings');
  const runSource = viewerAsyncFunctionSource('runSelectedNodeExport', 'designInspectorFirstSectionRoute');
  const payloadSource = viewerFunctionSource('buildCurrentFrameExportPayload', 'copyCurrentExportAsPng');

  assert.match(defaultSource, /ignoreOverlappingLayers:\s*true/);
  assert.match(runSource, /ignoreOverlappingLayers:\s*primarySetting\.ignoreOverlappingLayers !== false/);
  assert.match(runSource, /imageResampling:\s*primarySetting\.imageResampling \|\| 'Detailed'/);
  assert.match(runSource, /colorProfile:\s*primarySetting\.colorProfile \|\| 'sRGB \(same as file\)'/);
  assert.match(
    runSource,
    /canonicalFormat === 'pdf' \|\| !needsLocalPngSettings/,
  );
  assert.match(
    payloadSource,
    /exportSceneNodesForTarget\(sceneNodes, targetNodeIds,[\s\S]*ignoreOverlappingLayers:\s*options\.ignoreOverlappingLayers !== false/,
  );
});

test('Export normalization preserves and synchronizes decoded persistence fields', () => {
  const normalize = viewerNormalizeExportSetting();
  const normalized = normalize({
    format: 'PNG',
    constraintMode: 'width',
    constraintValue: 512,
    imageResampling: 'Detailed',
    ignoreOverlappingLayers: false,
    includeBoundingBox: true,
    contentsOnly: true,
    useAbsoluteBounds: false,
    useBicubicSampler: false,
    rawConstraint: { type: 'CONTENT_SCALE', value: 3 },
    futureExportField: 'preserve-me',
  });

  assert.equal(normalized.futureExportField, 'preserve-me');
  assert.equal(normalized.contentsOnly, false);
  assert.equal(normalized.useAbsoluteBounds, true);
  assert.equal(normalized.useBicubicSampler, true);
  assert.deepEqual(normalized.rawConstraint, { type: 'WIDTH', value: 512 });
});

test('Export preset mutation, reload, and undo retain decoded ownership metadata', () => {
  const normalize = viewerNormalizeExportSetting();
  const originalNode = {
    id: '1136:16418',
    exportSettings: [{
      format: 'PNG',
      constraintMode: 'scale',
      constraintValue: 3,
      imageResampling: 'Basic',
      ignoreOverlappingLayers: true,
      includeBoundingBox: false,
      contentsOnly: true,
      useAbsoluteBounds: false,
      useBicubicSampler: false,
      rawConstraint: { type: 'CONTENT_SCALE', value: 3 },
    }],
  };
  const undoSnapshot = JSON.parse(JSON.stringify(originalNode));
  const mutatedNode = {
    ...originalNode,
    exportSettings: originalNode.exportSettings.map((setting) => normalize({
      ...setting,
      format: 'JPG',
      constraintMode: 'height',
      constraintValue: 1024,
      imageResampling: 'Detailed',
      ignoreOverlappingLayers: false,
      includeBoundingBox: true,
    })),
  };
  const reloadedNode = JSON.parse(JSON.stringify(mutatedNode));

  assert.deepEqual(reloadedNode.exportSettings[0], {
    format: 'JPG',
    constraintMode: 'height',
    constraintValue: 1024,
    imageResampling: 'Detailed',
    ignoreOverlappingLayers: false,
    includeBoundingBox: true,
    contentsOnly: false,
    useAbsoluteBounds: true,
    useBicubicSampler: true,
    rawConstraint: { type: 'HEIGHT', value: 1024 },
    suffix: '',
    colorProfile: 'sRGB (same as file)',
  });
  assert.deepEqual(JSON.parse(JSON.stringify(undoSnapshot)), originalNode);

  const h=harness({documents:[{type:'TEXT',pageId:'page',width:100,height:60,...originalNode}],locals:[]});
  assert.equal(h.store.getState().command(h.token,{kind:'resampling',index:0,value:'Detailed'}),true);
  assert.deepEqual(h.env.localHistory.undo[0].document[0].exportSettings,originalNode.exportSettings);
  assert.equal(h.env.nodeById.get(originalNode.id).exportSettings[0].useBicubicSampler,true);assert.equal(h.events.filter(event=>event[0]==='persist').length,1);
});
