import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { projectPrototypeFixture, prototypeTestUi, renderPrototypeSnapshot } from './prototype-react-render-test-support.mjs';

import {
  prototypeFirstFlowStartingPointOwner,
  prototypeNodeWithFlowStartingPoint,
} from './prototype-flow-starting-point.js';
import {
  choosePrototypeStartingFrame,
} from './prototype-playback-utils.js';

const fixture = JSON.parse(fs.readFileSync(
  new URL(
    '../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json',
    import.meta.url,
  ),
  'utf8',
));
const fixtureNodeById = new Map(
  fixture.nodes.map((node) => [String(node.id), node]),
);
const viewerSource = fs.readFileSync(
  new URL('../viewer-app.js', import.meta.url),
  'utf8',
);

test('Videos Frame Interaction locks the decoded flow and every coexisting action', () => {
  const page = fixtureNodeById.get('32:1261');
  const startFrame = fixtureNodeById.get('1045:2265');
  const playButton = fixtureNodeById.get('1045:2274');
  const pausedVideo = fixtureNodeById.get('1045:2266');
  const destinationFrame = fixtureNodeById.get('1045:2261');
  const destinationVideo = fixtureNodeById.get('1045:2262');
  const outbound = playButton.prototypeInteractions[0].actions[0];
  const inbound = destinationVideo.prototypeInteractions[0].actions[0];

  assert.equal(page.name, '🖼 Frame interactions');
  assert.deepEqual(startFrame.prototypeStartingPoint, {
    name: 'Frame Interaction',
    position: '!',
  });
  assert.equal(playButton.parentId, startFrame.id);
  assert.deepEqual({
    trigger: playButton.prototypeInteractions[0].event.interactionType,
    destinationId: outbound.destinationId,
    navigationType: outbound.navigationType,
    transitionType: outbound.transitionType,
    duration: outbound.transitionDuration,
    easingType: outbound.easingType,
    easingFunction: outbound.easingFunction,
    preserveScroll: outbound.preserveScroll,
    resetVideoPosition: outbound.resetVideoPosition,
  }, {
    trigger: 'ON_CLICK',
    destinationId: destinationFrame.id,
    navigationType: 'NAVIGATE',
    transitionType: 'SMART_ANIMATE',
    duration: 0.5,
    easingType: 'CUSTOM_CUBIC',
    easingFunction: [0.8, 0, 0.2, 1],
    preserveScroll: false,
    resetVideoPosition: false,
  });
  assert.deepEqual(pausedVideo.prototypeInteractions, [{
    id: '628:1578',
    event: { interactionType: 'ON_CLICK' },
  }]);
  assert.deepEqual({
    destinationId: inbound.destinationId,
    transitionType: inbound.transitionType,
    duration: inbound.transitionDuration,
    easingFunction: inbound.easingFunction,
  }, {
    destinationId: startFrame.id,
    transitionType: 'SMART_ANIMATE',
    duration: 0.3,
    easingFunction: [0.8, 0, 0.2, 1],
  });
});

test('a first child-authored connection creates Flow 1 on its top-level source frame', () => {
  const page = fixtureNodeById.get('32:1261');
  const sourceFrame = fixtureNodeById.get('1045:2265');
  const sourceChild = fixtureNodeById.get('1045:2274');

  const owner = prototypeFirstFlowStartingPointOwner({
    sourceNode: sourceChild,
    page,
    startingPoints: [],
    getNodeById: (nodeId) => fixtureNodeById.get(nodeId) || null,
  });
  assert.equal(owner?.id, sourceFrame.id);

  const before = structuredClone({
    ...sourceFrame,
    prototypeStartingPoint: undefined,
  });
  const after = prototypeNodeWithFlowStartingPoint(before);
  assert.deepEqual(after.prototypeStartingPoint, { name: 'Flow 1' });
  assert.equal(before.prototypeStartingPoint, undefined);
  assert.deepEqual(JSON.parse(JSON.stringify(after)), after);

  assert.equal(prototypeFirstFlowStartingPointOwner({
    sourceNode: sourceChild,
    page,
    startingPoints: [sourceFrame],
    getNodeById: (nodeId) => fixtureNodeById.get(nodeId) || null,
  }), null, 'later connections preserve the existing flow owner');
});

test('Videos Social drag page supplies a valid manual Flow 3 target and excludes nested records', () => {
  const page = fixtureNodeById.get('32:1262');
  const candidate = fixtureNodeById.get('62:3070');
  const startingPoints = fixture.nodes.filter((node) => (
    node.pageId === page.id
    && node.parentId === page.id
    && node.type === 'FRAME'
    && node.prototypeStartingPoint
    && typeof node.prototypeStartingPoint === 'object'
  ));

  assert.deepEqual(
    startingPoints.map((node) => [node.id, node.prototypeStartingPoint.name]),
    [
      ['237:2042', 'Approach 1'],
      ['557:1829', 'Approach 2'],
    ],
  );
  assert.deepEqual({
    id: candidate.id,
    name: candidate.name,
    type: candidate.type,
    pageId: candidate.pageId,
    parentId: candidate.parentId,
    locked: candidate.locked,
    startingPoint: candidate.prototypeStartingPoint,
  }, {
    id: '62:3070',
    name: 'Social/1',
    type: 'FRAME',
    pageId: page.id,
    parentId: page.id,
    locked: false,
    startingPoint: undefined,
  });

  const added = prototypeNodeWithFlowStartingPoint(
    candidate,
    `Flow ${startingPoints.length + 1}`,
  );
  assert.deepEqual(added.prototypeStartingPoint, { name: 'Flow 3' });

  const nestedImportedStart = fixtureNodeById.get('446:2035');
  assert.equal(nestedImportedStart.type, 'SYMBOL');
  assert.notEqual(nestedImportedStart.parentId, nestedImportedStart.pageId);
  assert.equal(
    startingPoints.some((node) => node.id === nestedImportedStart.id),
    false,
  );
});

test('the actual Atomic Add flow button reaches the retained top-level native mutation, history, persistence and publication', () => {
  const page = fixtureNodeById.get('32:1262'), baseline = structuredClone(fixtureNodeById.get('62:3070'));
  const existing = fixture.nodes.filter(node => node.pageId === page.id && node.parentId === page.id && node.type === 'FRAME' && node.prototypeStartingPoint);
  const records = new Map([...existing, baseline].map(node => [node.id, node]));
  const observations = { writes: [], persisted: [], publications: 0 }, commands = [];
  const eligible = Function('currentPage', `${viewerFunctionSource(viewerSource, 'prototypeNodeCanOwnFlowStartingPoint')}; return prototypeNodeCanOwnFlowStartingPoint;`)(() => page);
  assert.equal(eligible(baseline), true);
  assert.equal(eligible(fixtureNodeById.get('446:2035')), false);
  const ports = {
    nodeById: records, prototypeNodeCanOwnFlowStartingPoint: eligible, nodeEffectivelyLocked: node => node.locked === true,
    currentPage: () => page, prototypeStartingPointsForPage: () => [...records.values()].filter(node => eligible(node) && node.prototypeStartingPoint),
    prototypeInspectorMutationOptions: () => ({}), documentRecordsEquivalent: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    updateNodeById(id, mutator, options) { const before = records.get(id), after = mutator(before);records.set(id, after);
      observations.writes.push({ id, before: structuredClone(before), after: structuredClone(after), options });return after; },
    persistLocalScene() { observations.persisted.push(structuredClone([...records.values()])); },
    renderInspector() { observations.publications++; },
  };
  const add = Function(...Object.keys(ports), `${viewerFunctionSource(viewerSource, 'setPrototypeFlowStartingPoint')}; return setPrototypeFlowStartingPoint;`)(...Object.values(ports));
  const snapshot = projectPrototypeFixture({ page, node: baseline, nodes: [...records.values()] });
  assert.equal(snapshot.startingPoint.name, '');
  const markup = renderPrototypeSnapshot(snapshot);
  assert.match(markup, /aria-label="Add flow starting point"[^>]*data-prototype-flow-starting-point-add/);
  const command = value => { commands.push(value);assert.deepEqual(value, { kind: 'flow-add' });return add(baseline.id); };
  const tree = prototypeTestUi.InspectorPrototypeStartingPoint({ start: snapshot.startingPoint, editable: true, titleEditing: false, titleDraft: '', descriptionEditing: false,
    menu: null, menuRef: null, open() {}, choose() {}, keydown() {}, command, beginTitle() {}, updateTitle() {}, finishTitle() {}, beginDescription() {} });
  const pending = [tree];let button;
  while (pending.length) { const element = pending.pop();if (Array.isArray(element)) { pending.push(...element);continue; }if (!element?.props) continue;
    if (element.props['data-prototype-flow-starting-point-add'] === '') { button = element;break; }pending.push(element.props.children); }
  assert.ok(button);assert.equal(button.props.disabled, false);button.props.onClick();
  assert.deepEqual(commands, [{ kind: 'flow-add' }]);
  assert.equal(observations.writes.length, 1);assert.equal(observations.writes[0].options.historyLabel, 'add prototype flow starting point');
  assert.deepEqual(observations.writes[0].before, baseline);
  assert.deepEqual(records.get(baseline.id), { ...baseline, prototypeStartingPoint: { name: 'Flow 3' } });
  assert.equal(observations.persisted.length, 1);assert.deepEqual(observations.persisted[0].find(node => node.id === baseline.id), records.get(baseline.id));
  assert.equal(observations.publications, 1);
  assert.equal(add(baseline.id), false, 'an existing authored flow is never replaced or allocated twice');
  assert.equal(observations.writes.length, 1);assert.equal(observations.persisted.length, 1);assert.equal(observations.publications, 1);
  const locked = { ...baseline, id: 'locked', locked: true };records.set(locked.id, locked);
  assert.equal(add(locked.id), false);assert.deepEqual(records.get(locked.id), locked);
  const readonly = projectPrototypeFixture({ page, node: baseline, nodes: [baseline], editable: false });
  const readonlyButton = renderPrototypeSnapshot(readonly).match(/<button[^>]*data-prototype-flow-starting-point-add[^>]*>/)?.[0];
  assert.ok(readonlyButton);assert.match(readonlyButton, /disabled=""/);
});

test('the new flow becomes the Present and Restart start without changing its actions', () => {
  const page = fixture.pages.find((entry) => entry.id === '32:1261');
  const sourceFrame = prototypeNodeWithFlowStartingPoint({
    ...fixtureNodeById.get('1045:2265'),
    prototypeStartingPoint: undefined,
  });
  const syntheticNodes = fixture.nodes
    .filter((node) => node.pageId === page.id)
    .map((node) => (
      node.id === sourceFrame.id
        ? sourceFrame
        : { ...node, prototypeStartingPoint: undefined }
    ));
  const syntheticById = new Map(
    syntheticNodes.map((node) => [String(node.id), node]),
  );

  assert.equal(choosePrototypeStartingFrame({
    nodes: syntheticNodes,
    pages: [page],
    selectedId: null,
    pageId: page.id,
    getNodeById: (nodeId) => syntheticById.get(String(nodeId)) || null,
  })?.id, sourceFrame.id);

  assert.match(
    viewerSource,
    /function ensureFirstPrototypeFlowStartingPoint\([\s\S]*?history: false,[\s\S]*?persistLocalScene\(\);/,
  );
  assert.match(
    viewerSource,
    /function createPrototypeCanvasConnection\([\s\S]*?'create prototype connection'[\s\S]*?ensureFirstPrototypeFlowStartingPoint\(sourceNode\);/,
  );
  assert.match(
    viewerSource,
    /function setPrototypeInteractionDestination\([\s\S]*?selectedActionType === 'NAVIGATE'[\s\S]*?ensureFirstPrototypeFlowStartingPoint\(sourceNode\)/,
  );
  assert.match(
    viewerSource,
    /function startPrototypePlayback\([\s\S]*?state\.prototypePlaybackStartFrameId = frame\.id/,
  );
  assert.match(
    viewerSource,
    /function restartPrototypePlayback\(\)[\s\S]*?nodeById\.get\(state\.prototypePlaybackStartFrameId\)[\s\S]*?state\.prototypePlaybackHistory = \[frame\.id\][\s\S]*?navigatePrototypePlaybackToFrame\(frame, \{ pushHistory: false \}\)/,
  );
});
