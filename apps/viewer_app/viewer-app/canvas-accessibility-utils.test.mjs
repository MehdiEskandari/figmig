import assert from 'node:assert/strict';
import test from 'node:test';

import { canvasSelectionAccessibilitySemantics } from './canvas-accessibility-utils.js';

test('single document and local selections retain singular grammar', () => {
  for (const targetKind of ['doc', 'local']) {
    assert.deepEqual(
      canvasSelectionAccessibilitySemantics({
        targetKind,
        selectionEntries: [{ kind: targetKind }],
        zoomPercent: 125,
      }),
      {
        selectionCount: 1,
        selectionSummary: '1 item selected',
        applicationLabel: 'Figmig Design, 1 item selected',
        statusMessage: '1 item selected. Zoom 125%.',
      },
    );
  }
});

test('mixed document and local selections announce the total with plural grammar', () => {
  assert.deepEqual(
    canvasSelectionAccessibilitySemantics({
      targetKind: 'doc',
      selectionEntries: [
        { kind: 'document', targetId: 'document-1' },
        { kind: 'local', targetId: 'local-1' },
      ],
      zoomPercent: 100,
    }),
    {
      selectionCount: 2,
      selectionSummary: '2 items selected',
      applicationLabel: 'Figmig Design, 2 items selected',
      statusMessage: '2 items selected. Zoom 100%.',
    },
  );
});

test('locked local selections remain represented by the resolved selection entries', () => {
  assert.deepEqual(
    canvasSelectionAccessibilitySemantics({
      targetKind: 'local',
      selectionEntries: [{ kind: 'local', targetId: 'locked-local', locked: true }],
      zoomPercent: 80,
    }),
    {
      selectionCount: 1,
      selectionSummary: '1 item selected',
      applicationLabel: 'Figmig Design, 1 item selected',
      statusMessage: '1 item selected. Zoom 80%.',
    },
  );
});

test('page selection is distinct from an empty canvas selection', () => {
  assert.deepEqual(
    canvasSelectionAccessibilitySemantics({
      targetKind: 'page',
      zoomPercent: 90,
    }),
    {
      selectionCount: 0,
      selectionSummary: '',
      applicationLabel: 'Figmig Design, Page selected',
      statusMessage: 'Page selected. Zoom 90%.',
    },
  );
  assert.deepEqual(
    canvasSelectionAccessibilitySemantics({
      targetKind: null,
      zoomPercent: 90,
    }),
    {
      selectionCount: 0,
      selectionSummary: '',
      applicationLabel: 'Figmig Design',
      statusMessage: 'Canvas selected. Zoom 90%.',
    },
  );
});
