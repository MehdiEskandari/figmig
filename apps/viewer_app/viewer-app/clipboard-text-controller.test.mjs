import assert from 'node:assert/strict';
import test from 'node:test';

import { createClipboardTextController } from './clipboard-text-controller.js';

function createDocument() {
  const bodyChildren = [];
  const textarea = {
    value: '',
    style: {},
    setAttribute: () => {},
    select: () => {},
    remove() {
      const index = bodyChildren.indexOf(textarea);
      if (index >= 0) bodyChildren.splice(index, 1);
    },
  };
  return {
    body: {
      appendChild(node) {
        bodyChildren.push(node);
      },
    },
    createElement: (name) => {
      if (name === 'textarea') return textarea;
      return {};
    },
    execCommand: (command) => {
      if (command === 'copy') return true;
      return false;
    },
    bodyChildren,
  };
}

test('copies using navigator.clipboard.writeText when available', async () => {
  let copiedText = '';
  const controller = createClipboardTextController({
    navigatorApi: {
      clipboard: {
        writeText: async (text) => {
          copiedText = text;
        },
      },
    },
    ownerDocument: createDocument(),
  });
  const result = await controller.copyTextToClipboard('hello');
  assert.equal(result, true);
  assert.equal(copiedText, 'hello');
});

test('falls back to execCommand when navigator writeText throws', async () => {
  let execUsed = false;
  const doc = createDocument();
  const originalExec = doc.execCommand;
  doc.execCommand = (command) => {
    execUsed = command === 'copy';
    return originalExec(command);
  };
  const controller = createClipboardTextController({
    navigatorApi: {
      clipboard: {
        writeText: async () => {
          throw new Error('blocked');
        },
      },
    },
    ownerDocument: doc,
  });
  const result = await controller.copyTextToClipboard('abc');
  assert.equal(result, true);
  assert.equal(execUsed, true);
});

test('returns false when browser APIs are unavailable', async () => {
  const controller = createClipboardTextController({
    navigatorApi: {},
    ownerDocument: {
      createElement: () => null,
    },
  });
  const result = await controller.copyTextToClipboard('abc');
  assert.equal(result, false);
});

test('reads the current system clipboard and returns null when access is unavailable or denied', async () => {
  const readable = createClipboardTextController({
    navigatorApi: {
      clipboard: {
        readText: async () => 'current clipboard text',
      },
    },
    ownerDocument: createDocument(),
  });
  assert.equal(await readable.readTextFromClipboard(), 'current clipboard text');

  const denied = createClipboardTextController({
    navigatorApi: {
      clipboard: {
        readText: async () => {
          throw new Error('denied');
        },
      },
    },
    ownerDocument: createDocument(),
  });
  assert.equal(await denied.readTextFromClipboard(), null);

  const unavailable = createClipboardTextController({
    navigatorApi: {},
    ownerDocument: createDocument(),
  });
  assert.equal(await unavailable.readTextFromClipboard(), null);
});

test('publishes structural clipboard data as HTML with a plain-text compatibility fallback', async () => {
  let writtenItems = null;
  class FakeClipboardItem {
    constructor(entries) {
      this.entries = entries;
    }
  }
  class FakeBlob {
    constructor(parts, options) {
      this.text = parts.join('');
      this.type = options.type;
    }
  }
  const controller = createClipboardTextController({
    navigatorApi: {
      clipboard: {
        write: async (items) => {
          writtenItems = items;
        },
      },
    },
    ownerDocument: createDocument(),
    ClipboardItemClass: FakeClipboardItem,
    BlobClass: FakeBlob,
    clipboardKey: '_figma_clipboard',
  });
  const payload = {
    _figma_clipboard: '1',
    version: '1',
    nodes: [{ id: 'root', type: 'RECTANGLE', name: 'Résumé' }],
    root_ids: ['root'],
  };
  assert.equal(await controller.copyViewerClipboardPayload(payload), true);
  assert.equal(writtenItems.length, 1);
  assert.equal(writtenItems[0].entries['text/plain'].text, JSON.stringify(payload));
  assert.match(writtenItems[0].entries['text/html'].text, /data-figmig-clipboard=/);
  assert.match(
    decodeURIComponent(
      writtenItems[0].entries['text/html'].text.match(/data-figmig-clipboard="([^"]+)"/)[1],
    ),
    /Résumé/,
  );
});

test('reload clipboard reads prefer valid Figmig HTML and distinguish unrelated text from denied access', async () => {
  const htmlPayload = {
    _figma_clipboard: '1',
    version: '1',
    nodes: [{ id: 'html', type: 'RECTANGLE' }],
    root_ids: ['html'],
  };
  const plainPayload = {
    _figma_clipboard: '1',
    version: '1',
    nodes: [{ id: 'plain', type: 'RECTANGLE' }],
    root_ids: ['plain'],
  };
  const readable = createClipboardTextController({
    navigatorApi: {
      clipboard: {
        read: async () => [{
          types: ['text/plain', 'text/html'],
          getType: async (mimeType) => ({
            text: async () => mimeType === 'text/html'
              ? `<span data-figmig-clipboard="${encodeURIComponent(JSON.stringify(htmlPayload))}"></span>`
              : JSON.stringify(plainPayload),
          }),
        }],
      },
    },
    ownerDocument: createDocument(),
    clipboardKey: '_figma_clipboard',
  });
  assert.deepEqual(await readable.readViewerClipboardPayload(), {
    available: true,
    payload: htmlPayload,
  });

  const unrelated = createClipboardTextController({
    navigatorApi: {
      clipboard: {
        read: async () => [{
          types: ['text/plain'],
          getType: async () => ({ text: async () => 'ordinary text' }),
        }],
      },
    },
    ownerDocument: createDocument(),
  });
  assert.deepEqual(await unrelated.readViewerClipboardPayload(), {
    available: true,
    payload: null,
  });

  const denied = createClipboardTextController({
    navigatorApi: {
      clipboard: {
        read: async () => {
          throw new Error('denied');
        },
      },
    },
    ownerDocument: createDocument(),
  });
  assert.deepEqual(await denied.readViewerClipboardPayload(), {
    available: false,
    payload: null,
  });
});

test('a retired text write cannot use a delayed textarea fallback or report current success', async () => {
  for (const rejects of [false, true]) {
    let settle, current = true, created = 0;
    const controller = createClipboardTextController({
      navigatorApi: { clipboard: { writeText: () => new Promise((resolve, reject) => { settle = () => rejects ? reject(new Error('Denied')) : resolve(); }) } },
      ownerDocument: { createElement() { created++; throw new Error('Retired fallback stole focus'); } },
    });
    const pending = controller.copyTextToClipboard('captured text', { isCurrent: () => current });
    current = false; settle();
    assert.equal(await pending, false);
    assert.equal(created, 0);
  }
});

test('structured clipboard fallback preserves the guard through MIME rejection and text rejection', async () => {
  class Item { constructor(entries) { this.entries = entries; } }
  const payload = { _figma_clipboard: '1', nodes: [{ id: 'a' }], root_ids: ['a'] };
  for (const retireAt of ['mime', 'text', 'never']) {
    let current = true, rejectMime, rejectText, textWrites = 0, created = 0;
    const doc = createDocument(), create = doc.createElement;
    doc.createElement = name => { created++; return create(name); };
    const controller = createClipboardTextController({
      navigatorApi: { clipboard: {
        write: () => new Promise((_, reject) => { rejectMime = reject; }),
        writeText: () => { textWrites++; return new Promise((_, reject) => { rejectText = reject; }); },
      } }, ownerDocument: doc, ClipboardItemClass: Item, BlobClass: Blob,
    });
    const pending = controller.copyViewerClipboardPayload(payload, { isCurrent: () => current });
    if (retireAt === 'mime') current = false;
    rejectMime(new Error('MIME denied')); await Promise.resolve();
    assert.equal(textWrites, retireAt === 'mime' ? 0 : 1);
    if (retireAt !== 'mime') {
      if (retireAt === 'text') current = false;
      rejectText(new Error('Text denied'));
    }
    assert.equal(await pending, retireAt === 'never');
    assert.equal(created, retireAt === 'never' ? 1 : 0);
    assert.equal(doc.bodyChildren.length, 0);
  }
});

test('already retired clipboard writes do not call navigator or create a focus target', async () => {
  const unexpected = () => { throw new Error('Stale service call'); };
  const controller = createClipboardTextController({ navigatorApi: { clipboard: { write: unexpected, writeText: unexpected } }, ownerDocument: { createElement: unexpected } });
  assert.equal(await controller.copyTextToClipboard('text', { isCurrent: () => false }), false);
  assert.equal(await controller.copyViewerClipboardPayload({ nodes: [] }, { isCurrent: () => false }), false);
});
