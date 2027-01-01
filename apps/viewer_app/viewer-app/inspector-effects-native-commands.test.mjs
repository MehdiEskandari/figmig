import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import * as utils from '../core/utils.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { createInspectorEffectsNativeCommands, EFFECT_NUMERIC_FIELDS } from './inspector-effects-native-commands.js';

const source = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const helpers = ['effectTypeValue', 'effectDefaultColorForType', 'effectSupportsColor', 'normalizeEffectRecord', 'rgbaParts', 'rgbaFromParts'];
const factorySource = helpers.map(name => viewerFunctionSource(source, name)).join('\n');
const commands = new Function('utils', 'createInspectorEffectsNativeCommands', `${factorySource}
  return createInspectorEffectsNativeCommands({normalize:normalizeEffectRecord,parseColor:utils.parseColorString,
    rgbaParts,rgbaFromParts,defaultColor:effectDefaultColorForType,typeOf:effectTypeValue,clamp:utils.clamp});
`)(utils, createInspectorEffectsNativeCommands);
const effect = () => ({ type: 'DROP_SHADOW', visible: true, blendMode: 'MULTIPLY', radius: 6.25, spread: -1.5,
  offset: { x: 2.125, y: 7.25 }, color: 'rgba(16, 32, 64, 0.4)', showShadowBehindNode: false,
  privateDecodedMetadata: { id: 'authored-shadow', preserved: true }, variableBindings: { radius: { id: 'decoder-binding' } } });

test('captured effect edits preserve the complete owner, siblings, fractional geometry and private decoded fields', () => {
  const first = effect(), second = { ...effect(), type: 'BACKGROUND_BLUR', radius: 80 };
  const node = { id: 'authored', x: 11.125, y: -24.75, width: 140.375, height: 19.875,
    transform: { m00: .73, m01: .19, m10: -.19, m11: .73 }, effects: [first, second],
    effectStyleRef: null, privateNode: { preserved: true } };
  const original = structuredClone(node);
  const edit = commands.record({ kind: 'field', index: 0, field: 'offset.x', value: -17.5 });
  const next = edit(node);
  assert.deepEqual(next, { ...original, effects: [{ ...original.effects[0], offset: { ...first.offset, x: -17.5 } }, original.effects[1]] });
  assert.deepEqual(node, original);
  assert.equal(next.effects[1], second);
  assert.equal(next.transform, node.transform);
  assert.equal(next.privateNode, node.privateNode);
  assert.equal(commands.record({ kind: 'field', index: 3, field: 'radius', value: 4 })(node), null);
});

test('all currently reachable numeric field policies accept finite values and preserve their native clamp and axis contracts', () => {
  const original = effect();
  for (const field of EFFECT_NUMERIC_FIELDS) {
    const mutate = commands.row({ kind: 'field', field, value: -2.375 });
    assert.equal(typeof mutate, 'function');
    const next = mutate(original), path = field.split('.');
    const value = path.length === 2 ? next[path[0]][path[1]] : next[field];
    assert.equal(value, field === 'radius' ? 0 : -2.375);
    assert.deepEqual(next.privateDecodedMetadata, original.privateDecodedMetadata);
    assert.equal(commands.row({ kind: 'field', field, value: NaN }), null);
  }
  for (const command of [
    { kind: 'field', field: 'width', value: 999 },
    { kind: 'type', value: 'SHADER' }, { kind: 'type', value: 'unknown' },
    { kind: 'choice', field: 'noiseType', value: 'UNKNOWN' },
    { kind: 'checkbox', field: 'locked', value: true },
    { kind: 'blend', value: 'unknown' }, { kind: 'hex', value: 'ff' },
  ]) assert.equal(commands.row(command), null);
});

test('native color alpha, shadow defaults, foreground alias and complete style detach/removal keep separate ownership', () => {
  assert.deepEqual(commands.row({ kind: 'opacity', value: 25 })(effect()), { ...effect(), color: 'rgba(16, 32, 64, 0.25)' });
  assert.deepEqual(commands.defaultEffect(), { type: 'DROP_SHADOW', radius: 4, spread: 0, offset: { x: 0, y: 4 },
    color: 'rgba(0,0,0,0.25)', blendMode: 'NORMAL', visible: true, showShadowBehindNode: false });
  const node = { id: 'layer', width: 21.95, effects: [effect()], effectStyleRef: { nodeId: 'shared-style' },
    effectStyleName: 'Folder/Shadow', privateStyleBindings: { preserved: true } };
  assert.deepEqual(commands.record({ kind: 'detach-style' })(node), { ...node, effectStyleRef: null, effectStyleName: '' });
  assert.deepEqual(commands.record({ kind: 'remove-style' })(node), { ...node, effects: [], effectStyleRef: null, effectStyleName: '' });
  const aliased = commands.record({ kind: 'field', index: 0, field: 'radius', value: 32 })({ ...node, effects: [{ ...effect(), type: 'FOREGROUND_BLUR' }] });
  assert.equal(aliased.effects[0].type, 'LAYER_BLUR');
  assert.equal(aliased.effects[0].radius, 32);
  assert.deepEqual(aliased.privateStyleBindings, node.privateStyleBindings);
});

test('installed native Type/Blend delegates use the same policy before the existing mutation and history owner', () => {
  const calls = [];
  const owner = new Function('inspectorEffectsCommands', 'updateEffectLayer',
    [viewerFunctionSource(source, 'setEffectType'), viewerFunctionSource(source, 'setEffectBlendMode')].join('\n')
      + '\nreturn {setEffectType,setEffectBlendMode};')(commands, (index, mutate) => calls.push({ index, next: mutate(effect()) }));
  owner.setEffectType(2, 'INNER_SHADOW');owner.setEffectBlendMode(1, 'SCREEN');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].index, 2);assert.equal(calls[0].next.type, 'INNER_SHADOW');
  assert.equal(calls[0].next.showShadowBehindNode, false);
  assert.equal(calls[1].index, 1);assert.equal(calls[1].next.blendMode, 'SCREEN');
  assert.deepEqual(calls[0].next.privateDecodedMetadata, effect().privateDecodedMetadata);
  owner.setEffectType(2, 'unknown');owner.setEffectBlendMode(1, 'unknown');assert.equal(calls.length, 2);
});
