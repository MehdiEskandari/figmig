import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { viewerFunctionSource, viewerFactoryPortSource } from './viewer-function-test-support.mjs';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const stateSource = await readFile(new URL('../state/create-state.js', import.meta.url), 'utf8');
const pastePlanSource = await readFile(new URL('./motion-paste-plan.js', import.meta.url), 'utf8');

test('Copy/Paste as matches the live three-level Figma menu', () => {
  for (const label of [
    'Copy as code',
    'Copy as SVG',
    'Copy as PNG',
    'Copy properties',
    'Paste properties',
    'Paste animation',
    'CSS (all layers)',
    'Generate code for Tailwind, React, and more in Dev Mode',
  ]) {
    assert.match(viewerSource, new RegExp(label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
  assert.match(viewerSource, /if \(action === 'copy-as-code'\) return copyAsCodeContextMenuItems/);
});

test('Copy as code, SVG, and Dev Mode route to shared rendering owners', () => {
  assert.match(viewerSource, /devModeCodeText\(node, language, unit\)/);
  assert.match(viewerSource, /buildCurrentFrameExportPayload\(/);
  assert.match(viewerSource, /setToolbarMode\('handoff'\)/);
});

test('property paste and animation paste use real history and persistence paths', () => {
  assert.match(viewerSource, /historyLabel: 'paste properties'/);
  const paste = viewerFunctionSource(viewerSource, 'pasteSelectionAnimationCommand');
  const stage = viewerFactoryPortSource(viewerSource, 'createMotionAuthoringTransaction', 'stageHistory');
  assert.match(paste, /if \(!focusMotionContextTarget\(targetNodeId\)\) return false/);
  assert.match(paste, /motionTimelineController\?\.pasteAnimation\(state\.copiedAnimation\) !== true/);
  assert.match(stage, /createLocalHistorySnapshot\(plan\.metadata\.type === 'paste-animation'\s*\? 'paste animation'/);
  assert.match(viewerFactoryPortSource(viewerSource, 'createMotionTimelineController', 'commitAuthoring'), /motionAuthoringTransactions\.commit\(command\)/);
  assert.match(pastePlanSource, /applyMotionClipboardPayload\(working, nodeId, copied\)/);
  assert.match(pastePlanSource, /motionKeyframes: cloneMotionValue\(state\.motionKeyframes/);
  assert.match(pastePlanSource, /motionValuesByNode: cloneMotionValue\(state\.motionValuesByNode/);
  assert.match(viewerFactoryPortSource(viewerSource, 'createMotionTimelineController', 'onCommit'), /persistLocalScene\(\)/);
  assert.match(stateSource, /copiedProperties: null/);
  assert.match(stateSource, /copiedAnimation: null/);
});

test('property shortcuts execute copy and paste commands', () => {
  assert.match(viewerSource, /key === 'c'\) return 'selection\.copy-properties'/);
  assert.match(viewerSource, /key === 'v'\) return 'selection\.paste-properties'/);
  assert.match(viewerSource, /case 'selection\.paste-properties'/);
});

test('Copy/Paste as no longer exposes placeholder hints', () => {
  assert.doesNotMatch(viewerSource, /Copy as code is not available in this viewer yet/);
  assert.doesNotMatch(viewerSource, /Copy as SVG is not available in this viewer yet/);
  assert.doesNotMatch(viewerSource, /Copy properties is not available in this viewer yet/);
  assert.doesNotMatch(viewerSource, /Paste properties is not available in this viewer yet/);
  assert.doesNotMatch(viewerSource, /Paste animation is not available in this viewer yet/);
  assert.doesNotMatch(viewerSource, /Copy\/Paste as is not available in this viewer yet/);
});

test('Paste to replace reuses the copied selection and structural history owners', () => {
  assert.match(viewerSource, /state\.copiedSelectionPayload = cloneClipboardDataValue\(payload\)/);
  assert.match(viewerSource, /function pasteToReplaceSelectionCommand/);
  assert.match(viewerSource, /pushLocalHistorySnapshot\('paste to replace'/);
  assert.match(viewerSource, /replacementRootWithTargetConstraints/);
  assert.match(viewerSource, /finalizeInsertedDocumentSelection\(nextRootIds/);
  assert.match(viewerSource, /case 'clipboard\.paste-to-replace'/);
  assert.match(viewerSource, /event\.shiftKey && code === 'KeyR'\) return 'clipboard\.paste-to-replace'/);
  assert.doesNotMatch(viewerSource, /Paste to replace is not available in this viewer yet/);
});
