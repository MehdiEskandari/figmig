import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  exportSceneNodesForTarget,
  exportSettingWithFormat,
  exportSceneNodesWithFrameBackgroundVisibility,
  localExportPixelSize,
  localExportScaleValue,
  resolveExportSettingsOwner,
  sanitizeDownloadFilename,
} from './export-utils.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const iosManifest = JSON.parse(fs.readFileSync(path.resolve(
  here,
  '..',
  '..',
  'converter_app',
  'jobs',
  'c31caf952c934ce0b30ef79a06014da0',
  'manifest.json',
), 'utf8'));

test('sanitizeDownloadFilename normalizes invalid characters', () => {
  assert.equal(sanitizeDownloadFilename(' My*File@Name!.png ', 'frame'), 'My_File_Name_.png');
  assert.equal(sanitizeDownloadFilename('', 'frame'), 'frame');
  assert.equal(sanitizeDownloadFilename(null, 'fallback'), 'fallback');
});

test('localExportScaleValue clamps and defaults', () => {
  assert.equal(localExportScaleValue(2), 2);
  assert.equal(localExportScaleValue('1.5'), 1.5);
  assert.equal(localExportScaleValue(0), 1);
  assert.equal(localExportScaleValue(-1), 1);
  assert.equal(localExportScaleValue('bad'), 1);
});

test('localExportPixelSize computes raw size and clamps when needed', () => {
  assert.deepEqual(localExportPixelSize(100, 80, 2), {
    width: 200,
    height: 160,
    clamped: false,
  });
  assert.equal(localExportPixelSize(0, 100, 1), null);

  const clamped = localExportPixelSize(20000, 10, 1);
  assert.equal(clamped.width <= 8192, true);
  assert.equal(clamped.height <= 8192, true);
  assert.equal(clamped.clamped, true);
  assert.equal(clamped.width > 0, true);
  assert.equal(clamped.height > 0, true);
});

test('native tool-created nodes own their explicit empty export settings', () => {
  const cover = {
    id: 'cover',
    exportSettings: [{ format: 'PNG' }],
  };
  const rectangle = {
    id: 'rectangle-1',
    parentId: cover.id,
    nativeToolKind: 'rectangle',
    exportSettings: [],
  };
  const nodes = new Map([[cover.id, cover], [rectangle.id, rectangle]]);

  assert.equal(resolveExportSettingsOwner(rectangle, {
    getNodeById: (id) => nodes.get(id) || null,
    supportsExportSettings: (node) => Array.isArray(node?.exportSettings),
  }), rectangle);
});

test('persisted native nodes retain empty ownership when normalization omits the empty array', () => {
  const cover = {
    id: 'cover',
    exportSettings: [{ format: 'PNG' }],
  };
  const persistedRectangle = {
    id: 'rectangle-1',
    parentId: cover.id,
    nativeToolKind: 'rectangle',
  };
  const nodes = new Map([[cover.id, cover], [persistedRectangle.id, persistedRectangle]]);

  assert.equal(resolveExportSettingsOwner(persistedRectangle, {
    getNodeById: (id) => nodes.get(id) || null,
    supportsExportSettings: (node) => Array.isArray(node?.exportSettings),
  }), persistedRectangle);
});

test('the exact iOS child selection does not inherit its parent export preset', () => {
  const nodes = new Map(iosManifest.nodes.map((node) => [node.id, node]));
  const lockscreen = nodes.get('36:6685');
  const selectedChild = nodes.get('36:6687');

  assert.equal(lockscreen?.name, 'Lockscreen');
  assert.equal(lockscreen?.exportSettings?.[0]?.constraintValue, 3);
  assert.equal(lockscreen?.exportSettings?.[0]?.format, 'PNG');
  assert.equal(selectedChild?.parentId, lockscreen?.id);
  assert.equal(selectedChild?.exportSettings, undefined);
  assert.equal(resolveExportSettingsOwner(selectedChild, {
    getNodeById: (id) => nodes.get(id) || null,
    supportsExportSettings: (node) => (
      Array.isArray(node?.exportSettings)
      || (Number(node?.width) > 0 && Number(node?.height) > 0)
      || node?.type === 'INSTANCE'
    ),
  }), selectedChild);
});

test('an imported child with an empty export list owns its selection', () => {
  const cover = {
    id: 'cover',
    exportSettings: [{ format: 'PNG' }],
  };
  const importedChild = {
    id: 'imported-child',
    parentId: cover.id,
    exportSettings: [],
  };
  const nodes = new Map([[cover.id, cover], [importedChild.id, importedChild]]);

  assert.equal(resolveExportSettingsOwner(importedChild, {
    getNodeById: (id) => nodes.get(id) || null,
    supportsExportSettings: (node) => Array.isArray(node?.exportSettings),
  }), importedChild);
});

test('vector and PDF format changes normalize the selected preset to 1x', () => {
  const authored = {
    format: 'PNG',
    constraintMode: 'scale',
    constraintValue: 3,
    suffix: '@3x',
    colorProfile: 'Display P3',
    imageResampling: 'Basic',
    rawConstraint: { type: 'CONTENT_SCALE', value: 3 },
  };

  assert.deepEqual(exportSettingWithFormat(authored, 'SVG'), {
    ...authored,
    format: 'SVG',
    constraintMode: 'scale',
    constraintValue: 1,
    rawConstraint: { type: 'CONTENT_SCALE', value: 1 },
  });
  assert.deepEqual(exportSettingWithFormat(authored, 'PDF'), {
    ...authored,
    format: 'PDF',
    constraintMode: 'scale',
    constraintValue: 1,
    rawConstraint: { type: 'CONTENT_SCALE', value: 1 },
  });
  assert.deepEqual(exportSettingWithFormat(authored, 'JPG'), {
    ...authored,
    format: 'JPG',
  });
  assert.equal(authored.format, 'PNG');
  assert.equal(authored.constraintValue, 3);
});

test('local export strips only frame fills that are hidden from exports', () => {
  const frame = {
    id: 'frame',
    type: 'FRAME',
    backgroundVisible: false,
    fills: [{ type: 'SOLID', color: '#fff' }],
    strokes: [{ type: 'SOLID', color: '#000' }],
  };
  const child = {
    id: 'child',
    type: 'RECTANGLE',
    backgroundVisible: false,
    fills: [{ type: 'SOLID', color: '#f00' }],
  };
  const wrappedFrame = { sourceNode: frame, renderClass: 'box' };
  const output = exportSceneNodesWithFrameBackgroundVisibility([wrappedFrame, child]);

  assert.notEqual(output[0], wrappedFrame);
  assert.deepEqual(output[0].sourceNode.fills, []);
  assert.deepEqual(output[0].sourceNode.strokes, frame.strokes);
  assert.equal(output[1], child);
  assert.deepEqual(frame.fills, [{ type: 'SOLID', color: '#fff' }]);
});

test('selection export independently honors Ignore overlapping layers', () => {
  const selected = { id: 'selected', parentId: 'page' };
  const child = { id: 'child', parentId: selected.id };
  const overlappingPeer = { id: 'peer', parentId: 'page' };
  const wrappedChild = { sourceNode: child, renderClass: 'box' };
  const sceneNodes = [selected, wrappedChild, overlappingPeer];
  const isDescendant = (node, rootId) => node.parentId === rootId;

  assert.deepEqual(exportSceneNodesForTarget(sceneNodes, [selected.id], {
    ignoreOverlappingLayers: true,
    nodeIsDescendantOf: isDescendant,
  }), [selected, wrappedChild]);
  assert.equal(exportSceneNodesForTarget(sceneNodes, [selected.id], {
    ignoreOverlappingLayers: false,
    nodeIsDescendantOf: isDescendant,
  }), sceneNodes);
  assert.equal(exportSceneNodesForTarget(sceneNodes, [], {
    ignoreOverlappingLayers: true,
    nodeIsDescendantOf: isDescendant,
  }), sceneNodes);
});
