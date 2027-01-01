import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  nodeWithDetachedTextStyle,
  TEXT_STYLE_MATERIALIZED_PROPERTIES,
} from './typography-mutation-utils.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const typographySource = readFileSync(
  new URL('../inspector/typography-section.js', import.meta.url),
  'utf8',
);
const viewerCssSource = readFileSync(new URL('../viewer.css', import.meta.url), 'utf8');

function functionSource(name, nextName) {
  const start = viewerSource.indexOf(`    function ${name}(`);
  const end = viewerSource.indexOf(`    function ${nextName}(`, start + 1);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${nextName} must follow ${name}`);
  return viewerSource.slice(start, end);
}

function clone(value) {
  return structuredClone(value);
}

const digitalHealthTextStyle = {
  id: '1:34',
  name: 'Text sm/Medium',
  type: 'TEXT',
  styleType: 'TEXT',
  key: '9714330675e0f1b00fd149d0f8bc0538fb053c5a',
  version: '7649:605',
  fontFamily: 'Inter',
  fontStyle: 'Medium',
  fontWeight: 500,
  fontSize: 14,
  lineHeight: 20,
  lineHeightUnit: 'PIXELS',
  letterSpacing: 0,
  letterSpacingUnit: 'PERCENT',
  textAlignVertical: 'TOP',
};

const digitalHealthTextConsumer = {
  id: '1:70',
  pageId: '0:2',
  parentId: '1:69',
  name: 'Label',
  type: 'TEXT',
  text: 'Active users',
  x: 16,
  y: 12,
  width: 86,
  height: 20,
  localWidth: 86,
  localHeight: 20,
  fontFamily: 'Inter',
  fontStyle: 'Medium',
  fontWeight: 500,
  fontSize: 14,
  lineHeight: 20,
  lineHeightPx: 20,
  lineHeightUnit: 'PIXELS',
  letterSpacing: 0,
  letterSpacingUnit: 'PERCENT',
  textAlignHorizontal: 'CENTER',
  textAlignVertical: 'CENTER',
  fills: [{ type: 'SOLID', color: 'rgba(83, 88, 98, 1)', opacity: 1 }],
  textLineBaselineX: 0,
  textLineBaselineY: 15.09,
  textStyleRef: {
    assetId: '9714330675e0f1b00fd149d0f8bc0538fb053c5a@7649:605',
    key: '9714330675e0f1b00fd149d0f8bc0538fb053c5a',
    version: '7649:605',
  },
  textStyleName: 'Text sm/Medium',
  styleName: 'Text sm/Medium',
};

function appearanceWithoutTextStyleIdentity(node) {
  const appearance = clone(node);
  delete appearance.textStyleRef;
  delete appearance.textStyleName;
  delete appearance.styleName;
  return appearance;
}

test('Digital Health detach target carries a layer-owned vertical alignment override', () => {
  assert.equal(digitalHealthTextConsumer.textAlignVertical, 'CENTER');
  assert.equal(digitalHealthTextStyle.textAlignVertical, 'TOP');
  assert.equal(
    digitalHealthTextConsumer.textStyleRef.assetId,
    `${digitalHealthTextStyle.key}@${digitalHealthTextStyle.version}`,
  );
  assert.equal(TEXT_STYLE_MATERIALIZED_PROPERTIES.includes('textAlignHorizontal'), false);
  assert.equal(TEXT_STYLE_MATERIALIZED_PROPERTIES.includes('textAlignVertical'), false);
});

test('detach clears only Text style identity and preserves the exact visible layer record', () => {
  const styleBefore = clone(digitalHealthTextStyle);
  const detached = nodeWithDetachedTextStyle(
    digitalHealthTextConsumer,
    digitalHealthTextStyle,
  );

  assert.equal(detached.textStyleRef, undefined);
  assert.equal(detached.textStyleName, undefined);
  assert.equal(detached.styleName, undefined);
  assert.deepEqual(
    appearanceWithoutTextStyleIdentity(detached),
    appearanceWithoutTextStyleIdentity(digitalHealthTextConsumer),
  );
  assert.equal(detached.textAlignHorizontal, 'CENTER');
  assert.equal(detached.textAlignVertical, 'CENTER');
  assert.deepEqual(digitalHealthTextStyle, styleBefore);
});

test('detach lifecycle keeps catalog identity through history, reload, and realtime-style ingress', () => {
  const catalogById = new Map([[digitalHealthTextStyle.id, clone(digitalHealthTextStyle)]]);
  const beforeSnapshot = clone(digitalHealthTextConsumer);
  const detachedSnapshot = nodeWithDetachedTextStyle(
    beforeSnapshot,
    catalogById.get(digitalHealthTextStyle.id),
  );

  const undoSnapshot = clone(beforeSnapshot);
  assert.deepEqual(undoSnapshot.textStyleRef, digitalHealthTextConsumer.textStyleRef);
  assert.equal(undoSnapshot.textStyleName, digitalHealthTextStyle.name);
  assert.deepEqual(
    appearanceWithoutTextStyleIdentity(undoSnapshot),
    appearanceWithoutTextStyleIdentity(digitalHealthTextConsumer),
  );

  const redoSnapshot = clone(detachedSnapshot);
  const reloadSnapshot = clone(redoSnapshot);
  const realtimeIngressSnapshot = clone(reloadSnapshot);
  for (const restored of [redoSnapshot, reloadSnapshot, realtimeIngressSnapshot]) {
    assert.equal(restored.textStyleRef, undefined);
    assert.equal(restored.textStyleName, undefined);
    assert.equal(restored.styleName, undefined);
    assert.deepEqual(
      appearanceWithoutTextStyleIdentity(restored),
      appearanceWithoutTextStyleIdentity(digitalHealthTextConsumer),
    );
  }

  assert.deepEqual(catalogById.get(digitalHealthTextStyle.id), digitalHealthTextStyle);
  assert.equal(catalogById.get(digitalHealthTextStyle.id).key, digitalHealthTextStyle.key);
  assert.equal(catalogById.get(digitalHealthTextStyle.id).version, digitalHealthTextStyle.version);
});

test('Typography detach action owns history, persistence, realtime mirroring, and restore', () => {
  assert.match(
    typographySource,
    /aria-label="Detach style"[^>]*data-design-action="detach-text-style"/,
  );
  assert.match(
    viewerCssSource,
    /\.design-typography-row--style-ref:hover \.design-typography-detach-style/,
  );

  const setNodeChoiceSource = functionSource('setNodeChoice', 'layoutGuideEntriesForNodeWithWorldRect');
  assert.match(
    setNodeChoiceSource,
    /action === 'detach-text-style'[\s\S]*nodeWithDetachedTextStyle\(node, resolveStyleNode\(node\.textStyleRef\)\)/,
  );
  assert.match(setNodeChoiceSource, /historyLabel: action === 'detach-text-style' \? 'detach text style'/);
  assert.match(setNodeChoiceSource, /preserveTextGeometry: action === 'detach-text-style'/);
  assert.match(setNodeChoiceSource, /metadataOnly: action === 'detach-text-style'/);
  assert.match(setNodeChoiceSource, /persistLocalScene\(\)/);

  const metadataCommitSource = functionSource(
    'commitSelectedNodeMetadataMutation',
    'commitSelectedNodeMutation',
  );
  assert.match(metadataCommitSource, /pushLocalHistorySnapshot\(/);
  assert.match(metadataCommitSource, /applyMixedAutoLayoutEntries\(/);
  assert.match(metadataCommitSource, /persistLocalScene\(\)/);

  const mixedMutationSource = functionSource(
    'applyMixedAutoLayoutEntries',
    'syncSelectedNodeFast',
  );
  assert.match(mixedMutationSource, /mirrorNodeMutationBatchToRealtime\(/);

  const historyRestoreSource = functionSource(
    'restoreLocalHistorySnapshot',
    'undoLocalHistory',
  );
  assert.match(historyRestoreSource, /rebuildNodeCollections\(\)/);
  assert.match(historyRestoreSource, /mirrorNodeMutationBatchToRealtime\(/);
  assert.match(historyRestoreSource, /persistLocalScene\(\)/);
});
