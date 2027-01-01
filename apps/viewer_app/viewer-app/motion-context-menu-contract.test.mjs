import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { renderContextMenuRoot } from './context-menu-test-support.mjs';
import { viewerFunctionSource, viewerFactoryPortSource } from './viewer-function-test-support.mjs';
import { parseAst } from 'rolldown/parseAst';
import { createMotionTimelineController } from './motion-timeline-controller.js';
import { createMotionAuthoringTransaction } from './motion-authoring-transaction.js';
import { MOTION_ANIMATION_STYLES } from './motion-timeline-domain.js';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const htmlSource = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const evaluate = (source, env) => Function('env', `with(env){return (${source});}`)(env);

function installedVariable(name) {
  const matches = [], pending = [parseAst(viewerSource)];
  while (pending.length) {
    const node = pending.pop();
    if (!node || typeof node !== 'object') continue;
    if (node.type === 'VariableDeclarator' && node.id?.name === name) matches.push(node);
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) pending.push(...value);
      else if (value && typeof value === 'object') pending.push(value);
    }
  }
  assert.equal(matches.length, 1, `Expected one installed variable: ${name}`);
  return evaluate(viewerSource.slice(matches[0].init.start, matches[0].init.end), {});
}

const keyframeActions = installedVariable('MOTION_CONTEXT_KEYFRAME_ACTIONS');
const menuReaders = Object.fromEntries(['addMotionContextMenuItems', 'moreMotionContextMenuItems',
  'motionAnimationStyleContextMenuItems'].map(name => [name,
  evaluate(viewerFunctionSource(viewerSource, name), { MOTION_ANIMATION_STYLES })]));

/** One already-selected canonical document target. Canonical record/Page reads,
 * permission inputs, renderer and snapshot/storage payloads are fixture ports.
 * The installed native factory, source comparator, private receipt/ACK/history
 * guards, transaction, controller and planners all run unchanged. This does not
 * claim actual selection ACK, full snapshot serialization or browser acceptance.
 */
function nativeContextHarness() {
  const h = { allowed: true, record: { id: 'node', pageId: 'page', type: 'RECTANGLE',
    x: 17.5, y: 24.25, width: 140, height: 80, opacity: .75, cornerRadius: 4,
    fills: [{ type: 'SOLID', color: '#ABCDEF', unknownPaint: { retain: true } }],
    strokes: [{ type: 'SOLID', color: '#123456' }], strokeWeight: 2,
    unknownNode: { retain: true } }, version: '1',
    page: { id: 'page', type: 'PAGE', unknownPage: { retain: true } }, pageVersion: '1',
    hooks: {}, historyStages: [], persisted: [], installChecks: [] };
  const state = { selectedId: 'node', activeToolbarMode: 'design', motionDurationMs: 2000,
    motionCurrentTimeMs: 375, motionZoomPercent: 100, motionLoop: false, motionAutoKeyframe: true,
    motionKeyframes: { peer: { unknownTrack: [{ time: 7, value: { retain: true }, unknownKeyframe: true }] } },
    motionValuesByNode: { peer: { unknownValue: { retain: true } } } };
  const localHistory = { undo: [{ label: 'foreign history', retain: true }],
    redo: [{ label: 'foreign redo', retain: true }], applying: false, suppressRecordDepth: 0 };
  const env = { state, localHistory, CONST: { LOCAL_HISTORY_LIMIT: 5 },
    motionAuthoringRevision: 0, applyingRealtimeUpdate: false, motionTimelineUiWrite: null,
    createMotionAuthoringTransaction(ports) {
      h.ports = ports;
      return createMotionAuthoringTransaction({ ...ports, install(...args) {
        const receipt = ports.install(...args);
        if (receipt) {
          h.receipt = receipt;
          const [source, plan, history] = args;
          h.installChecks.push({
            exact: ports.acknowledge(source, plan, history, receipt),
            forged: ports.acknowledge(source, plan, history, { ...receipt }),
            foreignSource: ports.acknowledge({ ...source }, plan, history, receipt),
            foreignPlan: ports.acknowledge(source, { ...plan }, history, receipt),
          });
        }
        return receipt;
      } });
    },
    viewerSessionAllowsMutation: () => h.allowed,
    prepareInspectorSessionMutation: metadata => h.allowed && metadata.interactionId
      === env.motionAuthoringTransactions?.interaction()?.id,
    captureMotionAuthoringSource() {
      return { state: { ...state }, node: h.record, nodeId: h.record.id, owner: 'document',
        record: h.record, version: h.version, recordFingerprint: JSON.stringify(h.record),
        nodeFingerprint: JSON.stringify(h.record), page: h.page, pageVersion: h.pageVersion,
        pageFingerprint: JSON.stringify(h.page), membership: '["node"]',
        targets: [], parents: [], styles: [], copiedAnimation: null, copiedAnimationFingerprint: 'null',
        scope: { available: h.allowed, actor: 'fixture-actor', page: h.page.id,
          mode: state.activeToolbarMode, duration: state.motionDurationMs },
        revision: env.motionAuthoringRevision, keyframes: state.motionKeyframes,
        valuesByNode: state.motionValuesByNode, keyframesFingerprint: JSON.stringify(state.motionKeyframes),
        valuesFingerprint: JSON.stringify(state.motionValuesByNode), currentTimeMs: state.motionCurrentTimeMs };
    },
    createLocalHistorySnapshot(label) {
      const snapshot = { label, motionKeyframes: structuredClone(state.motionKeyframes),
        motionValuesByNode: structuredClone(state.motionValuesByNode) };
      h.historyStages.push(snapshot);h.hooks.stage?.();return snapshot;
    },
    persistLocalScene() { h.persisted.push({ keyframes: structuredClone(state.motionKeyframes),
      values: structuredClone(state.motionValuesByNode) }); },
    renderInspector() {},
  };
  for (const name of ['motionAuthoringSourceCurrent', 'motionAuthoringHistoryCursor',
    'motionAuthoringHistoryCursorCurrent', 'commitInspectorCapturedHistory', 'createNativeMotionAuthoring']) {
    env[name] = evaluate(viewerFunctionSource(viewerSource, name), env);
  }
  env.motionAuthoringTransactions = env.createNativeMotionAuthoring();
  env.motionTimelineController = createMotionTimelineController({ state,
    getActiveNodeId: () => h.record.id, getActiveNode: () => h.record,
    commitAuthoring: evaluate(viewerFactoryPortSource(viewerSource, 'createMotionTimelineController', 'commitAuthoring'), env),
    onCommit: evaluate(viewerFactoryPortSource(viewerSource, 'createMotionTimelineController', 'onCommit'), env),
    onPresentation: () => h.hooks.publish?.(),
  });
  Object.assign(env, { MOTION_CONTEXT_KEYFRAME_ACTIONS: keyframeActions,
    focusMotionContextTarget: id => id === h.record.id && h.allowed
      && env.motionAuthoringSourceCurrent(env.captureMotionAuthoringSource()),
    setToolbarMode: mode => {
      h.receiptCurrentAtModeTransition = env.motionAuthoringTransactions.ownsReceipt(h.receipt);
      state.activeToolbarMode = mode;
    } });
  for (const name of ['addMotionContextKeyframes', 'applyMotionContextAnimationStyle']) {
    env[name] = evaluate(viewerFunctionSource(viewerSource, name), env);
  }
  return Object.assign(h, { state, localHistory, env });
}

test('Add motion exposes real primary and nested property commands', () => {
  const primary = menuReaders.addMotionContextMenuItems('node');
  const nested = menuReaders.moreMotionContextMenuItems('node');
  const actions = [...primary, ...nested].filter(item => item.action && item.action.startsWith('add-motion-'));
  assert.deepEqual(actions.map(item => item.action), [
    'add-motion-position',
    'add-motion-scale',
    'add-motion-rotation',
    'add-motion-opacity',
    'add-motion-corner-radius',
    'add-motion-fill',
    'add-motion-stroke-paint',
    'add-motion-stroke-weight',
    'add-motion-drop-shadow',
  ]);
  for (const items of [primary, nested]) {
    const markup = renderContextMenuRoot(items);
    for (const item of items.filter(item => item.action)) {
      assert.ok(markup.includes(`data-context-action="${item.action}"`));
      assert.ok(markup.includes('data-context-id="node"'));
      assert.ok(markup.includes(item.label));
    }
  }
  assert.doesNotMatch(viewerSource, /Motion position keyframes are not available/);
  assert.doesNotMatch(viewerSource, /Animation styles are not available/);
});

test('Motion native catalogs use the actual React owner and its three cascade carriers', () => {
  assert.match(htmlSource, /id="editor-context-menu-root"/);
  assert.doesNotMatch(htmlSource, /id="context-nested-submenu"/);
  const menu = renderContextMenuRoot([{ action: 'add-motion', label: 'Add motion', submenu: true }]);
  assert.match(menu, /id="context-menu"/);
  assert.match(menu, /id="context-submenu"/);
  assert.match(menu, /id="context-nested-submenu"[^>]*hidden=""[^>]*role="menu"/);
  assert.match(viewerSource, /function executeNestedContextMenuCommand/);
  assert.match(viewerSource, /motion-more/);
  assert.match(viewerSource, /motion-animation-styles/);
  const styles = menuReaders.motionAnimationStyleContextMenuItems('node');
  assert.deepEqual(styles.map(item => [item.label, item.hint]), MOTION_ANIMATION_STYLES.map(style => [style.label, style.id]));
  const markup = renderContextMenuRoot(styles);
  for (const style of MOTION_ANIMATION_STYLES) assert.ok(markup.includes(`data-context-hint="${style.id}"`));
});

test('context commands use the shared motion engine and open Motion mode', () => {
  for (const [action, definition] of Object.entries(keyframeActions)) {
    const h = nativeContextHarness();
    const before = structuredClone(h.state);
    assert.equal(h.env.addMotionContextKeyframes(action, 'node'), true, action);
    assert.equal(h.state.activeToolbarMode, 'motion');
    for (const property of definition.properties) assert.ok(h.state.motionKeyframes.node[property].length, property);
    assert.deepEqual(h.state.motionKeyframes.peer, before.motionKeyframes.peer);
    assert.deepEqual(h.state.motionValuesByNode.peer, before.motionValuesByNode.peer);
    assert.equal(h.localHistory.undo.length, 2);
    assert.equal(h.localHistory.undo[1].label, `motion ${definition.label.toLowerCase()}`);
    assert.equal(h.persisted.length, 1);
    assert.deepEqual(h.installChecks, [{ exact: true, forged: false, foreignSource: false, foreignPlan: false }]);
    assert.equal(h.receiptCurrentAtModeTransition, true);
    assert.equal(h.env.motionAuthoringTransactions.ownsReceipt(h.receipt), false,
      'the completed Design-mode receipt cannot authorize a later Motion-mode write');
    assert.equal(h.env.motionAuthoringTransactions.ownsReceipt({ ...h.receipt }), false);
  }
  const h = nativeContextHarness();
  assert.equal(h.env.applyMotionContextAnimationStyle('fade-in', 'node'), true);
  assert.equal(h.state.activeToolbarMode, 'motion');
  assert.equal(h.state.motionKeyframes.node.opacity.length, 2);
  assert.equal(h.persisted.length, 1);
});

test('context commands do not enter Motion or author history for missing, denied or foreign targets', () => {
  for (const denied of ['unknown-action', 'foreign-target', 'readonly', 'unknown-style']) {
    const h = nativeContextHarness(), before = structuredClone(h.state), history = structuredClone(h.localHistory);
    if (denied === 'readonly') h.allowed = false;
    const accepted = denied === 'unknown-style' ? h.env.applyMotionContextAnimationStyle('missing-style', 'node')
      : h.env.addMotionContextKeyframes(denied === 'unknown-action' ? 'missing-action' : 'add-motion-position',
        denied === 'foreign-target' ? 'foreign' : 'node');
    assert.equal(accepted, false, denied);
    assert.deepEqual(h.state, before);
    assert.deepEqual(h.localHistory, history);
    assert.equal(h.persisted.length, 0);
  }
});

test('native context authoring fences canonical replacement and foreign publication history', () => {
  for (const changed of ['record', 'page-version', 'history']) {
    const h = nativeContextHarness(), before = structuredClone(h.state), history = h.localHistory.undo.slice();
    let changedOnce = false;
    h.hooks.publish = () => {
      if (changedOnce) return;
      changedOnce = true;
      if (changed === 'record') h.record = { ...h.record, unknownNode: { foreign: true } };
      if (changed === 'page-version') h.pageVersion = 'foreign-page-version';
      if (changed === 'history') h.localHistory.undo.push({ label: 'foreign publication history' });
    };
    assert.equal(h.env.addMotionContextKeyframes('add-motion-position', 'node'), false, changed);
    assert.equal(h.state.activeToolbarMode, 'design');
    assert.deepEqual(h.state.motionKeyframes, before.motionKeyframes);
    assert.deepEqual(h.state.motionValuesByNode, before.motionValuesByNode);
    assert.equal(h.persisted.length, 0);
    if (changed === 'history') assert.equal(h.localHistory.undo.at(-1).label, 'foreign publication history');
    else assert.deepEqual(h.localHistory.undo, history);
    assert.equal(h.env.motionAuthoringTransactions.ownsReceipt(h.receipt), false);
  }
});

test('motion authorship participates in history and local persistence', () => {
  const commit = viewerFactoryPortSource(viewerSource, 'createMotionTimelineController', 'commitAuthoring');
  const stage = viewerFactoryPortSource(viewerSource, 'createMotionAuthoringTransaction', 'stageHistory');
  const persist = viewerFactoryPortSource(viewerSource, 'createMotionTimelineController', 'onCommit');
  assert.match(commit, /motionAuthoringTransactions\.commit\(command\)/);
  assert.match(stage, /const snapshot = createLocalHistorySnapshot\(/);
  assert.match(stage, /`motion \$\{String\(plan\.metadata\.label \|\| 'keyframe'\)\.toLowerCase\(\)\}`/);
  assert.match(persist, /persistLocalScene\(\)/);
  assert.match(viewerFunctionSource(viewerSource, 'createLocalHistorySnapshot'), /motionKeyframes: cloneHistoryValue\(state\.motionKeyframes/);
  assert.match(viewerSource, /motionValuesByNode: state\.motionValuesByNode/);
  assert.match(viewerSource, /state\.motionKeyframes = parsed\.motionKeyframes/);
});
