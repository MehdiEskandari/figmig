import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createInspectorPrototypePresentation } from './inspector-prototype-presentation.js';
import { prototypeTopVisibleVideoPaint } from './prototype-playback-utils.js';
import { orderedPrototypeFlowStartingPoints } from './prototype-flow-list.js';
import { prototypePageWithDeviceValue, prototypePageWithPresetDeviceSetting } from './prototype-device-settings.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';

const source = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const directionOptions = [['NONE', 'No scrolling'], ['HORIZONTAL', 'Horizontal'], ['VERTICAL', 'Vertical'], ['BOTH', 'Both directions']];
const behaviorOptions = [['SCROLLS', 'Scroll with parent'], ['FIXED_WHEN_CHILD_OF_SCROLLING_FRAME', 'Fixed (stay in place)'], ['STICKY_SCROLLS', 'Sticky (stop at top edge)']];
const freeze = value => {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
};

function fixture({ page = { id: 'page' }, nodes = [], initial = [], sanitize = value => value } = {}) {
  freeze(page); nodes.forEach(freeze); initial.forEach(freeze);
  const nodeById = new Map(nodes.map(node => [node.id, node]));
  const initialNodeById = new Map(initial.map(node => [node.id, node]));
  const childrenById = new Map(nodes.map(node => [node.id, nodes.filter(child => child.parentId === node.id).map(child => child.id)]));
  const ports = {
    currentPage: () => page, nodeById, childrenById,
    pageNodeIds: new Map([[page.id, nodes.filter(node => node.pageId === page.id).map(node => node.id)]]),
    isComponentSetNode: node => node?.type === 'COMPONENT_SET',
    PROTOTYPE_SCROLL_DIRECTION_OPTIONS: directionOptions,
    PROTOTYPE_SCROLL_BEHAVIOR_OPTIONS: behaviorOptions,
    orderedPrototypeFlowStartingPoints,
    prototypeVideoPaint: node => prototypeTopVisibleVideoPaint(node?.fills),
  };
  function native(name) {
    const fn = Function(...Object.keys(ports), `${viewerFunctionSource(source, name)}; return ${name};`)(...Object.values(ports));
    ports[name] = fn;
    return fn;
  }
  // Execute actual retained native capability functions instead of reimplementing
  // their predicates in the presentation test fixture.
  for (const name of ['normalizedPrototypeScrollDirection', 'normalizedPrototypeScrollBehavior',
    'prototypeNodeCanOwnOverflow', 'prototypeNodeShowsOverflowControl',
    'prototypeNodeShowsPositionControl', 'prototypeNodeCanUseFixedPosition',
    'prototypeNodeCanOwnFlowStartingPoint', 'prototypeFlowDestinationOptions',
    'prototypeStartingPointsForPage', 'normalizedPrototypeVideoPlayback']) native(name);
  const project = createInspectorPrototypePresentation({
    ...ports, getNodeById: id => nodeById.get(id) || null,
    getInitialNodeById: id => initialNodeById.get(id) || null,
    nodeEffectivelyLocked: node => node?.locked === true,
    prototypeBackgroundHex: page => String(page.prototypeBackgroundColor || '#000000').slice(1).toUpperCase(),
    sanitizePrototypeFlowDescriptionMarkup: sanitize,
    prototypeInteractionEventLabel: interaction => interaction.event?.type || 'None',
    prototypeInteractionActionType: interaction => interaction.actions?.[0]?.type || '',
    prototypeInteractionActionLabel: interaction => interaction.actions?.[0]?.label || 'None',
    prototypeNodeHasCanvasConnection: node => node?.prototypeInteractions?.some(row => row.actions?.some(action => action.destinationId)) === true,
    scrollBehaviorOptions: behaviorOptions, scrollDirectionOptions: directionOptions,
  });
  return { read: (node = null, extra = {}) => project({ page, node, visible: true, editable: true, ...extra }), page, nodeById };
}
const frame = (id, extra = {}) => ({ id, pageId: 'page', parentId: 'page', type: 'FRAME', name: id, ...extra });

test('Page projection preserves all seven native device groups without sharing mutable catalog records', () => {
  const f = fixture({ page: { id: 'page', prototypeDeviceValue: 'CUSTOM', prototypeDeviceWidth: 834, prototypeDeviceHeight: 1194, prototypeDeviceOrientation: 'PORTRAIT', privatePayload: { secret: 1 } } });
  const result = f.read();
  assert.equal(result.settings.mode, 'CUSTOM');
  assert.deepEqual([result.settings.width, result.settings.height, result.settings.orientation], ['834', '1194', 'PORTRAIT']);
  assert.equal(result.settings.deviceGroups.length, 7);
  assert.equal(result.settings.deviceGroups.flat().length, 57);
  assert.equal(result.node, null);
  assert.equal(result.startingPoint, null);
  assert.equal(JSON.stringify(result).includes('privatePayload'), false);
  assert.throws(() => { result.settings.deviceGroups[0][0].value = 'Foreign'; }, TypeError);
  assert.equal(f.read(null, { visible: false }), null);
});

test('Preset projection consumes retained registry model and orientation rather than guessing from a device label', () => {
  const page = prototypePageWithPresetDeviceSetting(prototypePageWithDeviceValue({ id: 'page' }, 'Android Large'), 'rotation', 'LANDSCAPE');
  const result = fixture({ page }).read();
  assert.equal(result.settings.mode, 'PRESET');
  assert.equal(result.settings.orientation, 'LANDSCAPE');
  assert.equal(result.settings.model, 'Grey');
  assert.deepEqual(result.settings.models.map(option => option.value), ['Silver', 'Grey']);
  assert.match(result.settings.thumbnailUrl, /\S/);
  assert.deepEqual([result.settings.width, result.settings.height], ['', '']);
});

test('readonly, effectively locked and synthetic same-ID selections cannot acquire native record write authority', () => {
  const node = frame('source');
  const locked = frame('locked', { locked: true });
  const f = fixture({ nodes: [node, locked] });
  assert.equal(f.read(node).node.editable, true);
  assert.equal(f.read(node, { editable: false }).node.editable, false);
  assert.equal(f.read(locked).node.editable, false);
  assert.equal(f.read({ ...node }).node.editable, false);
  assert.equal(f.read(frame('unregistered')).node.editable, false);
  assert.equal(f.read({ ...node }).startingPoint.editable, false);
});

test('Flows use actual ordered top-level native owners and preserve blank-name fallback and destination ordering', () => {
  const selected = frame('source', { name: 'Zulu', prototypeStartingPoint: { name: '  Start  ', description: 'Rich content', descriptionHtml: '<b>Rich content</b>', customMetadata: [1, 2] } });
  const named = frame('destination', { name: 'Alpha', prototypeStartingPoint: { name: '' } });
  const nested = frame('nested', { parentId: selected.id, prototypeStartingPoint: { name: 'Not top-level' } });
  const f = fixture({ nodes: [selected, named, nested], sanitize: value => value.replace(/<b>/g, '<strong>').replace(/<\/b>/g, '</strong>') });
  const before = JSON.stringify([...f.nodeById.values()]);
  const result = f.read(selected);
  assert.deepEqual(result.flows.map(flow => flow.nodeId).sort(), ['destination', 'source']);
  assert.match(result.flows.find(flow => flow.nodeId === named.id).name, /^Flow \d+$/);
  assert.deepEqual(result.startingPoint.destinations.map(option => option.value), ['destination', 'source']);
  assert.equal(result.startingPoint.name, 'Start');
  assert.equal(result.startingPoint.descriptionHtml, '<strong>Rich content</strong>');
  assert.equal(JSON.stringify(result).includes('customMetadata'), false);
  assert.equal(JSON.stringify([...f.nodeById.values()]), before);
  assert.equal(f.read(nested).startingPoint, null);
});

test('Instance projection resolves changed inherited actions and reverse presentation order through the native partition owner', () => {
  const old = { id: 'inherited', event: { type: 'ON_CLICK' }, actions: [{ type: 'SWAP_STATE', label: 'Old variant' }] };
  const updated = { ...old, actions: [{ type: 'SWAP_STATE', label: 'New variant', destinationId: 'next' }] };
  const own1 = { id: 'own1', event: { type: 'MOUSE_ENTER' }, actions: [{ type: 'SWAP_STATE', label: 'Own change' }] };
  const own2 = { id: 'own2', event: { type: 'ON_CLICK' }, actions: [] };
  const master = frame('master', { type: 'COMPONENT', prototypeInteractions: [updated] });
  const instance = frame('instance', { type: 'INSTANCE', symbolId: 'master', prototypeInteractions: [old, own1, own2] });
  const f = fixture({ nodes: [master, instance], initial: [{ ...master, prototypeInteractions: [old] }] });
  const result = f.read(instance, { interactionEditor: { nodeId: instance.id, interactionId: 'inherited', privateHistoryCursor: 14 } });
  assert.deepEqual(result.node.interactions.map(row => row.id), ['own2', 'own1', 'inherited']);
  assert.equal(result.node.interactions[1].actionLabel, 'Own change');
  assert.deepEqual(result.node.interactions[2], { id: 'inherited', eventLabel: 'ON_CLICK', actionLabel: 'Change to…', changeTo: true, inherited: true, active: true });
  assert.equal(JSON.stringify(result).includes('privateHistoryCursor'), false);
});

test('Nested empty containers display disabled Overflow without changing native capability or stored direction', () => {
  const parent = frame('parent');
  const child = frame('child', { parentId: parent.id, scrollDirection: 'BOTH', scrollBehavior: 'STICKY' });
  const result = fixture({ nodes: [parent, child] }).read(child).node;
  assert.equal(result.positionVisible, true);
  assert.equal(result.positionValue, 'STICKY_SCROLLS');
  assert.equal(result.overflowVisible, true);
  assert.equal(result.overflowEnabled, false);
  assert.equal(result.overflowValue, 'NONE');
  assert.deepEqual(result.overflowOptions.map(option => option.disabled), [false, true, true, true]);
  assert.equal(result.positionOptions[1].disabled, false);
  assert.equal(child.scrollDirection, 'BOTH');
});

test('Component sets suppress Make and Interactions while retaining native Scroll ownership', () => {
  const set = frame('set', { type: 'COMPONENT_SET', parentId: 'outer' });
  const variant = frame('variant', { parentId: set.id, type: 'COMPONENT' });
  const result = fixture({ nodes: [set, variant] }).read(set).node;
  assert.equal(result.makeVisible, false);
  assert.equal(result.interactionsVisible, false);
  assert.equal(result.positionVisible, false);
  assert.equal(result.overflowEnabled, true);
});

test('Video projection preserves actual playback defaults, explicit flags and inverted Sound without transporting media metadata', () => {
  const defaultVideo = frame('default', { fills: [{ type: 'VIDEO', visible: true }], videoPlayback: { startTimeMs: 250, endTimeMs: 800, playbackRate: 0.5 } });
  const explicitVideo = frame('explicit', { fills: [{ type: 'VIDEO', autoplay: false, loop: true }], videoPlayback: { autoplay: true, mediaLoop: false, muted: true } });
  const hiddenVideo = frame('hidden', { fills: [{ type: 'VIDEO', visible: false }] });
  const f = fixture({ nodes: [defaultVideo, explicitVideo, hiddenVideo] });
  assert.deepEqual(f.read(defaultVideo).node.video, { autoplay: true, loop: true, sound: true });
  assert.deepEqual(f.read(explicitVideo).node.video, { autoplay: true, loop: false, sound: false });
  assert.equal(f.read(hiddenVideo).node.video, null);
  assert.equal(JSON.stringify(f.read(defaultVideo)).includes('startTimeMs'), false);
});
