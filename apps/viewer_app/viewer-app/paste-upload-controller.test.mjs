import assert from 'node:assert/strict';
import test from 'node:test';

import { createPasteUploadController } from './paste-upload-controller.js';

function createFakeWindow() {
  const listeners = new Map();
  return {
    listeners,
    addEventListener: (type, handler) => {
      const bucket = listeners.get(type) || [];
      bucket.push(handler);
      listeners.set(type, bucket);
    },
    removeEventListener: (type, handler) => {
      const bucket = listeners.get(type) || [];
      listeners.set(type, bucket.filter((item) => item !== handler));
    },
    dispatch(type, event) {
      const bucket = listeners.get(type) || [];
      for (const handler of bucket) handler(event);
    },
  };
}

function createSceneStageListeners() {
  const listeners = new Map();
  return {
    listeners,
    addEventListener: (type, handler) => {
      const bucket = listeners.get(type) || [];
      bucket.push(handler);
      listeners.set(type, bucket);
    },
    removeEventListener: (type, handler) => {
      const bucket = listeners.get(type) || [];
      listeners.set(type, bucket.filter((item) => item !== handler));
    },
    dispatch: (type, event) => {
      const bucket = listeners.get(type) || [];
      for (const handler of bucket) handler(event);
    },
  };
}

function createState() {
  return {
    vectorEditNodeId: null,
  };
}

test('paste-upload controller parses viewer clipboard payload and calls paste handler', () => {
  const windowLike = createFakeWindow();
  const sceneStage = createSceneStageListeners();
  const state = createState();
  let flashMessage = '';
  let pasted = null;
  const controller = createPasteUploadController({
    windowLike,
    el: { sceneStage },
    state,
    flashToolHint: (message) => {
      flashMessage = message;
    },
    pasteClipboardPayload: (payload) => {
      pasted = payload;
      return { ok: true, count: 2 };
    },
    isViewerReadOnlyForUpload: () => false,
    viewerPasteEventTargetsTextInput: () => false,
    viewerExtractFirstClipboardImage: () => null,
    viewerExtractFirstDropImage: () => null,
    uploadImageAsset: () => Promise.resolve(),
    scenePointFromClient: () => ({ worldX: 1, worldY: 2 }),
    VIEWER_CLIPBOARD_KEY: '_figma_clipboard',
  });

  controller.attach();
  windowLike.dispatch('paste', {
    target: { tagName: 'DIV' },
    clipboardData: {
      getData: (mimeType) => mimeType === 'text/plain'
        ? JSON.stringify({
            _figma_clipboard: '1',
            nodes: [{ id: 'a' }],
            root_ids: ['a'],
          })
        : '',
    },
    preventDefault: () => {},
  });

  assert.equal(pasted?.nodes?.length, 1);
  assert.equal(flashMessage, 'Pasted 2 layers');
});

test('valid Figmig HTML wins over conflicting plain text and malformed payload falls through to image', () => {
  const makeController = ({ onPaste, onUpload }) => createPasteUploadController({
    windowLike: createFakeWindow(),
    el: { sceneStage: createSceneStageListeners() },
    state: createState(),
    flashToolHint: () => {},
    pasteClipboardPayload: onPaste,
    isViewerReadOnlyForUpload: () => false,
    viewerPasteEventTargetsTextInput: () => false,
    viewerExtractFirstClipboardImage: () => ({ type: 'image/png' }),
    viewerExtractFirstDropImage: () => null,
    uploadImageAsset: onUpload,
    scenePointFromClient: () => ({ worldX: 1, worldY: 2 }),
    VIEWER_CLIPBOARD_KEY: '_figma_clipboard',
  });
  const htmlPayload = {
    _figma_clipboard: '1',
    version: '1',
    nodes: [{ id: 'html-root', type: 'RECTANGLE' }],
    root_ids: ['html-root'],
  };
  const plainPayload = {
    _figma_clipboard: '1',
    version: '1',
    nodes: [{ id: 'plain-root', type: 'RECTANGLE' }],
    root_ids: ['plain-root'],
  };
  let pastedId = '';
  let uploads = 0;
  const htmlController = makeController({
    onPaste: (payload) => {
      pastedId = payload.root_ids[0];
      return { ok: true, count: 1 };
    },
    onUpload: () => {
      uploads += 1;
      return Promise.resolve();
    },
  });
  htmlController.handlePaste({
    target: { tagName: 'DIV' },
    clipboardData: {
      getData: (mimeType) => mimeType === 'text/html'
        ? `<span data-figmig-clipboard="${encodeURIComponent(JSON.stringify(htmlPayload))}"></span>`
        : JSON.stringify(plainPayload),
    },
    preventDefault: () => {},
  });
  assert.equal(pastedId, 'html-root');
  assert.equal(uploads, 0);

  const malformedController = makeController({
    onPaste: () => {
      throw new Error('malformed payload must not reach structural paste');
    },
    onUpload: () => {
      uploads += 1;
      return Promise.resolve();
    },
  });
  malformedController.handlePaste({
    target: { tagName: 'DIV' },
    clipboardData: {
      getData: (mimeType) => mimeType === 'text/plain'
        ? JSON.stringify({
            _figma_clipboard: '1',
            nodes: [{ id: 'orphan', parentId: 'missing-parent' }],
            root_ids: ['missing-root'],
          })
        : '',
    },
    preventDefault: () => {},
  });
  assert.equal(uploads, 1);
});

test('paste-upload controller ignores paste when targeting text input', () => {
  const windowLike = createFakeWindow();
  const sceneStage = createSceneStageListeners();
  let called = false;
  const controller = createPasteUploadController({
    windowLike,
    el: { sceneStage },
    state: createState(),
    flashToolHint: () => {},
    pasteClipboardPayload: () => {
      called = true;
      return { ok: true, count: 1 };
    },
    isViewerReadOnlyForUpload: () => false,
    viewerPasteEventTargetsTextInput: () => true,
    viewerExtractFirstClipboardImage: () => null,
    viewerExtractFirstDropImage: () => null,
    uploadImageAsset: () => Promise.resolve(),
    scenePointFromClient: () => ({ worldX: 1, worldY: 2 }),
    VIEWER_CLIPBOARD_KEY: '_figma_clipboard',
  });
  controller.attach();
  windowLike.dispatch('paste', {
    target: { tagName: 'INPUT' },
    clipboardData: { getData: () => '' },
    preventDefault: () => {},
  });
  assert.equal(called, false);
});

test('paste-upload controller falls back to image upload when no clipboard json', () => {
  const windowLike = createFakeWindow();
  const sceneStage = createSceneStageListeners();
  let uploadedBlob = null;
  const controller = createPasteUploadController({
    windowLike,
    el: { sceneStage },
    state: createState(),
    flashToolHint: () => {},
    pasteClipboardPayload: () => ({ ok: false }),
    isViewerReadOnlyForUpload: () => false,
    viewerPasteEventTargetsTextInput: () => false,
    viewerExtractFirstClipboardImage: () => ({ type: 'image/png' }),
    viewerExtractFirstDropImage: () => null,
    uploadImageAsset: (blob) => {
      uploadedBlob = blob;
      return Promise.resolve({ nodeId: 'node-1' });
    },
    scenePointFromClient: () => ({ worldX: 1, worldY: 2 }),
    VIEWER_CLIPBOARD_KEY: '_figma_clipboard',
  });
  controller.attach();
  windowLike.dispatch('paste', {
    target: { tagName: 'DIV' },
    clipboardData: {
      getData: () => 'not-json',
    },
    preventDefault: () => {},
  });
  assert.equal(uploadedBlob?.type, 'image/png');
});

test('paste-upload controller handles drag/drop image insertion path', () => {
  const windowLike = createFakeWindow();
  const sceneStage = createSceneStageListeners();
  let dropped = null;
  const controller = createPasteUploadController({
    windowLike,
    el: { sceneStage },
    state: createState(),
    flashToolHint: () => {},
    pasteClipboardPayload: () => ({ ok: true, count: 1 }),
    isViewerReadOnlyForUpload: () => false,
    viewerPasteEventTargetsTextInput: () => false,
    viewerExtractFirstClipboardImage: () => null,
    viewerExtractFirstDropImage: () => ({ type: 'image/png' }),
    uploadImageAsset: (blob, point) => {
      dropped = { blob, point };
      return Promise.resolve({ nodeId: 'node-1' });
    },
    scenePointFromClient: () => ({ worldX: 11, worldY: 22 }),
    VIEWER_CLIPBOARD_KEY: '_figma_clipboard',
  });
  controller.attach();

  const dragOverHandled = { prevented: false };
  sceneStage.dispatch('dragover', {
    dataTransfer: {
      types: ['Files'],
      items: [],
      dropEffect: 'none',
    },
    preventDefault: () => {
      dragOverHandled.prevented = true;
    },
  });
  assert.equal(dragOverHandled.prevented, true);
  assert.equal(sceneStage.listeners.get('dragover').length, 1);

  sceneStage.dispatch('drop', {
    dataTransfer: {
      files: [{ type: 'image/png' }],
    },
    clientX: 7,
    clientY: 9,
    preventDefault: () => {},
  });
  assert.equal(dropped?.blob?.type, 'image/png');
  assert.equal(dropped?.point?.worldX, 11);
  assert.equal(dropped?.point?.worldY, 22);
});

test('paste-upload controller accepts a video drop through the media placement path', () => {
  const sceneStage = createSceneStageListeners();
  let dropped = null;
  const controller = createPasteUploadController({
    windowLike: createFakeWindow(),
    el: { sceneStage },
    state: createState(),
    flashToolHint: () => {},
    pasteClipboardPayload: () => ({ ok: false }),
    isViewerReadOnlyForUpload: () => false,
    viewerPasteEventTargetsTextInput: () => false,
    viewerExtractFirstClipboardImage: () => null,
    viewerExtractFirstDropImage: () => ({ type: 'video/webm' }),
    uploadImageAsset: (blob, point) => {
      dropped = { blob, point };
      return Promise.resolve({ nodeId: 'video-node' });
    },
    scenePointFromClient: () => ({ worldX: 30, worldY: 40 }),
    VIEWER_CLIPBOARD_KEY: '_figma_clipboard',
  });
  controller.attach();
  sceneStage.dispatch('drop', {
    dataTransfer: { files: [{ type: 'video/webm' }] },
    clientX: 1,
    clientY: 2,
    preventDefault: () => {},
  });
  assert.equal(dropped?.blob?.type, 'video/webm');
  assert.deepEqual(dropped?.point, { worldX: 30, worldY: 40 });
});
