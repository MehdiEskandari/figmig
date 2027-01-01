import assert from 'node:assert/strict';
import test from 'node:test';
import { planMotionPasteAuthoring } from './motion-paste-plan.js';
import { createMotionTimelineController } from './motion-timeline-controller.js';

function fixture(id = 'target') {
  const state = { selectedId: id, motionCurrentTimeMs: 1600, motionDurationMs: 2000,
    motionKeyframes: { other: { custom: [{ time: 20, value: { private: true } }] } },
    motionValuesByNode: { other: { custom: { private: 'retained' } } } };
  const node = { id, opacity: .6 };
  const payload = { type: 'figma-viewer/animation', version: 1, sourceId: 'source', durationMs: 1250,
    tracks: { opacity: [{ time: 0, value: 0, unknown: 'keep' }, { time: 1250, value: 60 }],
      imported: [{ time: 50, value: { source: 'unknown', keep: ['all'] } }] },
    values: { opacity: 60, imported: { private: ['all'] } } };
  return { state, node, payload };
}

test('animation paste plans complete private roots, exact native clipboard tracks and clamped time without mutating input', () => {
  const f = fixture(), before = structuredClone(f), plan = planMotionPasteAuthoring(f.state, f.node, 'target', f.payload);
  assert.deepEqual(f, before);assert.equal(plan.durationMs, 1250);assert.equal(plan.currentTimeMs, 1250);
  assert.deepEqual(plan.keyframes, { ...before.state.motionKeyframes, target: before.payload.tracks });
  assert.deepEqual(plan.valuesByNode, { ...before.state.motionValuesByNode, target: before.payload.values });
  assert.deepEqual(plan.metadata, { type: 'paste-animation', nodeId: 'target', properties: ['opacity', 'imported'], label: 'Animation' });
  f.payload.tracks.imported[0].value.keep[0] = 'changed';f.state.motionValuesByNode.other.custom.private = 'changed';
  assert.equal(plan.keyframes.target.imported[0].value.keep[0], 'all');assert.equal(plan.valuesByNode.other.custom.private, 'retained');
});

test('native duration normalization matches the timeline after clipboard application', () => {
  for (const [input, expected, expectedTime] of [[25,100,100],[80000,60000,1600],[250.7,251,250.7],['invalid',2000,1600]]) {
    const {state,node,payload} = fixture();payload.durationMs = input;
    const plan = planMotionPasteAuthoring(state,node,'target',payload);
    assert.equal(plan.durationMs,expected);assert.equal(plan.currentTimeMs,expectedTime);
  }
});

test('local animation paste uses the persisted raw source ID', () => {
  const {state,node,payload} = fixture('local-1');node.id = 'local-inspector:local-1';node.sourceLocalObjectId = 'local-1';
  const plan = planMotionPasteAuthoring(state,node,'local-1',payload);
  assert.deepEqual(plan.keyframes['local-1'],payload.tracks);assert.equal(Object.hasOwn(plan.keyframes,node.id),false);
  assert.equal(planMotionPasteAuthoring(state,node,node.id,payload),null);
});

test('invalid clipboard or mismatched target cannot create a successor', () => {
  const {state,node,payload} = fixture();
  for (const copied of [null,{}, {...payload,type:'other'}, {...payload,tracks:null}]) {
    assert.equal(planMotionPasteAuthoring(state,node,'target',copied),null);
  }
  assert.equal(planMotionPasteAuthoring(state,node,'other',payload),null);
  for (const roots of [[],31]) assert.equal(planMotionPasteAuthoring({...state,motionKeyframes:roots},node,'target',payload),null);
});

test('an inherited target name installs only into privately owned clone properties', () => {
  const {state,node,payload} = fixture('__proto__'), before = Object.getOwnPropertyNames(Object.prototype);
  const plan = planMotionPasteAuthoring(state,node,'__proto__',payload);
  assert.equal(Object.hasOwn(plan.keyframes,'__proto__'),true);assert.deepEqual(plan.keyframes.__proto__,payload.tracks);
  assert.deepEqual(Object.getOwnPropertyNames(Object.prototype),before);
});

test('native paste refusal never plans, publishes or persists', () => {
  const f = fixture();let planCalls=0,commitCalls=0,previewCalls=0;
  const controller = createMotionTimelineController({state:f.state,getActiveNodeId:()=>f.node.id,getActiveNode:()=>f.node,
    commitAuthoring:()=>false,onCommit:()=>commitCalls++,onPreviewFrame:()=>previewCalls++});
  const before=structuredClone(f.state);
  Object.defineProperty(f.payload,'tracks',{get(){planCalls++;return {}},enumerable:true});
  assert.equal(controller.pasteAnimation(f.payload),false);
  assert.deepEqual(f.state,before);assert.equal(planCalls,0);assert.equal(commitCalls,0);assert.equal(previewCalls,0);
});

test('controller paste persists only after actual complete-root installation/publication is accepted', () => {
  const f = fixture();f.state.activeToolbarMode='motion';let controller,commits=0,publications=0;
  controller=createMotionTimelineController({state:f.state,getActiveNodeId:()=>f.node.id,getActiveNode:()=>f.node,
    commitAuthoring({createPlan,publish}) { const plan=createPlan();assert.equal(commits,0);
      f.state.motionKeyframes=plan.keyframes;f.state.motionValuesByNode=plan.valuesByNode;
      f.state.motionCurrentTimeMs=plan.currentTimeMs;f.state.motionDurationMs=plan.durationMs;
      assert.equal(publish(plan),true);publications++;assert.equal(commits,0);return true; },
    onCommit(metadata){commits++;assert.equal(metadata.type,'paste-animation');assert.equal(controller.snapshot().durationMs,1250);} });
  assert.equal(controller.pasteAnimation(f.payload),true);assert.equal(commits,1);assert.equal(publications,1);
  assert.deepEqual(f.state.motionKeyframes.target,f.payload.tracks);
});
