import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { projectPrototypeFixture, projectPrototypeInteractionFixture, prototypeInteractionActionFixture, prototypeTestUi, prototypeInteractionContext, renderPrototypeInteraction, renderPrototypeSnapshot } from './prototype-react-render-test-support.mjs';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const evidence = JSON.parse(readFileSync(
  new URL(
    '../../../trash/figma-live-inspection/prototype-authoring-2026-07-23/states.json',
    import.meta.url,
  ),
  'utf8',
));

function functionSource(name) {
  return viewerFunctionSource(viewerSource, name.replace(/\($/, ''));
}

test('positive Figma fixture establishes Add as an immediate Click / None interaction', () => {
  assert.deepEqual(evidence.reference, {
    pageId: '705:8715',
    nodeId: '5024:19646',
    nodeName: 'Primary Button',
  });
  assert.equal(evidence.live.initialInteractionCount, 0);
  assert.equal(evidence.live.addActionCount, 1);
  assert.deepEqual(
    [evidence.live.editor.trigger, evidence.live.editor.action],
    ['On click', 'None'],
  );
  assert.equal(evidence.live.editor.width, 242);
  assert.equal(evidence.live.removeControl, 'Remove click interaction');
  assert.equal(evidence.live.restoredInteractionCount, 0);
});

test('local Add creates one provisional empty action row and opens its editor', () => {
  const source = functionSource('addPrototypeInteraction(', 'removePrototypeInteraction(');
  assert.match(source, /prototypeOwnedInteractionsForAuthoring\(node\)/);
  assert.match(source, /prototypeDefaultNewInteractionTrigger\(/);
  assert.match(source, /stateManagementVersion: 1/);
  assert.match(source, /event: \{ interactionType \}/);
  assert.match(source, /actions: \[\]/);
  assert.match(source, /'add prototype interaction'/);
  assert.match(source, /const provisionalHistoryCursor = captureLocalHistoryCursor\(\)/);
  assert.match(source, /state\.prototypeInteractionEditor = \{[\s\S]*?nodeId: node\.id,[\s\S]*?interactionId,[\s\S]*?actionIndex: 0,[\s\S]*?provisional: true,[\s\S]*?provisionalHistoryCursor/);
  assert.doesNotMatch(source, /state\.prototypeInteractionMenu/);
  assert.match(source, /deferPrototypeInteractionUi\(mutationMetadata,[\s\S]*?provisional: true/);
});

test('Add eligibility rejects the page and effectively locked nodes', () => {
  const source = functionSource('addPrototypeInteraction(', 'removePrototypeInteraction(');
  assert.match(
    source,
    /if \(!node\?\.id \|\| node\.id === currentPage\(\)\?\.id \|\| nodeEffectivelyLocked\(node\)\) return false;/,
  );
  assert.match(viewerSource, /if \(!viewerSessionAllowsMutation\(\)\) \{\s*return null;/);
});

test('close rolls back an unconfigured provisional row while explicit Remove owns configured rows', () => {
  const add = functionSource('addPrototypeInteraction(', 'removePrototypeInteraction(');
  const remove = functionSource('removePrototypeInteraction(', 'closePrototypeInteractionEditorFromControl(');
  const close = functionSource(
    'closePrototypeInteractionEditorFromControl(',
    'resetPrototypeInteractions(',
  );
  assert.match(add, /mutatePrototypeInteractions/);
  assert.match(remove, /items\.filter/);
  assert.match(remove, /state\.prototypeInteractionEditor = null/);
  assert.match(close, /provisionalPrototypeInteractionShouldRollback\(editor, interaction\)/);
  assert.match(close, /'cancel prototype interaction'/);
  assert.match(close, /items\.filter/);
  assert.match(close, /restoreLocalHistoryCursor\(editor\.provisionalHistoryCursor\)/);
  assert.match(close, /closePrototypeInteractionEditorStateFromControl\(state\)/);
});

test('trigger, action, and destination choices each use the retained mutation owner', () => {
  const trigger = functionSource('setPrototypeInteractionTrigger(', 'setPrototypeInteractionAfterDelay(');
  const action = functionSource('setPrototypeInteractionAction(', 'setPrototypeInteractionLink(');
  const destination = functionSource('setPrototypeInteractionDestination(', 'setPrototypeInteractionTransition(');
  assert.match(trigger, /'change prototype trigger'/);
  assert.match(trigger, /prototypeTriggerCanAssign/);
  assert.match(action, /'change prototype action'/);
  assert.match(action, /mutatePrototypeInteractionAction/);
  assert.match(destination, /'change prototype destination'/);
  assert.match(destination, /prototypeDestinationOptions/);
  assert.match(destination, /connectionType: 'INTERNAL_NODE'/);
});

test('mutation publication covers history, persistence, Inspector, and Canvas in one owner', () => {
  const mutate = functionSource('mutatePrototypeInteractions(', 'mutatePrototypeInteractionAction(');
  const update = functionSource('updateNodeById(', 'updateSelectedNode(');
  const refresh = functionSource('refreshAfterNodeMutation(', 'updateNodeById(');
  assert.match(mutate, /updateNodeById/);
  assert.match(mutate, /historyLabel,/);
  assert.match(mutate, /persistLocalScene\(\)/);
  assert.match(mutate, /renderInspector\(\)/);
  assert.match(update, /pushLocalHistorySnapshot/);
  assert.match(update, /refreshAfterNodeMutation/);
  assert.match(refresh, /renderCanvas\(false,/);
});

test('history/realtime reconciliation clears stale transient editors after removal', () => {
  assert.match(
    viewerSource,
    /function reconcilePrototypeInteractionStateAfterHistoryRestore\(\)/,
  );
  assert.match(
    viewerSource,
    /reconcilePrototypeInteractionStateAfterHistoryRestore\(\);[\s\S]*?renderCanvas\(false, \{ preserveCurrentCanvasOnPendingRaster: true \}\)/,
  );
});

test('Add and editor controls expose explicit accessible names and roles', () => {
  const page={id:'page'},node={id:'source',type:'FRAME',parentId:page.id,pageId:page.id};
  const main=renderPrototypeSnapshot(projectPrototypeFixture({page,node,nodes:[node]}));
  const snapshot=projectPrototypeInteractionFixture({actions:[prototypeInteractionActionFixture('NAVIGATE')]}),markup=renderPrototypeInteraction(snapshot);
  assert.match(
    main,
    /aria-label="Add action"[^>]*data-prototype-interaction-add/,
  );
  assert.match(
    markup,
    /role="dialog" aria-label="Interaction" tabindex="-1" data-prototype-interaction-editor/,
  );
  assert.match(
    markup,
    /<label>Trigger<\/label>[\s\S]*?role="combobox" aria-label="Trigger" aria-expanded=/,
  );
  assert.match(
    markup,
    /<label>Action<\/label>[\s\S]*?role="combobox" aria-label="Action" aria-expanded=/,
  );
  assert.match(
    markup,
    /role="combobox" aria-label="Destination"/,
  );
  assert.match(
    markup,
    /aria-label="Close"[^>]*data-prototype-interaction-editor-close/,
  );
  assert.match(
    markup,
    /data-prototype-interaction-editor-close=""><svg/,
  );
  const calls=[],tree=prototypeTestUi.PrototypeInteractionEditor({snapshot,...prototypeInteractionContext(snapshot,{}, {onCommand:command=>calls.push(command)})});
  const pending=[tree];let close;
  while(pending.length){const element=pending.pop();if(Array.isArray(element)){pending.push(...element);continue;}if(!element?.props)continue;if(element.props['aria-label']==='Close')close=element;pending.push(element.props.children);}
  assert.ok(close);close.props.onClick();assert.deepEqual(calls,[{kind:'interaction-close',authorityKey:snapshot.authorityKey,reason:'close-button'}]);
});
