(function initRemoteSelectionOverlay(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.FigmaRemoteSelection = api;
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function remoteSelectionOverlayFactory() {
  'use strict';

  const MAX_REMOTE_SELECTION_NODES = 64;
  const MAX_REMOTE_SELECTION_USERS = 200;
  const REMOTE_SELECTION_EXPIRY_MS = 6500;

  function boundedString(value, maxLength = 256) {
    return String(value ?? '').trim().slice(0, Math.max(0, Number(maxLength) || 0));
  }

  function normalizeRemoteSelection(selection, options = {}) {
    if (!selection || typeof selection !== 'object') return null;
    const maxNodes = Math.max(
      1,
      Math.min(Number(options.maxNodes) || MAX_REMOTE_SELECTION_NODES, MAX_REMOTE_SELECTION_NODES),
    );
    const nodes = [];
    const seen = new Set();
    for (const raw of Array.isArray(selection.nodes) ? selection.nodes : []) {
      if (nodes.length >= maxNodes) break;
      const id = boundedString(raw?.id, 256);
      if (!id || seen.has(id)) continue;
      const x = Number(raw?.x);
      const y = Number(raw?.y);
      const rawWidth = Number(raw?.width ?? raw?.w);
      const rawHeight = Number(raw?.height ?? raw?.h);
      if (![x, y, rawWidth, rawHeight].every(Number.isFinite)) continue;
      const width = Math.max(Math.min(Math.abs(rawWidth), 10_000_000), 0.01);
      const height = Math.max(Math.min(Math.abs(rawHeight), 10_000_000), 0.01);
      seen.add(id);
      nodes.push({
        id,
        kind: raw?.kind === 'local' ? 'local' : 'document',
        name: boundedString(raw?.name, 256),
        x: rawWidth < 0 ? x - width : x,
        y: rawHeight < 0 ? y - height : y,
        width,
        height,
      });
    }
    if (!nodes.length) return null;
    const requestedPrimaryId = boundedString(selection.primaryId, 256);
    return {
      pageId: boundedString(selection.pageId, 256) || null,
      primaryId: nodes.some((node) => node.id === requestedPrimaryId)
        ? requestedPrimaryId
        : nodes[0].id,
      nodes,
    };
  }

  function projectRemoteSelectionNode(node, projectPoint, overlayRect = {}) {
    if (!node || typeof projectPoint !== 'function') return null;
    const start = projectPoint(node.x, node.y);
    const end = projectPoint(node.x + node.width, node.y + node.height);
    const startX = Number(start?.clientX);
    const startY = Number(start?.clientY);
    const endX = Number(end?.clientX);
    const endY = Number(end?.clientY);
    if (![startX, startY, endX, endY].every(Number.isFinite)) return null;
    const overlayLeft = Number(overlayRect?.left) || 0;
    const overlayTop = Number(overlayRect?.top) || 0;
    return {
      left: Math.min(startX, endX) - overlayLeft,
      top: Math.min(startY, endY) - overlayTop,
      width: Math.max(Math.abs(endX - startX), 1),
      height: Math.max(Math.abs(endY - startY), 1),
    };
  }

  function resolveRemoteSelectionNode(node, resolveNodeRect) {
    if (!node || typeof resolveNodeRect !== 'function') return node || null;
    const resolved = resolveNodeRect(node.id, node.kind);
    if (resolved === null) return null;
    if (typeof resolved === 'undefined') return node;
    const normalized = normalizeRemoteSelection({
      primaryId: node.id,
      nodes: [{ ...node, ...resolved }],
    });
    return normalized?.nodes?.[0] || node;
  }

  function normalizeSelectionColor(value, fallback = '#0d99ff') {
    const color = String(value || '').trim();
    return /^#[0-9a-f]{3,8}$/i.test(color) ? color : fallback;
  }

  function createRemoteSelectionOverlay(options = {}) {
    const doc = options.document || globalThis.document;
    const overlay = options.overlay;
    if (!doc || !overlay) return null;
    const entries = new Map();
    const getDebug = typeof options.getDebug === 'function'
      ? options.getDebug
      : () => globalThis.FigmaViewerRuntime;
    const getOverlayRect = typeof options.getOverlayRect === 'function'
      ? options.getOverlayRect
      : () => overlay.getBoundingClientRect?.() || { left: 0, top: 0 };
    const colorForUserId = typeof options.colorForUserId === 'function'
      ? options.colorForUserId
      : () => '#0d99ff';
    const now = typeof options.now === 'function' ? options.now : Date.now;
    const onChange = typeof options.onChange === 'function' ? options.onChange : () => {};

    const snapshot = () => Array.from(entries.values()).map((entry) => ({
      user_id: entry.userId,
      display_name: entry.name,
      page_id: entry.selection.pageId,
      primary_id: entry.selection.primaryId,
      node_ids: entry.selection.nodes.map((node) => node.id),
      last_update: entry.lastUpdate,
    }));

    const publish = () => onChange(snapshot());

    const remove = (userId, notify = true) => {
      const key = String(userId || '');
      const entry = entries.get(key);
      if (!entry) return false;
      entry.root.remove();
      entries.delete(key);
      if (notify) publish();
      return true;
    };

    const ensureEntry = (payload, selection, color) => {
      const userId = String(payload.from || '');
      let entry = entries.get(userId);
      if (entry) return entry;
      if (entries.size >= MAX_REMOTE_SELECTION_USERS) {
        const oldest = Array.from(entries.values())
          .sort((a, b) => Number(a.lastUpdate || 0) - Number(b.lastUpdate || 0))[0];
        if (oldest) remove(oldest.userId, false);
      }
      const root = doc.createElement('div');
      root.dataset.peerSelectionUserId = userId;
      root.setAttribute('aria-label', `${payload.name || 'Collaborator'} selection`);
      Object.assign(root.style, {
        position: 'absolute',
        inset: '0',
        zIndex: '1',
        pointerEvents: 'none',
      });
      overlay.appendChild(root);
      entry = {
        userId,
        name: boundedString(payload.name, 256) || userId.slice(0, 6),
        color,
        root,
        selection,
        payload: null,
        lastUpdate: 0,
      };
      entries.set(userId, entry);
      return entry;
    };

    const paint = (payload, paintOptions = {}) => {
      const userId = String(payload?.from || '');
      if (!userId) return false;
      if (payload.leaving === true) return remove(userId);
      const selection = normalizeRemoteSelection(payload.selection);
      const debug = getDebug();
      const localState = debug && typeof debug.getStateSnapshot === 'function'
        ? debug.getStateSnapshot()
        : null;
      const samePage = !selection?.pageId
        || !localState?.pageId
        || selection.pageId === localState.pageId;
      if (
        !selection
        || localState?.showMultiplayerCursors === false
        || !samePage
        || !debug
        || typeof debug.clientPointFromWorld !== 'function'
      ) {
        return remove(userId);
      }
      const overlayRect = getOverlayRect() || { left: 0, top: 0 };
      const color = normalizeSelectionColor(payload.color, colorForUserId(userId));
      const entry = ensureEntry(payload, selection, color);
      entry.root.replaceChildren();
      entry.name = boundedString(payload.name, 256) || userId.slice(0, 6);
      entry.color = color;
      entry.selection = selection;
      entry.payload = { ...payload, selection };
      if (paintOptions.touch !== false) entry.lastUpdate = now();

      let painted = 0;
      for (const node of selection.nodes) {
        const liveNode = resolveRemoteSelectionNode(
          node,
          typeof debug.getCollaborationNodeRect === 'function'
            ? (nodeId, kind) => debug.getCollaborationNodeRect(nodeId, kind)
            : null,
        );
        if (!liveNode) continue;
        const projected = projectRemoteSelectionNode(
          liveNode,
          (x, y) => debug.clientPointFromWorld(x, y),
          overlayRect,
        );
        if (!projected) continue;
        const outline = doc.createElement('div');
        outline.dataset.peerSelectionNodeId = node.id;
        outline.dataset.peerSelectionKind = node.kind;
        outline.setAttribute('aria-label', `${entry.name} selected ${node.name || node.id}`);
        Object.assign(outline.style, {
          position: 'absolute',
          left: `${projected.left}px`,
          top: `${projected.top}px`,
          width: `${projected.width}px`,
          height: `${projected.height}px`,
          boxSizing: 'border-box',
          border: `1px solid ${color}`,
          pointerEvents: 'none',
        });
        if (node.id === selection.primaryId) {
          const label = doc.createElement('div');
          label.dataset.peerSelectionLabel = 'true';
          label.textContent = entry.name;
          Object.assign(label.style, {
            position: 'absolute',
            left: '-1px',
            top: projected.top < 18 ? '0px' : '-18px',
            maxWidth: '240px',
            height: '17px',
            padding: '0 5px',
            boxSizing: 'border-box',
            borderRadius: '2px 2px 0 0',
            background: color,
            color: '#fff',
            font: '500 11px/17px Inter, system-ui, sans-serif',
            whiteSpace: 'nowrap',
            textOverflow: 'ellipsis',
            overflow: 'hidden',
          });
          outline.appendChild(label);
        }
        entry.root.appendChild(outline);
        painted += 1;
      }
      if (!painted) return remove(userId);
      if (paintOptions.notify !== false) publish();
      return true;
    };

    const repaintAll = () => {
      const payloads = Array.from(entries.values()).map((entry) => entry.payload).filter(Boolean);
      for (const payload of payloads) paint(payload, { touch: false, notify: false });
      publish();
      return entries.size;
    };

    const prune = (timestamp = now()) => {
      let changed = false;
      for (const entry of Array.from(entries.values())) {
        if (timestamp - entry.lastUpdate > REMOTE_SELECTION_EXPIRY_MS) {
          changed = remove(entry.userId, false) || changed;
        }
      }
      if (changed) publish();
      return changed;
    };

    const destroy = () => {
      for (const entry of entries.values()) entry.root.remove();
      entries.clear();
      publish();
    };

    return {
      paint,
      repaintAll,
      prune,
      remove,
      snapshot,
      destroy,
    };
  }

  return {
    MAX_REMOTE_SELECTION_NODES,
    MAX_REMOTE_SELECTION_USERS,
    REMOTE_SELECTION_EXPIRY_MS,
    createRemoteSelectionOverlay,
    normalizeRemoteSelection,
    normalizeSelectionColor,
    projectRemoteSelectionNode,
    resolveRemoteSelectionNode,
  };
}));
