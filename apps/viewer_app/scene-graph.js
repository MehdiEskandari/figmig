// FILE: scene-graph.js
(function (global) {
  "use strict";

  // ─── Constants ────────────────────────────────────────────────────────────
  const FRAME_TYPES = new Set([
    "FRAME",
    "INSTANCE",
    "COMPONENT_SET",
    "SECTION",
  ]);
  const GROUP_TYPES = new Set(["GROUP", "BOOLEAN_OPERATION"]);

  // ─── Math helpers ─────────────────────────────────────────────────────────
  function r2(v) {
    return Math.round(v * 100) / 100;
  }

  function safeNum(v, fallback = 0) {
    return typeof v === "number" && isFinite(v) ? v : fallback;
  }

  function normalizeRect(rect) {
    if (!rect) return null;
    const w = Math.max(safeNum(rect.width ?? rect.w, 0), 0.01);
    const h = Math.max(safeNum(rect.height ?? rect.h, 0), 0.01);
    return {
      x: r2(safeNum(rect.x, 0)),
      y: r2(safeNum(rect.y, 0)),
      width: r2(w),
      height: r2(h),
    };
  }

  function intersectRects(a, b) {
    if (!a || !b) return null;
    const x = Math.max(a.x, b.x);
    const y = Math.max(a.y, b.y);
    const rx = Math.min(a.x + a.width, b.x + b.width);
    const by = Math.min(a.y + a.height, b.y + b.height);
    if (rx <= x || by <= y) return null;
    return {
      x: r2(x),
      y: r2(y),
      width: r2(Math.max(rx - x, 0.01)),
      height: r2(Math.max(by - y, 0.01)),
    };
  }

  // ─── Matrix (flat 6-element Float64Array: [m00,m01,m02,m10,m11,m12]) ─────
  function identityMatrix() {
    const m = new Float64Array(6);
    m[0] = m[4] = 1;
    return m;
  }

  function multiplyMatrix(a, b) {
    const m = new Float64Array(6);
    m[0] = a[0] * b[0] + a[1] * b[3];
    m[1] = a[0] * b[1] + a[1] * b[4];
    m[2] = a[0] * b[2] + a[1] * b[5] + a[2];
    m[3] = a[3] * b[0] + a[4] * b[3];
    m[4] = a[3] * b[1] + a[4] * b[4];
    m[5] = a[3] * b[2] + a[4] * b[5] + a[5];
    return m;
  }

  // multiply into existing `out` to avoid allocation in hot path
  function multiplyMatrixInto(out, a, b) {
    const a0 = a[0],
      a1 = a[1],
      a2 = a[2],
      a3 = a[3],
      a4 = a[4],
      a5 = a[5];
    const b0 = b[0],
      b1 = b[1],
      b2 = b[2],
      b3 = b[3],
      b4 = b[4],
      b5 = b[5];
    out[0] = a0 * b0 + a1 * b3;
    out[1] = a0 * b1 + a1 * b4;
    out[2] = a0 * b2 + a1 * b5 + a2;
    out[3] = a3 * b0 + a4 * b3;
    out[4] = a3 * b1 + a4 * b4;
    out[5] = a3 * b2 + a4 * b5 + a5;
  }

  function translationMatrix(x, y) {
    const m = new Float64Array(6);
    m[0] = 1;
    m[4] = 1;
    m[2] = x;
    m[5] = y;
    return m;
  }

  function rotationMatrix(deg) {
    const rad = (deg * Math.PI) / 180;
    const c = Math.cos(rad),
      s = Math.sin(rad);
    const m = new Float64Array(6);
    m[0] = c;
    m[1] = -s;
    m[3] = s;
    m[4] = c;
    return m;
  }

  function scaleMatrix(sx, sy) {
    const m = new Float64Array(6);
    m[0] = sx;
    m[4] = sy;
    return m;
  }

  function composeMatrix(t) {
    // t: { x, y, scaleX, scaleY, rotation }
    let m = translationMatrix(safeNum(t.x), safeNum(t.y));
    if (t.rotation) m = multiplyMatrix(m, rotationMatrix(t.rotation));
    if (t.scaleX !== 1 || t.scaleY !== 1)
      m = multiplyMatrix(
        m,
        scaleMatrix(safeNum(t.scaleX, 1), safeNum(t.scaleY, 1)),
      );
    return m;
  }

  function transformPoint(m, x, y) {
    return {
      x: r2(m[0] * x + m[1] * y + m[2]),
      y: r2(m[3] * x + m[4] * y + m[5]),
    };
  }

  function transformRect(m, rect) {
    if (!rect) return null;
    const { x, y, width: w, height: h } = rect;
    const corners = [
      transformPoint(m, x, y),
      transformPoint(m, x + w, y),
      transformPoint(m, x + w, y + h),
      transformPoint(m, x, y + h),
    ];
    const xs = corners.map((p) => p.x),
      ys = corners.map((p) => p.y);
    const minX = Math.min(...xs),
      minY = Math.min(...ys);
    return {
      x: r2(minX),
      y: r2(minY),
      width: r2(Math.max(Math.max(...xs) - minX, 0.01)),
      height: r2(Math.max(Math.max(...ys) - minY, 0.01)),
    };
  }

  // ─── Scene IDs ────────────────────────────────────────────────────────────
  const documentSceneId = (pageId, srcId) =>
    `scene:${pageId}:document:${srcId}`;
  const overlaySceneId = (pageId, seg, srcId) =>
    `scene:${pageId}:${seg}:${srcId}`;
  const pageRootId = (pageId) => `scene:${pageId}:page-root`;
  const layerRootId = (pageId, layer) => `scene:${pageId}:${layer}-root`;

  // ─── Bounds helpers ───────────────────────────────────────────────────────
  function pathBoundsForPoints(points) {
    if (!points || !points.length) return null;
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    for (const p of points) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    return normalizeRect({
      x: minX,
      y: minY,
      width: maxX - minX,
      height: maxY - minY,
    });
  }

  function boundsForOverlayItem(item) {
    if (!item) return null;
    switch (item.type) {
      case "line":
      case "arrow":
        return pathBoundsForPoints([
          { x: item.x1, y: item.y1 },
          { x: item.x2, y: item.y2 },
        ]);
      case "pen":
        return pathBoundsForPoints(item.points);
      default:
        return normalizeRect(item.bounds ?? item);
    }
  }

  function boundsForComment(comment) {
    if (!comment) return null;
    return normalizeRect({
      x: safeNum(comment.x) - 10,
      y: safeNum(comment.y) - 10,
      width: 20,
      height: 20,
    });
  }

  // ─── Node classification ──────────────────────────────────────────────────
  function sceneKindForDocumentNode(node, helpers) {
    if (!node) return "NODE";
    if (node.type === "CONNECTOR") return "CONNECTOR";
    if (FRAME_TYPES.has(node.type)) return "FRAME";
    if (GROUP_TYPES.has(node.type)) return "GROUP";
    if (node.type === "TEXT") return "TEXT";
    if (node.type === "VECTOR" || helpers?.isVectorNode?.(node))
      return "VECTOR";
    if (node.type === "RECTANGLE" || node.type === "ELLIPSE") return "IMAGE";
    return "NODE";
  }

  function renderClassForDocumentNode(node, helpers) {
    const kind = sceneKindForDocumentNode(node, helpers);
    if (kind === "CONNECTOR") return "connector";
    if (kind === "TEXT") return "text";
    if (kind === "VECTOR") return "vector";
    return "paintedBox";
  }

  function constraintsForSourceNode(node) {
    return {
      horizontal: node.constraints?.horizontal ?? "LEFT",
      vertical: node.constraints?.vertical ?? "TOP",
      layoutAlign: node.layoutAlign ?? "INHERIT",
      layoutGrow: node.layoutGrow ?? 0,
      layoutPositioning: node.layoutPositioning ?? "AUTO",
    };
  }

  function layoutForSourceNode(node) {
    return {
      mode: node.layoutMode ?? "NONE",
      primaryAxisAlignItems: node.primaryAxisAlignItems ?? "MIN",
      counterAxisAlignItems: node.counterAxisAlignItems ?? "MIN",
      primaryAxisSizingMode: node.primaryAxisSizingMode ?? "AUTO",
      counterAxisSizingMode: node.counterAxisSizingMode ?? "AUTO",
      wrap: node.layoutWrap ?? "NO_WRAP",
      paddingTop: safeNum(node.paddingTop),
      paddingRight: safeNum(node.paddingRight),
      paddingBottom: safeNum(node.paddingBottom),
      paddingLeft: safeNum(node.paddingLeft),
      itemSpacing: safeNum(node.itemSpacing),
    };
  }

  // ─── SceneGraphNode ───────────────────────────────────────────────────────
  class SceneGraphNode {
    constructor(id, pageId, layer) {
      this.id = id;
      this.pageId = pageId;
      this.layer = layer;
      this.parentId = null;
      this.childIds = [];
      this.role = "node";
      this.kind = "NODE";
      this.renderClass = "paintedBox";

      // geometry
      this.localBounds = null; // bounds in parent space
      this.worldBounds = null; // bounds in page space
      this.clipBounds = null; // intersection with ancestor clips
      this.localMatrix = identityMatrix();
      this.worldMatrix = identityMatrix();

      // style / layout
      this.constraints = null;
      this.layout = null;
      this.opacity = 1;
      this.visible = true;
      this.locked = false;

      // dirty tracking — bit flags
      // bit 0: geometry dirty  bit 1: style dirty
      this._dirty = 0b11;
    }

    markDirty(flags = 0b11) {
      this._dirty |= flags;
    }
    isDirty(flags = 0b11) {
      return (this._dirty & flags) !== 0;
    }
    clearDirty() {
      this._dirty = 0;
    }
  }

  // ─── SceneGraph store ─────────────────────────────────────────────────────
  function createSceneGraph(helpers = {}) {
    // nodes: Map<id, SceneGraphNode>
    const nodes = new Map();
    // dirty set — ids that need recompute
    const dirtySet = new Set();

    function getOrCreate(id, pageId, layer) {
      let node = nodes.get(id);
      if (!node) {
        node = new SceneGraphNode(id, pageId, layer);
        nodes.set(id, node);
      }
      return node;
    }

    function markDirtyUpward(node) {
      // propagate dirty to hug-content ancestors
      let cur = node;
      while (cur) {
        if (dirtySet.has(cur.id)) break; // already queued — chain already propagated
        dirtySet.add(cur.id);
        cur.markDirty();
        const parent = cur.parentId ? nodes.get(cur.parentId) : null;
        // only continue upward if parent is hug-sizing
        if (parent && parent.layout?.primaryAxisSizingMode === "AUTO")
          cur = parent;
        else break;
      }
    }

    // ── insert / update a document node ──
    function upsertDocumentNode(sourceNode, pageId, layer = "document") {
      const id = documentSceneId(pageId, sourceNode.id);
      const node = getOrCreate(id, pageId, layer);

      node.kind = sceneKindForDocumentNode(sourceNode, helpers);
      node.renderClass = renderClassForDocumentNode(sourceNode, helpers);
      node.constraints = constraintsForSourceNode(sourceNode);
      node.layout = layoutForSourceNode(sourceNode);
      node.opacity = safeNum(sourceNode.opacity, 1);
      node.visible = sourceNode.visible !== false;
      node.locked = sourceNode.locked === true;

      const raw = sourceNode.absoluteBoundingBox ?? sourceNode.bounds;
      node.localBounds = normalizeRect(raw);

      markDirtyUpward(node);
      return node;
    }

    // ── link parent ↔ children ──
    function setParent(nodeId, parentId) {
      const node = nodes.get(nodeId);
      const parent = nodes.get(parentId);
      if (!node || !parent) return;
      node.parentId = parentId;
      if (!parent.childIds.includes(nodeId)) parent.childIds.push(nodeId);
      markDirtyUpward(node);
    }

    // ─── Recompute world matrices & bounds (iterative, no recursion) ───────
    function recomputeDirty() {
      if (!dirtySet.size) return;

      // topological order: BFS from roots, emit children after parents
      // We only process nodes in dirtySet but need correct parent-first order.
      // Build a post-order array via explicit stack.
      const ordered = [];
      const visited = new Set();

      function visit(id) {
        const stack = [id];
        while (stack.length) {
          const cur = stack[stack.length - 1];
          if (visited.has(cur)) {
            stack.pop();
            continue;
          }
          const node = nodes.get(cur);
          if (!node) {
            visited.add(cur);
            stack.pop();
            continue;
          }
          // ensure parent is processed first
          if (node.parentId && !visited.has(node.parentId)) {
            stack.push(node.parentId);
            continue;
          }
          visited.add(cur);
          stack.pop();
          ordered.push(cur);
        }
      }

      for (const id of dirtySet) visit(id);

      for (const id of ordered) {
        const node = nodes.get(id);
        if (!node) continue;

        const parent = node.parentId ? nodes.get(node.parentId) : null;
        const parentMatrix = parent ? parent.worldMatrix : identityMatrix();

        // local transform from localBounds origin
        const lx = node.localBounds?.x ?? 0;
        const ly = node.localBounds?.y ?? 0;
        node.localMatrix = translationMatrix(lx, ly);

        // worldMatrix = parentWorld * localMatrix
        const wm = new Float64Array(6);
        multiplyMatrixInto(wm, parentMatrix, node.localMatrix);
        node.worldMatrix = wm;

        // world bounds
        if (node.localBounds) {
          const wb = {
            x: r2(wm[2]),
            y: r2(wm[5]),
            width: node.localBounds.width,
            height: node.localBounds.height,
          };
          // apply scale from matrix
          wb.width = r2(Math.max(wb.width * Math.abs(wm[0]), 0.01));
          wb.height = r2(Math.max(wb.height * Math.abs(wm[4]), 0.01));
          node.worldBounds = wb; // clip against parent clipBounds
          node.clipBounds = parent?.clipBounds
            ? intersectRects(wb, parent.clipBounds)
            : wb;
        }

        node.clearDirty();
      }

      dirtySet.clear();
    }

    // ─── Hit-test (point in page space) ───────────────────────────────────
    function hitTest(pageId, px, py, layer = "document") {
      recomputeDirty();
      const results = [];
      for (const node of nodes.values()) {
        if (node.pageId !== pageId || node.layer !== layer) continue;
        if (!node.visible || !node.clipBounds) continue;
        const { x, y, width, height } = node.clipBounds;
        if (px >= x && px <= x + width && py >= y && py <= y + height)
          results.push(node);
      }
      // front-most last (deepest in tree = highest index in childIds)
      results.sort((a, b) => {
        const da = depthOf(a),
          db = depthOf(b);
        return da !== db ? db - da : 0;
      });
      return results;
    }

    function depthOf(node) {
      let d = 0,
        cur = node;
      while (cur.parentId) {
        cur = nodes.get(cur.parentId);
        d++;
      }
      return d;
    }

    // ─── Render commands ──────────────────────────────────────────────────
    function collectRenderCommands(pageId, layer = "document") {
      recomputeDirty();
      const cmds = [];
      // collect in tree order via root
      const rootId = layerRootId(pageId, layer);
      const root = nodes.get(rootId);
      if (!root) return cmds;

      const stack = [root];
      while (stack.length) {
        const node = stack.pop();
        if (!node.visible || !node.worldBounds) continue;
        cmds.push({
          type: node.renderClass,
          id: node.id,
          x: node.worldBounds.x,
          y: node.worldBounds.y,
          w: node.worldBounds.width,
          h: node.worldBounds.height,
          opacity: node.opacity,
          clipBounds: node.clipBounds,
        });
        // push children in reverse so first child is processed first
        for (let i = node.childIds.length - 1; i >= 0; i--) {
          const child = nodes.get(node.childIds[i]);
          if (child) stack.push(child);
        }
      }
      return cmds;
    }

    // ─── Public API ───────────────────────────────────────────────────────
    return {
      nodes,
      upsertDocumentNode,
      setParent,
      recomputeDirty,
      hitTest,
      collectRenderCommands,
      // id helpers re-exported for convenience
      documentSceneId,
      overlaySceneId,
      pageRootId,
      layerRootId,
    };
  }

  // Compatibility store consumed by viewer-app.js. The older graph factory
  // above remains public for isolated callers, while this owner projects one
  // immutable page view per sync so hit testing and zoom queries cannot observe
  // a partially-updated scene.
  function createStore(helpers = {}) {
    let currentView = null;

    function syncPage(payload = {}) {
      const page = payload.page || null;
      const pageId = page?.id || '';
      const documentNodes = Array.isArray(payload.documentNodes) ? payload.documentNodes.filter(Boolean) : [];
      const precomputedSceneNodeBySourceId = new Map(
        (Array.isArray(payload.documentSceneNodes) ? payload.documentSceneNodes : [])
          .filter((entry) => entry?.sourceId)
          .map((entry) => [entry.sourceId, entry]),
      );
      const loadingAuditMark = typeof global.FigmaViewerLoadingAuditMark === "function"
        ? global.FigmaViewerLoadingAuditMark
        : null;
      let auditedBoundsDuration = 0;
      let auditedAncestorDuration = 0;
      let auditedPublishDuration = 0;
      loadingAuditMark?.("sceneGraphSourceIndexStartedAt");
      const sourceById = new Map();
      documentNodes.forEach((source) => {
        sourceById.set(source.id, source);
        const ownerKey = source.sourceOwner === 'local'
          ? (source.sceneKey || `local:${source.sourceLocalObjectId || source.id}`)
          : `document:${source.id}`;
        sourceById.set(ownerKey, source);
      });
      loadingAuditMark?.("sceneGraphSourceIndexReturnedAt");
      const sceneNodes = [];
      const sceneNodeBySourceId = new Map();

      documentNodes.forEach((source, paintIndex) => {
        let auditPhaseStartedAt = loadingAuditMark ? performance.now() : 0;
        const precomputedSceneNode = precomputedSceneNodeBySourceId.get(source.id) || null;
        let effectivelyVisible = source.visible !== false;
        let effectivelyLocked = source.locked === true;
        let visibleWorldBounds = normalizeRect(
          precomputedSceneNode?.sceneGraphVisibleWorldBounds ||
            helpers.visibleRectFromSource?.(source) ||
            helpers.clipRectFromSource?.(source) ||
            source.absoluteBoundingBox ||
            source.bounds ||
            source,
        );
        const worldBounds = normalizeRect(
          precomputedSceneNode?.sceneGraphWorldBounds ||
            helpers.clipRectFromSource?.(source) ||
            source.absoluteBoundingBox ||
            source.bounds ||
            source,
        ) || visibleWorldBounds;
        if (loadingAuditMark) {
          const auditPhaseReturnedAt = performance.now();
          auditedBoundsDuration += auditPhaseReturnedAt - auditPhaseStartedAt;
          auditPhaseStartedAt = auditPhaseReturnedAt;
        }
        let ancestorId = source.parentSceneKey || source.parentId || '';
        const visited = new Set();
        while (ancestorId && !visited.has(ancestorId)) {
          visited.add(ancestorId);
          const ancestor = sourceById.get(ancestorId);
          if (!ancestor) break;
          effectivelyVisible = effectivelyVisible && ancestor.visible !== false;
          effectivelyLocked = effectivelyLocked || ancestor.locked === true;
          if (
            !precomputedSceneNode?.sceneGraphVisibleWorldBounds
            && ancestor.clipsContent === true
            && visibleWorldBounds
          ) {
            const ancestorClip = normalizeRect(
              helpers.clipRectFromSource?.(ancestor) ||
              ancestor.absoluteBoundingBox ||
              ancestor.bounds ||
              ancestor,
            );
            visibleWorldBounds = intersectRects(visibleWorldBounds, ancestorClip);
          }
          ancestorId = ancestor.parentSceneKey || ancestor.parentId || '';
        }
        if (loadingAuditMark) {
          const auditPhaseReturnedAt = performance.now();
          auditedAncestorDuration += auditPhaseReturnedAt - auditPhaseStartedAt;
          auditPhaseStartedAt = auditPhaseReturnedAt;
        }
        const sceneNode = {
          id: documentSceneId(pageId, source.id),
          pageId,
          sourceId: source.id,
          source,
          sourceNode: source,
          sourceOwner: source.sourceOwner || 'document',
          sourceLocalObjectId: source.sourceLocalObjectId || null,
          parentSourceId: source.parentId || null,
          paintIndex,
          renderClass: helpers.renderClassForSource?.(source) || renderClassForDocumentNode(source, helpers),
          worldBounds,
          visibleWorldBounds,
          visible: effectivelyVisible,
          locked: effectivelyLocked,
        };
        sceneNodes.push(sceneNode);
        sceneNodeBySourceId.set(source.id, sceneNode);
        if (loadingAuditMark) {
          auditedPublishDuration += performance.now() - auditPhaseStartedAt;
        }
      });
      loadingAuditMark?.("sceneGraphBoundsDuration", auditedBoundsDuration);
      loadingAuditMark?.("sceneGraphAncestorDuration", auditedAncestorDuration);
      loadingAuditMark?.("sceneGraphPublishDuration", auditedPublishDuration);

      currentView = {
        pageId,
        page,
        pageBounds: normalizeRect(payload.pageBounds),
        sceneNodes,
        documentNodeForSourceId(sourceId) {
          return sceneNodeBySourceId.get(sourceId) || null;
        },
        hitTestDocumentPoint(x, y) {
          for (let index = sceneNodes.length - 1; index >= 0; index -= 1) {
            const node = sceneNodes[index];
            const bounds = node.visibleWorldBounds;
            if (!node.visible || !bounds) continue;
            if (x >= bounds.x && x <= bounds.x + bounds.width && y >= bounds.y && y <= bounds.y + bounds.height) {
              return node;
            }
          }
          return null;
        },
        frameLabelEntries() {
          return sceneNodes.filter((node) => (
            node.visible &&
            node.visibleWorldBounds &&
            FRAME_TYPES.has(String(node.source?.type || '').toUpperCase())
          ));
        },
        summary() {
          return {
            pageId,
            documentNodeCount: sceneNodes.length,
            visibleDocumentNodeCount: sceneNodes.filter((node) => node.visible && node.visibleWorldBounds).length,
            frameLabelCount: sceneNodes.filter((node) => (
              node.visible && node.visibleWorldBounds && FRAME_TYPES.has(String(node.source?.type || '').toUpperCase())
            )).length,
          };
        },
      };
      return currentView;
    }

    function patchDocumentNodes(payload = {}) {
      const pageId = String(payload.pageId || '');
      const entries = Array.isArray(payload.entries) ? payload.entries : [];
      if (!currentView || !pageId || currentView.pageId !== pageId || !entries.length) {
        return null;
      }
      const resolved = [];
      for (const entry of entries) {
        const source = entry?.source || null;
        const precomputed = entry?.sceneNode || null;
        const target = source?.id
          ? currentView.documentNodeForSourceId(source.id)
          : null;
        if (!source || !target || !precomputed) {
          return null;
        }
        resolved.push({ source, precomputed, target });
      }
      for (const { source, precomputed, target } of resolved) {
        const ancestorHidden = target.visible === false && target.source?.visible !== false;
        const ancestorLocked = target.locked === true && target.source?.locked !== true;
        target.source = source;
        target.sourceNode = source;
        target.renderClass = helpers.renderClassForSource?.(source)
          || renderClassForDocumentNode(source, helpers);
        target.worldBounds = normalizeRect(
          precomputed.sceneGraphWorldBounds
            || precomputed.worldBounds
            || helpers.clipRectFromSource?.(source)
            || source.absoluteBoundingBox
            || source.bounds
            || source,
        );
        target.visibleWorldBounds = normalizeRect(
          precomputed.sceneGraphVisibleWorldBounds
            || precomputed.visibleWorldBounds
            || helpers.visibleRectFromSource?.(source)
            || target.worldBounds,
        );
        target.visible = source.visible !== false && !ancestorHidden;
        target.locked = source.locked === true || ancestorLocked;
      }
      return currentView;
    }

    return {
      syncPage,
      patchDocumentNodes,
      currentView() {
        return currentView;
      },
    };
  }

  // ─── Export ───────────────────────────────────────────────────────────────
  global.FigmaViewerSceneGraph = { createSceneGraph, createStore };
})(typeof window !== "undefined" ? window : globalThis);
