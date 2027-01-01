import { renderPlayer } from './react-chrome-test-support.mjs';
import { existsSync as hasFixture } from 'node:fs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { createNodeOrderUtils } from '../core/node-order.js';
import {
  prototypePlaybackAccessibilityControls,
  buildPrototypePlaybackAccessibilityEntries,
  buildPrototypePlaybackAccessibilityTreeModel,
  prototypePlaybackActionSemanticRole,
  prototypePlaybackOpenLinkHref,
  prototypePlaybackSemanticHref,
} from './prototype-playback-accessibility-tree.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerRoot = path.resolve(here, '..');
const repoRoot = path.resolve(viewerRoot, '..', '..');
const fixturePath = path.join(
  repoRoot,
  'apps',
  'converter_app',
  'jobs',
  '0a7d67ecef3f434ca5aa52f5534e88c8',
  'manifest.json',
);

function fixtureNodesById() {
  const manifest = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
  const nodes = Array.isArray(manifest.nodes)
    ? manifest.nodes
    : Object.values(manifest.nodes || {});
  return new Map(nodes.map((node) => [String(node.id), node]));
}

test('Videos fixture Navigate and external-link hotspots become semantic links', { skip: !hasFixture(new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url)) && 'Optional local design not imported' }, () => {
  const nodesById = fixtureNodesById();
  const navigateNode = nodesById.get('1045:2262');
  const externalLinkNode = nodesById.get('707:2241');
  assert.equal(navigateNode?.name, 'video');
  assert.equal(
    navigateNode?.prototypeInteractions?.[0]?.actions?.[0]?.destinationId,
    '1045:2265',
  );
  assert.equal(
    externalLinkNode?.hyperlinkUrl,
    'https://help.figma.com/hc/en-us/articles/5579474826519',
  );

  const entries = buildPrototypePlaybackAccessibilityEntries({
    nodes: [navigateNode, externalLinkNode],
    hyperlinkEntries: [{
      node: externalLinkNode,
      url: externalLinkNode.hyperlinkUrl,
      targetId: '',
    }],
    interactionsForNode: (node) => node.prototypeInteractions || [],
  });

  assert.deepEqual(
    entries.map(({ kind, role, name, href, openInNewTab }) => ({
      kind,
      role,
      name,
      href,
      openInNewTab,
    })),
    [
      {
        kind: 'interaction',
        role: 'link',
        name: 'video',
        href: '#prototype-1045%3A2265',
        openInNewTab: false,
      },
      {
        kind: 'hyperlink',
        role: 'link',
        name: 'Read the article',
        href: 'https://help.figma.com/hc/en-us/articles/5579474826519',
        openInNewTab: true,
      },
    ],
  );
});

test('Videos Auto play frame exposes an ordered article containing only its active video link', { skip: !hasFixture(new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url)) && 'Optional local design not imported' }, () => {
  const nodesById = fixtureNodesById();
  const activeFrame = nodesById.get('1045:2261');
  const videoNode = nodesById.get('1045:2262');
  const inactiveVideoNode = nodesById.get('1045:2266');
  const hiddenOverlayNode = {
    ...nodesById.get('1045:2278'),
    prototypeInteractions: videoNode.prototypeInteractions,
  };
  const { compareNodeTreeOrder } = createNodeOrderUtils({
    getNodeById: (nodeId) => nodesById.get(String(nodeId)) || null,
  });
  const belongsToActiveFrame = (node) => {
    let cursor = node;
    const seen = new Set();
    while (cursor?.id && !seen.has(String(cursor.id))) {
      if (String(cursor.id) === String(activeFrame.id)) {
        return true;
      }
      seen.add(String(cursor.id));
      cursor = nodesById.get(String(cursor.parentId || '')) || null;
    }
    return false;
  };

  const model = buildPrototypePlaybackAccessibilityTreeModel({
    activeFrame,
    nodes: [
      inactiveVideoNode,
      hiddenOverlayNode,
      videoNode,
    ],
    interactionsForNode: (node) => node.prototypeInteractions || [],
    compareNodes: compareNodeTreeOrder,
    includeNode: (node) => (
      node?.visible !== false
      && belongsToActiveFrame(node)
    ),
  });

  assert.deepEqual({
    role: model?.role,
    name: model?.name,
    nodeId: model?.node?.id,
    children: model?.children.map((entry) => ({
      role: entry.role,
      name: entry.name,
      nodeId: entry.node?.id,
      href: entry.href,
    })),
  }, {
    role: 'article',
    name: 'Auto play',
    nodeId: '1045:2261',
    children: [{
      role: 'link',
      name: 'video',
      nodeId: '1045:2262',
      href: '#prototype-1045%3A2265',
    }],
  });
});

test('Videos Pause frame excludes its decoded actionless video interaction', { skip: !hasFixture(new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url)) && 'Optional local design not imported' }, () => {
  const nodesById = fixtureNodesById();
  const activeFrame = nodesById.get('1045:2265');
  const videoNode = nodesById.get('1045:2266');
  const playButtonNode = nodesById.get('1045:2274');
  const { compareNodeTreeOrder } = createNodeOrderUtils({
    getNodeById: (nodeId) => nodesById.get(String(nodeId)) || null,
  });
  const model = buildPrototypePlaybackAccessibilityTreeModel({
    activeFrame,
    nodes: [playButtonNode, videoNode],
    interactionsForNode: (node) => node.prototypeInteractions || [],
    compareNodes: compareNodeTreeOrder,
  });

  assert.deepEqual(
    model?.children.map((entry) => entry.node?.id),
    ['1045:2274'],
  );
});

test('Videos fixture hyperlink boxes expose only their linked text and open externally', { skip: !hasFixture(new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url)) && 'Optional local design not imported' }, () => {
  const nodesById = fixtureNodesById();
  const noteNode = nodesById.get('1838:2637');
  const hyperlinkBox = noteNode?.hyperlinkBoxes?.[0];
  assert.equal(
    noteNode?.text,
    'All royalty free stock videos sourced from\u2028from pexels.com.',
  );
  assert.equal(hyperlinkBox?.url, 'https://www.pexels.com/');

  const entries = buildPrototypePlaybackAccessibilityEntries({
    nodes: [noteNode],
    hyperlinkEntries: [{
      node: noteNode,
      url: hyperlinkBox.url,
      targetId: '',
    }],
  });

  assert.deepEqual(
    entries.map(({ kind, role, name, href, openInNewTab }) => ({
      kind,
      role,
      name,
      href,
      openInNewTab,
    })),
    [{
      kind: 'hyperlink',
      role: 'link',
      name: 'pexels.com',
      href: 'https://www.pexels.com/',
      openInNewTab: true,
    }],
  );
});

test('actionable non-navigation clicks remain ordered buttons while empty decoded interactions stay absent', () => {
  const actionlessNode = {
    id: 'actionless-video',
    name: 'Video without an action',
    prototypeInteractions: [{
      event: { interactionType: 'ON_CLICK' },
      actions: [],
    }],
  };
  const mediaNode = {
    id: 'media-control',
    name: 'Play or pause video',
    prototypeInteractions: [{
      event: { interactionType: 'ON_CLICK' },
      actions: [{
        connectionType: 'UPDATE_MEDIA_RUNTIME',
        mediaAction: 'TOGGLE_PLAY_PAUSE',
      }],
    }],
  };
  const closeNode = {
    id: 'close-overlay',
    name: 'Close overlay',
    prototypeInteractions: [{
      event: { interactionType: 'ON_CLICK' },
      actions: [{ connectionType: 'CLOSE' }],
    }],
  };
  const entries = buildPrototypePlaybackAccessibilityEntries({
    nodes: [actionlessNode, mediaNode, closeNode],
    interactionsForNode: (node) => node.prototypeInteractions || [],
  });

  assert.deepEqual(
    entries.map(({ role, name }) => ({ role, name })),
    [
      { role: 'button', name: 'Play or pause video' },
      { role: 'button', name: 'Close overlay' },
    ],
  );
});

test('semantic controls follow Figma topmost-first layer order', () => {
  const action = {
    event: { interactionType: 'ON_CLICK' },
    actions: [{ connectionType: 'CLOSE' }],
  };
  const bottomNode = {
    id: 'bottom',
    name: 'Bottom control',
    prototypeInteractions: [action],
  };
  const topNode = {
    id: 'top',
    name: 'Top control',
    prototypeInteractions: [action],
  };
  const sourceOrder = new Map([
    [bottomNode.id, 0],
    [topNode.id, 1],
  ]);
  const model = buildPrototypePlaybackAccessibilityTreeModel({
    activeFrame: { id: 'frame', name: 'Frame' },
    nodes: [bottomNode, topNode],
    interactionsForNode: (node) => node.prototypeInteractions || [],
    compareNodes: (left, right) => (
      sourceOrder.get(left.id) - sourceOrder.get(right.id)
    ),
  });

  assert.deepEqual(
    model?.children.map((entry) => entry.node?.id),
    ['top', 'bottom'],
  );
});

test('Resources frame preserves Figma article and paragraph hierarchy with container-owned ordering', { skip: !hasFixture(new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url)) && 'Optional local design not imported' }, () => {
  const nodesById = fixtureNodesById();
  const fixtureNote = nodesById.get('1838:2637');
  const frame = { id: 'frame', name: 'Video prototyping resources', type: 'FRAME' };
  const note = { ...fixtureNote, id: 'note', parentId: frame.id };
  const contentArticle = {
    id: 'content-article',
    name: 'content slide/resources',
    type: 'SYMBOL',
    parentId: frame.id,
    virtualSymbolRoot: true,
  };
  const contentTitle = {
    id: 'content-title',
    name: 'Everything about video prototyping',
    type: 'TEXT',
    parentId: contentArticle.id,
    text: 'Everything about video prototyping',
  };
  const helpCenter = {
    id: 'help-center',
    name: 'Help Center',
    type: 'TEXT',
    parentId: contentArticle.id,
    text: 'Help Center',
  };
  const buttonFrame = {
    id: 'button-frame',
    name: 'button',
    type: 'FRAME',
    parentId: contentArticle.id,
  };
  const readArticle = {
    id: 'read-article',
    name: 'Read the article',
    type: 'TEXT',
    parentId: buttonFrame.id,
    text: 'Read the article',
  };
  const chapterArticle = {
    id: 'chapter-article',
    name: 'chapter',
    type: 'SYMBOL',
    parentId: frame.id,
    virtualSymbolRoot: true,
  };
  const autoLayoutContent = {
    id: 'chapter-content',
    name: 'content',
    type: 'FRAME',
    parentId: chapterArticle.id,
    layoutMode: 'VERTICAL',
  };
  const chapterTitle = {
    id: 'chapter-title',
    name: 'Video prototyping resources',
    type: 'TEXT',
    parentId: autoLayoutContent.id,
    text: 'Video prototyping resources',
  };
  const chapterDescription = {
    id: 'chapter-description',
    name: 'Additional resources',
    type: 'TEXT',
    parentId: autoLayoutContent.id,
    text: 'Additional resources to help you prototype with video in Figma.',
  };
  const order = new Map([
    [chapterArticle.id, 0],
    [contentArticle.id, 1],
    [note.id, 2],
    [buttonFrame.id, 0],
    [helpCenter.id, 1],
    [contentTitle.id, 2],
    [chapterTitle.id, 0],
    [chapterDescription.id, 1],
    [readArticle.id, 0],
  ]);
  const model = buildPrototypePlaybackAccessibilityTreeModel({
    activeFrame: frame,
    nodes: [
      chapterArticle,
      autoLayoutContent,
      chapterTitle,
      chapterDescription,
      contentArticle,
      buttonFrame,
      readArticle,
      helpCenter,
      contentTitle,
      note,
    ],
    hyperlinkEntries: [
      {
        node: note,
        url: 'https://www.pexels.com/',
        targetId: '',
      },
      {
        node: readArticle,
        url: 'https://help.figma.com/hc/en-us/articles/current',
        targetId: '',
      },
    ],
    compareNodes: (left, right) => (
      (order.get(left.id) || 0) - (order.get(right.id) || 0)
    ),
    childrenFollowSourceOrder: (node) => node?.layoutMode === 'VERTICAL',
  });

  assert.deepEqual(
    model?.children.map((entry) => ({ kind: entry.kind, name: entry.name || '' })),
    [
      { kind: 'paragraph', name: '' },
      { kind: 'article', name: 'content slide/resources' },
      { kind: 'article', name: 'chapter' },
    ],
  );
  assert.deepEqual(
    model?.children[1]?.children.map((entry) => (
      entry.kind === 'paragraph'
        ? entry.text || entry.children?.[0]?.name
        : entry.name
    )),
    [
      'Everything about video prototyping',
      'Help Center',
      'Read the article',
    ],
  );
  assert.deepEqual(
    model?.children[2]?.children.map((entry) => entry.text),
    [
      'Video prototyping resources',
      'Additional resources to help you prototype with video in Figma.',
    ],
  );
  assert.deepEqual(
    prototypePlaybackAccessibilityControls(model).map((entry) => entry.name),
    ['pexels.com', 'Read the article'],
  );
});

test('materialized instance articles keep the owning instance accessible name', { skip: !hasFixture(new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url)) && 'Optional local design not imported' }, () => {
  const nodesById = fixtureNodesById();
  const frame = nodesById.get('62:3070');
  const owners = [
    nodesById.get('62:3099'),
    nodesById.get('62:3098'),
    nodesById.get('62:3097'),
    nodesById.get('62:3096'),
    nodesById.get('62:3095'),
    nodesById.get('62:3077'),
    nodesById.get('62:3076'),
  ];
  assert.deepEqual(
    owners.map((node) => node?.name),
    ['Icon', 'Icon', 'Icon', 'Icon', 'Icon', 'Comment1', 'Heart1'],
  );
  const materializedNames = [
    'Icon=inbox',
    'Icon=user',
    'Icon=home',
    'Icon=compass',
    'Icon=plus',
    'Icon=message-square',
    'Icon=heart',
  ];
  const materialized = owners.map((owner, index) => ({
    id: `virtual:outer:${owner.id}:${owner.symbolId}`,
    name: materializedNames[index],
    type: 'SYMBOL',
    parentId: frame.id,
    virtualSymbolRoot: true,
    prototypePlaybackInstanceId: `virtual:outer:${owner.id}`,
    prototypePlaybackInstanceSourceId: owner.id,
  }));
  const model = buildPrototypePlaybackAccessibilityTreeModel({
    activeFrame: frame,
    nodes: materialized,
    articleNameOwnerForNode: (node) => (
      nodesById.get(String(
        node?.prototypePlaybackInstanceSourceId
        || node?.prototypePlaybackInstanceId
        || '',
      )) || node
    ),
  });

  assert.deepEqual(
    model?.children.map((entry) => ({
      kind: entry.kind,
      name: entry.name,
      childCount: entry.children.length,
    })),
    [
      { kind: 'article', name: 'Icon', childCount: 0 },
      { kind: 'article', name: 'Icon', childCount: 0 },
      { kind: 'article', name: 'Icon', childCount: 0 },
      { kind: 'article', name: 'Icon', childCount: 0 },
      { kind: 'article', name: 'Icon', childCount: 0 },
      { kind: 'article', name: 'Comment1', childCount: 0 },
      { kind: 'article', name: 'Heart1', childCount: 0 },
    ],
  );
});

test('interactive containers derive Figma-style names from semantic descendants', () => {
  const frame = { id: 'frame', name: 'Login', type: 'FRAME' };
  const productButton = {
    id: 'product-button',
    name: 'state=default',
    type: 'SYMBOL',
    parentId: frame.id,
    virtualSymbolRoot: true,
    prototypeInteractions: [{
      event: { interactionType: 'ON_CLICK' },
      actions: [{
        connectionType: 'INTERNAL_NODE',
        navigationType: 'OVERLAY',
        destinationId: 'overlay',
      }],
    }],
  };
  const imageContainer = {
    id: 'image-container',
    name: 'Image container',
    type: 'FRAME',
    parentId: productButton.id,
  };
  const image = {
    id: 'image',
    name: 'Image',
    type: 'ROUNDED_RECTANGLE',
    parentId: imageContainer.id,
    fills: [{ type: 'IMAGE' }],
  };
  const title = {
    id: 'title',
    name: 'Product title',
    type: 'TEXT',
    parentId: productButton.id,
    text: 'Neon shoes',
  };
  const star = {
    id: 'star',
    name: 'star',
    type: 'INSTANCE',
    parentId: productButton.id,
  };
  const model = buildPrototypePlaybackAccessibilityTreeModel({
    activeFrame: frame,
    nodes: [productButton, imageContainer, image, title, star],
    interactionsForNode: (node) => node.prototypeInteractions || [],
    compareNodes: (left, right) => (
      ['product-button', 'image-container', 'image', 'title', 'star'].indexOf(left.id)
      - ['product-button', 'image-container', 'image', 'title', 'star'].indexOf(right.id)
    ),
    childrenFollowSourceOrder: () => true,
  });

  assert.deepEqual(
    model?.children.map((entry) => ({
      kind: entry.kind,
      role: entry.role,
      name: entry.name,
      children: entry.children.map((child) => ({
        kind: child.kind,
        role: child.role,
        name: child.name || child.text,
      })),
    })),
    [{
      kind: 'interaction',
      role: 'button',
      name: 'Image Neon shoes star',
      children: [
        { kind: 'image', role: 'img', name: 'Image' },
        { kind: 'paragraph', role: 'paragraph', name: 'Neon shoes' },
        { kind: 'article', role: 'article', name: 'star' },
      ],
    }],
  );
});

test('overlay semantic surfaces expose their own article, images, and descendant-owned controls', () => {
  const overlay = { id: 'overlay', name: 'Card', type: 'FRAME' };
  const image = {
    id: 'image',
    name: 'Image',
    type: 'ROUNDED_RECTANGLE',
    parentId: overlay.id,
    fills: [{ type: 'IMAGE' }],
  };
  const closeFrame = {
    id: 'close-frame',
    name: 'Cross',
    type: 'FRAME',
    parentId: overlay.id,
    prototypeInteractions: [{
      event: { interactionType: 'ON_CLICK' },
      actions: [{ connectionType: 'CLOSE' }],
    }],
  };
  const closeIcon = {
    id: 'close-icon',
    name: 'close-cross',
    type: 'INSTANCE',
    parentId: closeFrame.id,
  };
  const model = buildPrototypePlaybackAccessibilityTreeModel({
    activeFrame: overlay,
    nodes: [image, closeFrame, closeIcon],
    interactionsForNode: (node) => node.prototypeInteractions || [],
    compareNodes: (left, right) => (
      ['image', 'close-frame', 'close-icon'].indexOf(left.id)
      - ['image', 'close-frame', 'close-icon'].indexOf(right.id)
    ),
    childrenFollowSourceOrder: () => true,
  });

  assert.deepEqual({
    role: model?.role,
    name: model?.name,
    nodeId: model?.node?.id,
    children: model?.children.map((entry) => ({
      kind: entry.kind,
      role: entry.role,
      name: entry.name,
      ...(entry.children.length
        ? {
            children: entry.children.map((child) => ({
              kind: child.kind,
              role: child.role,
              name: child.name || child.text,
            })),
          }
        : {}),
    })),
  }, {
    role: 'article',
    name: 'Card',
    nodeId: 'overlay',
    children: [
      { kind: 'image', role: 'img', name: 'Image' },
      {
        kind: 'interaction',
        role: 'button',
        name: 'close-cross',
        children: [
          { kind: 'article', role: 'article', name: 'close-cross' },
        ],
      },
    ],
  });
});

test('semantic role and href normalization fail closed without changing other actions', () => {
  assert.equal(
    prototypePlaybackActionSemanticRole({
      connectionType: 'INTERNAL_NODE',
      navigationType: 'NAVIGATE',
    }),
    'link',
  );
  assert.equal(
    prototypePlaybackActionSemanticRole({
      connectionType: 'INTERNAL_NODE',
      navigationType: 'OVERLAY',
    }),
    'button',
  );
  assert.equal(
    prototypePlaybackSemanticHref({ url: 'javascript:alert(1)' }),
    '#',
  );
  assert.equal(
    prototypePlaybackSemanticHref({ targetId: '1:2' }),
    '#prototype-1%3A2',
  );
});

test('Open-link actions expose the same normalized safe destination to assistive technology and runtime', () => {
  assert.equal(
    prototypePlaybackOpenLinkHref('example.com/resources'),
    'https://example.com/resources',
  );
  assert.equal(prototypePlaybackOpenLinkHref('javascript:alert(1)'), '#');

  const entries = buildPrototypePlaybackAccessibilityEntries({
    nodes: [{
      id: 'open-link',
      name: 'Read the article',
      prototypeInteractions: [{
        event: { interactionType: 'ON_CLICK' },
        actions: [{
          connectionType: 'URL',
          url: 'example.com/resources',
          openInNewTab: true,
        }],
      }],
    }],
    interactionsForNode: (node) => node.prototypeInteractions || [],
  });

  assert.deepEqual(
    entries.map(({ role, name, href, openInNewTab }) => ({
      role,
      name,
      href,
      openInNewTab,
    })),
    [{
      role: 'link',
      name: 'Read the article',
      href: 'https://example.com/resources',
      openInNewTab: true,
    }],
  );
});

test('Present mode wires a zero-geometry semantic main to existing playback dispatch', () => {
  const viewerSource = fs.readFileSync(path.join(viewerRoot, 'viewer-app.js'), 'utf8');
  const htmlSource = renderPlayer();
  const cssSource = fs.readFileSync(path.join(viewerRoot, 'viewer.css'), 'utf8');

  assert.match(
    htmlSource,
    /<main class="prototype-playback-accessibility-tree" id="prototype-playback-accessibility-tree" aria-label="Prototype content" tabindex="-1" hidden=""[^>]*><\/main>/,
  );
  const playbackHeaderIndex = htmlSource.indexOf(
    '<header class="prototype-playback-header"',
  );
  const playbackTreeIndex = htmlSource.indexOf(
    '<main class="prototype-playback-accessibility-tree"',
  );
  const playbackFooterIndex = htmlSource.indexOf(
    '<footer class="prototype-playback-footer"',
  );
  assert.ok(playbackHeaderIndex < playbackTreeIndex);
  assert.ok(playbackTreeIndex < playbackFooterIndex);
  assert.match(viewerSource, /function prototypePlayerSemanticModel\(\)[\s\S]*?const surface = prototypePlaybackTopOverlay\(\)\?\.destinationId[\s\S]*?buildPrototypePlaybackAccessibilityTreeModel\(\{ activeFrame: surface,[\s\S]*?nodes: prototypePlaybackRenderableNodes\(\)[\s\S]*?compareNodes: compareNodeTreeOrder, childrenFollowSourceOrder: autoLayoutIsActive,[\s\S]*?articleNameOwnerForNode:[\s\S]*?prototypePlaybackInstanceSourceId[\s\S]*?nodeById\.get\(id\)/);
  assert.match(
    viewerSource,
    /prototypePlaybackInstanceSourceId:\s*targetNode\.sourceNodeId[\s\S]*?targetNode\.prototypePlaybackInstanceSourceId[\s\S]*?targetNode\.id/,
  );
  const tree = { key: 'root', nodeId: 'frame', kind: 'article', role: 'article', name: 'Intro', children: [
    { key: 'p', kind: 'paragraph', role: 'paragraph', text: 'Hello <reader>' },
    { key: 'text', kind: 'text', text: '<plain text>' },
    { key: 'img', kind: 'image', role: 'img', name: 'Landscape' },
    { key: 'next', kind: 'interaction', role: 'link', name: 'Next', href: '#prototype-next' },
    { key: 'more', kind: 'hyperlink', role: 'link', name: 'Read more', href: 'https://example.com/read', openInNewTab: true },
  ] };
  const enabled = renderPlayer({ accessibility: { enabled: true, tree } });
  assert.match(enabled, /<article[^>]*data-prototype-playback-semantic-frame-id="frame" aria-label="Intro" tabindex="0"/);
  assert.match(enabled, /<p[^>]*>Hello &lt;reader&gt;<\/p>&lt;plain text&gt;/);
  assert.match(enabled, /<span[^>]*role="img" aria-label="Landscape"/);
  assert.match(enabled, /<button[^>]*role="link"[^>]*>Next<\/button>/);
  assert.match(enabled, /<a[^>]*href="https:\/\/example.com\/read"[^>]*target="_blank" rel="noopener"[^>]*>Read more<\/a>/);
  assert.match(enabled, /id="prototype-playback-screenreader-status"[^>]*hidden=""/);
  assert.doesNotMatch(htmlSource, /id="prototype-playback-screenreader-status"[^>]*hidden=""/);
  assert.match(viewerSource, /case 'activate-semantic'[\s\S]*?source\.semanticEntries\.get\(command\.entryKey\)[\s\S]*?source\.input\.semanticKey !== command\.semanticKey[\s\S]*?activatePrototypePlaybackSemanticEntry\(entry, \{[\s\S]*?runHyperlink: runPrototypePlaybackHyperlink, runEvent: runPrototypePlaybackEvent/);
  const controller = fs.readFileSync(path.join(viewerRoot, 'src/features/prototype-player/controller.ts'), 'utf8');
  assert.match(controller, /command\.kind === 'skip-content'[\s\S]*?accessibility\.enabled \? 'prototype-playback-accessibility-tree' : 'prototype-playback-screenreader-status'/);
  assert.match(
    cssSource,
    /\.prototype-playback-accessibility-tree\s*\{[\s\S]*?clip-path:\s*inset\(50%\)/,
  );
});
