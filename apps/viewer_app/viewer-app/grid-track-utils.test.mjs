import assert from 'node:assert/strict';
import test from 'node:test';

import {
  addGridTrack,
  createDefaultGridTracks,
  gridTrackLabel,
  gridTrackModeLabel,
  gridTrackNumericValue,
  gridTrackValue,
  moveGridTrack,
  normalizeGridTracksForNode,
  removeGridTrack,
  updateGridTrack,
} from './grid-track-utils.js';

test('normalizes canonical column tracks and preserves stable explicit ids', () => {
  const node = {
    gridColumnTracks: [
      { id: 'lead', mode: 'FIXED', value: '80px', resolvedSize: 80 },
      { id: 'body', mode: 'FILL', value: '2fr', resolvedSize: 220 },
    ],
  };
  const tracks = normalizeGridTracksForNode(node, 'column');
  assert.deepEqual(tracks, [
    { id: 'lead', axis: 'column', mode: 'FIXED', value: 80, resolvedSize: 80 },
    { id: 'body', axis: 'column', mode: 'FILL', value: 2, resolvedSize: 220 },
  ]);
  assert.notEqual(tracks[0], node.gridColumnTracks[0]);
});

test('accepts gridColumns, gridRows, and qualified gridTracks aliases', () => {
  assert.deepEqual(normalizeGridTracksForNode({ gridColumns: ['32px', '1fr'] }, 'columns'), [
    { id: 'grid-column-1', axis: 'column', mode: 'FIXED', value: 32, resolvedSize: 32 },
    { id: 'grid-column-2', axis: 'column', mode: 'FILL', value: 1, resolvedSize: 0 },
  ]);
  assert.deepEqual(normalizeGridTracksForNode({ gridRows: [{ mode: 'HUG', resolvedSize: 44 }] }, 'row'), [
    { id: 'grid-row-1', axis: 'row', mode: 'HUG', value: 44, resolvedSize: 44 },
  ]);
  const mixed = {
    gridTracks: [
      { id: 'c', axis: 'column', value: '3fr', resolvedSize: 300 },
      { id: 'r', axis: 'row', value: '24px' },
    ],
  };
  assert.deepEqual(normalizeGridTracksForNode(mixed, 'row'), [
    { id: 'r', axis: 'row', mode: 'FIXED', value: 24, resolvedSize: 24 },
  ]);
  assert.deepEqual(normalizeGridTracksForNode({ gridTracks: { columns: ['1fr'], rows: ['18px'] } }, 'column')[0].mode, 'FILL');
});

test('legacy scalar sizes stay resolved metrics while default modes remain Fill and Hug', () => {
  assert.deepEqual(normalizeGridTracksForNode({ gridColumnCount: 3, gridColumnTrackSize: 64 }, 'column'), [
    { id: 'grid-column-1', axis: 'column', mode: 'FILL', value: 1, resolvedSize: 64 },
    { id: 'grid-column-2', axis: 'column', mode: 'FILL', value: 1, resolvedSize: 64 },
    { id: 'grid-column-3', axis: 'column', mode: 'FILL', value: 1, resolvedSize: 64 },
  ]);
  const rows = normalizeGridTracksForNode({ gridRows: 2, gridRowTrackSize: 36 }, 'row');
  assert.equal(rows.length, 2);
  assert.ok(rows.every((track) => track.mode === 'HUG' && track.value === 36 && track.resolvedSize === 36));
});

test('default columns fill at 1fr and default rows hug their resolved size', () => {
  assert.deepEqual(normalizeGridTracksForNode({}, 'column', { resolvedColumnSize: 120 }), [
    { id: 'grid-column-1', axis: 'column', mode: 'FILL', value: 1, resolvedSize: 120 },
  ]);
  assert.deepEqual(normalizeGridTracksForNode({}, 'row', { currentResolvedRowSize: 42 }), [
    { id: 'grid-row-1', axis: 'row', mode: 'HUG', value: 42, resolvedSize: 42 },
  ]);
});

test('new local Grid tracks default to Fill 1fr on both axes', () => {
  assert.deepEqual(createDefaultGridTracks('column', 2, { resolvedSize: 120 }), [
    { id: 'grid-column-1', axis: 'column', mode: 'FILL', value: 1, resolvedSize: 120 },
    { id: 'grid-column-2', axis: 'column', mode: 'FILL', value: 1, resolvedSize: 120 },
  ]);
  assert.deepEqual(createDefaultGridTracks('row', 2, { resolvedSize: 42 }), [
    { id: 'grid-row-1', axis: 'row', mode: 'FILL', value: 1, resolvedSize: 42 },
    { id: 'grid-row-2', axis: 'row', mode: 'FILL', value: 1, resolvedSize: 42 },
  ]);
});

test('generated and duplicate ids are deterministic and unique', () => {
  const node = { gridColumnTracks: [{ id: 'same', value: 10 }, { id: 'same', value: 20 }, { value: 30 }] };
  const first = normalizeGridTracksForNode(node, 'column').map((track) => track.id);
  const second = normalizeGridTracksForNode(node, 'column').map((track) => track.id);
  assert.deepEqual(first, ['same', 'same-2', 'grid-column-3']);
  assert.deepEqual(second, first);
});

test('update is immutable, retains identity, and canonicalizes mode-specific values', () => {
  const tracks = normalizeGridTracksForNode({ gridColumnTracks: [{ id: 'a', value: 20 }, { id: 'b', value: 30 }] }, 'column');
  const snapshot = structuredClone(tracks);
  const updated = updateGridTrack(tracks, 'a', { mode: 'FILL', value: '2fr', resolvedSize: 140, id: 'ignored' });
  assert.deepEqual(tracks, snapshot);
  assert.deepEqual(updated[0], { id: 'a', axis: 'column', mode: 'FILL', value: 2, resolvedSize: 140 });
  assert.equal(updated[1], tracks[1]);
  assert.deepEqual(updateGridTrack(tracks, 1, (track) => ({ ...track, value: 45 }))[1].value, 45);
});

test('add uses axis defaults and collision-free stable ids without changing input', () => {
  const columns = normalizeGridTracksForNode({}, 'column');
  const addedColumns = addGridTrack(columns, 'column');
  assert.equal(columns.length, 1);
  assert.deepEqual(addedColumns[1], { id: 'grid-column-2', axis: 'column', mode: 'FILL', value: 1, resolvedSize: 0 });

  const rows = addGridTrack([], 'row', null, { resolvedRowSize: 28 });
  assert.deepEqual(rows[0], { id: 'grid-row-1', axis: 'row', mode: 'FILL', value: 1, resolvedSize: 28 });
  assert.equal(addGridTrack(rows, 'row', { id: 'grid-row-1', value: '16px' })[1].id, 'grid-row-1-2');
});

test('remove accepts an id or index and leaves input unchanged', () => {
  const tracks = normalizeGridTracksForNode({ gridColumnCount: 3 }, 'column');
  const snapshot = structuredClone(tracks);
  assert.deepEqual(removeGridTrack(tracks, 'grid-column-2').map((track) => track.id), ['grid-column-1', 'grid-column-3']);
  assert.deepEqual(removeGridTrack(tracks, 0).map((track) => track.id), ['grid-column-2', 'grid-column-3']);
  assert.deepEqual(tracks, snapshot);
});

test('move reorders by id or index while preserving track identity', () => {
  const tracks = normalizeGridTracksForNode({ gridColumnCount: 3 }, 'column');
  const snapshot = structuredClone(tracks);
  const moved = moveGridTrack(tracks, 'grid-column-1', 2);
  assert.deepEqual(moved.map((track) => track.id), ['grid-column-2', 'grid-column-3', 'grid-column-1']);
  assert.equal(moved[2], tracks[0]);
  assert.deepEqual(moveGridTrack(tracks, 2, 0).map((track) => track.id), ['grid-column-3', 'grid-column-1', 'grid-column-2']);
  assert.deepEqual(tracks, snapshot);
  assert.notEqual(moveGridTrack(tracks, 1, 1), tracks);
  assert.deepEqual(moveGridTrack(tracks, 'missing', 0), tracks);
});

test('track label and value helpers format fixed, hug, and fractional tracks', () => {
  assert.equal(gridTrackModeLabel({ mode: 'FIXED' }), 'Fixed');
  assert.equal(gridTrackModeLabel({ mode: 'HUG' }), 'Hug');
  assert.equal(gridTrackModeLabel({ mode: 'FILL' }), 'Fill');
  assert.equal(gridTrackValue({ mode: 'FIXED', value: 48 }), '48px');
  assert.equal(gridTrackLabel({ mode: 'HUG', value: 37 }), 'Hug');
  assert.equal(gridTrackValue({ mode: 'FILL', value: 1.25 }), '1.25fr');
  assert.equal(gridTrackNumericValue({ value: '12.5' }), 12.5);
});

test('invalid axes fail early and missing mutation targets are safe immutable no-ops', () => {
  assert.throws(() => normalizeGridTracksForNode({}, 'depth'), /column.*row/);
  const tracks = normalizeGridTracksForNode({}, 'column');
  assert.notEqual(updateGridTrack(tracks, 'missing', { value: 2 }), tracks);
  assert.deepEqual(updateGridTrack(tracks, 'missing', { value: 2 }), tracks);
  assert.notEqual(removeGridTrack(tracks, 'missing'), tracks);
  assert.deepEqual(removeGridTrack(tracks, 'missing'), tracks);
});
