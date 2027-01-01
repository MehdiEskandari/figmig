import { paintColorVariableId } from '../data/paint-variable-bindings.js';

export function createSelectionColorsSectionRenderer(context) {
  const {
    childrenById,
    nodeById,
    designShowsSelectionUtilitySections,
    isComponentSetDesignSelection,
    normalizePaintList,
    styleNameForRef,
    paintDisplayColor,
    rgbaParts,
    colorRelativeLuminance,
    resolveSelectionColorNode = (node) => node,
  } = context;

  function designSelectionColorEntryLabel(node, collection) {
    const nodeType = String(node?.type || '').toUpperCase();
    if (nodeType === 'TEXT' && collection === 'fills') {
      return 'Text fill';
    }
    if (collection === 'strokes') {
      return 'Border stroke';
    }
    if (nodeType === 'FRAME' || nodeType === 'GROUP' || nodeType === 'SYMBOL' || nodeType === 'INSTANCE') {
      return 'Background fill';
    }
    return 'Fill';
  }

  function colorVariableLabel(variableId) {
    return String(nodeById.get(variableId)?.name || '').trim();
  }

  function styleRefIdentity(styleRef) {
    return String(
      styleRef?.assetId
      || styleRef?.nodeId
      || styleRef?.id
      || styleRef
      || '',
    ).trim();
  }

  function selectionColorStyleNode(styleRef) {
    const styleId = String(styleRef?.nodeId || styleRef?.id || '').trim();
    return styleId ? nodeById.get(styleId) || null : null;
  }

  function selectionColorStyleLabel(styleRef) {
    return String(
      styleNameForRef(styleRef)
      || selectionColorStyleNode(styleRef)?.name
      || '',
    ).trim();
  }

  const selectionColorPaintTypes = new Set([
    'SOLID',
    'GRADIENT_LINEAR',
    'GRADIENT_RADIAL',
    'GRADIENT_ANGULAR',
    'GRADIENT_DIAMOND',
  ]);

  function isSelectionColorPaint(paint) {
    return selectionColorPaintTypes.has(String(paint?.type || 'SOLID').toUpperCase());
  }

  function paintOpacity(paint) {
    const value = Number(paint?.opacity);
    return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1;
  }

  function selectionColorPaintDisplayColor(paint) {
    const color = paintDisplayColor(paint, 'rgba(255,255,255,1)');
    const parts = rgbaParts(color, 'rgba(255,255,255,1)');
    const alpha = Math.max(0, Math.min(1, parts.a * paintOpacity(paint)));
    if (Math.abs(alpha - parts.a) < 0.000001) {
      return color;
    }
    return `rgba(${parts.r}, ${parts.g}, ${parts.b}, ${Number(alpha.toFixed(4))})`;
  }

  function stablePaintSignature(paint) {
    const type = String(paint?.type || 'SOLID').toUpperCase();
    const color = selectionColorPaintDisplayColor(paint);
    const blendMode = String(paint?.blendMode || 'NORMAL').toUpperCase();
    if (type === 'SOLID') {
      const parts = rgbaParts(color, 'rgba(255,255,255,1)');
      return `${type}__${parts.r},${parts.g},${parts.b},${Number(parts.a.toFixed(6))}__${blendMode}`;
    }
    const stops = (paint?.stops || paint?.gradientStops || []).map((stop) => ({
      position: Number.isFinite(Number(stop?.position))
        ? Number(Number(stop.position).toFixed(6))
        : 0,
      color: String(stop?.color || ''),
    }));
    return [
      type,
      JSON.stringify(stops),
      JSON.stringify(paint?.transform || paint?.gradientTransform || null),
      paintOpacity(paint),
      blendMode,
    ].join('__');
  }

  function selectionColorSwatchBackground(paint, color) {
    const type = String(paint?.type || 'SOLID').toUpperCase();
    const stops = (paint?.stops || paint?.gradientStops || [])
      .map((stop) => `${String(stop?.color || color)} ${Math.round(Number(stop?.position || 0) * 100)}%`)
      .join(', ');
    if (!stops) {
      return color;
    }
    if (type === 'GRADIENT_RADIAL' || type === 'GRADIENT_DIAMOND') {
      return `radial-gradient(circle, ${stops})`;
    }
    if (type === 'GRADIENT_ANGULAR') {
      return `conic-gradient(${stops})`;
    }
    return type === 'GRADIENT_LINEAR' ? `linear-gradient(90deg, ${stops})` : color;
  }

  function selectionColorIdentity(entry) {
    if (entry.variableId) {
      return `variable__${entry.variableId}`;
    }
    if (entry.styleId) {
      return `style__${entry.styleId}`;
    }
    if (entry.paintSignature) {
      return `paint__${entry.paintSignature}`;
    }
    return `paint__${entry.label}__${entry.color}__${entry.collection}`;
  }

  function selectionColorVariableScopeRank(entry) {
    if (!entry?.variableId) {
      return Number.POSITIVE_INFINITY;
    }
    const scopes = Array.isArray(nodeById.get(entry.variableId)?.variableScopes)
      ? nodeById.get(entry.variableId).variableScopes
      : [];
    if (!scopes.length) {
      return 0;
    }
    const scopeRanks = {
      TEXT_FILL: 1,
      STROKE: 2,
      FRAME_FILL: 3,
      SHAPE_FILL: 4,
    };
    return Math.min(...scopes.map((scope) => scopeRanks[String(scope || '').toUpperCase()] ?? 5));
  }

  function selectionColorSaturation(color) {
    const parts = rgbaParts(color, 'rgba(255,255,255,1)');
    const channels = [parts.r, parts.g, parts.b].map((channel) => channel / 255);
    const max = Math.max(...channels);
    const min = Math.min(...channels);
    const lightness = (max + min) / 2;
    if (max === min) {
      return 0;
    }
    return (max - min) / (1 - Math.abs((2 * lightness) - 1));
  }

  function orderMixedSelectionColorEntries(entries) {
    return entries
      .map((entry, index) => ({ entry, index }))
      .sort((left, right) => {
        const leftVariable = left.entry.variableId ? 1 : 0;
        const rightVariable = right.entry.variableId ? 1 : 0;
        if (leftVariable !== rightVariable) {
          return rightVariable - leftVariable;
        }
        if (leftVariable) {
          const saturationDelta = selectionColorSaturation(right.entry.color)
            - selectionColorSaturation(left.entry.color);
          if (Math.abs(saturationDelta) > 0.000001) {
            return saturationDelta;
          }
          const variableIdOrder = right.entry.variableId.localeCompare(left.entry.variableId);
          if (variableIdOrder) {
            return variableIdOrder;
          }
        }
        return left.index - right.index;
      })
      .map(({ entry }) => entry);
  }

  function designSelectionColorEntries(node, observe = null) {
    if (!node?.id) {
      return [];
    }
    const entries = [];
    const entriesByIdentity = new Map();
    const visited = new Set();
    const pending = [];
    let incompleteScope = false;
    function pushPaintEntries(candidate, options = {}) {
      if (!candidate || candidate.visible === false) {
        return;
      }
      const resolvedCandidate = resolveSelectionColorNode(candidate) || candidate;
      for (const [collection, styleRef] of [['fills', resolvedCandidate.fillStyleRef], ['strokes', resolvedCandidate.strokeStyleRef]]) {
        const styleNode = selectionColorStyleNode(styleRef);
        const authoredPaints = normalizePaintList(resolvedCandidate[collection] || []);
        const paints = authoredPaints.length
          ? authoredPaints
          : normalizePaintList(styleNode?.fills || []);
        if (!paints.length) {
          continue;
        }
        const styleLabel = selectionColorStyleLabel(styleRef);
        const styleId = styleLabel || styleNode?.styleType
          ? styleRefIdentity(styleRef)
          : '';
        for (const [paintIndex, paint] of paints.entries()) {
          if (!paint || paint.visible === false || !isSelectionColorPaint(paint)) {
            continue;
          }
          const color = selectionColorPaintDisplayColor(paint);
          // A collection style owns its entire stack, including variable-backed
          // paints. Its internals must not escape as independently editable rows.
          const variableId = styleId ? '' : paintColorVariableId(paint);
          const label = colorVariableLabel(variableId)
            || styleLabel
            || designSelectionColorEntryLabel(candidate, collection);
          const paintType = String(paint?.type || 'SOLID').toUpperCase();
          const paintSignature = stablePaintSignature(paint);
          const key = selectionColorIdentity({
            label,
            color,
            variableId,
            styleId,
            paintSignature,
            collection,
          });
          const sourceUsageNodeId = String(
            candidate.sourceNodeId
            || candidate.id
            || `${collection}:${paintIndex}`,
          );
          const usageNodeId = `${options.owner || 'document'}:${String(candidate.type || '').toUpperCase() === 'SYMBOL'
            ? `symbol:${sourceUsageNodeId}`
            : String(candidate.id || sourceUsageNodeId)}`;
          const usage = {
            owner: options.owner || 'document',
            nodeId: options.localSourceId || candidate.id,
            collection,
            paintIndex,
            virtual: options.instanceMaster === true,
            sourceNodeId: candidate.sourceNodeId || candidate.id,
            originInstanceId: candidate.originInstanceId || '',
          };
          const usageKey = JSON.stringify([usage.owner, usage.nodeId, collection, paintIndex]);
          const existing = entriesByIdentity.get(key);
          if (existing) {
            if (!existing.usageKeys.has(usageKey)) {
              existing.usageKeys.add(usageKey);
              existing.usages.push({ ...usage, key: usageKey });
            }
            if (options.instanceMasterRoot !== true) {
              existing.occurrenceCount += 1;
            }
            if (!existing.usageNodeIds.has(usageNodeId)) {
              existing.usageNodeIds.add(usageNodeId);
              existing.usageCount = existing.usageNodeIds.size;
            }
            existing.rootPaint ||= options.rootPaint === true;
            continue;
          }
          const entry = {
            key,
            paint,
            usages: [{ ...usage, key: usageKey }],
            usageKeys: new Set([usageKey]),
            label,
            color,
            variableId,
            styleId,
            styleRef,
            paintType,
            paintSignature,
            swatchBackground: selectionColorSwatchBackground(paint, color),
            opacity: paintOpacity(paint),
            blendMode: String(paint?.blendMode || 'NORMAL').toUpperCase(),
            collection,
            paintIndex,
            rootPaint: options.rootPaint === true,
            usageCount: 1,
            occurrenceCount: 1,
            usageNodeIds: new Set([usageNodeId]),
            firstIndex: entries.length,
          };
          entriesByIdentity.set(key, entry);
          entries.push(entry);
        }
      }
    }
    function styleNodeId(styleRef) {
      return String(styleRef?.nodeId || styleRef?.id || styleRef || '').trim();
    }
    function instanceOverrideForSourceNode(instance, sourceNodeId) {
      return (instance?.instanceOverrides || []).find((entry) => (
        String(entry?.pathKey || '').split('/').at(-1) === sourceNodeId
        || entry?.path?.at?.(-1) === sourceNodeId
      )) || null;
    }

    function effectiveInstanceMasterNode(instances, masterNode) {
      const outerInstance = instances[0] || null;
      let effective = {
        ...masterNode,
        id: `selection-color:${outerInstance?.originInstanceId || outerInstance?.id || 'instance'}:${masterNode.id}`,
        originInstanceId: outerInstance?.originInstanceId || outerInstance?.id || '',
        sourceNodeId: masterNode.id,
      };
      for (const instance of instances.slice().reverse()) {
        const override = instanceOverrideForSourceNode(instance, masterNode.id);
        if (!override) {
          continue;
        }
        const fillStyle = nodeById.get(styleNodeId(override.fillStyleRef));
        const strokeStyle = nodeById.get(styleNodeId(override.strokeStyleRef));
        effective = {
          ...effective,
          visible: typeof override.visible === 'boolean' ? override.visible : effective.visible,
          fills: Array.isArray(override.fills)
            ? override.fills
            : Array.isArray(fillStyle?.fills) ? fillStyle.fills : effective.fills,
          strokes: Array.isArray(override.strokes)
            ? override.strokes
            : Array.isArray(strokeStyle?.fills) ? strokeStyle.fills : effective.strokes,
          fillStyleRef: override.fillStyleRef || effective.fillStyleRef,
          strokeStyleRef: override.strokeStyleRef || effective.strokeStyleRef,
          symbolId: override.overriddenSymbolId || effective.symbolId,
        };
      }
      return effective;
    }

    function instanceDerivedVisuallyMaterializes(instance, sourceNodeId) {
      return (instance?.instanceDerived || []).some((entry) => {
        const matchesSource = String(entry?.pathKey || '').split('/').at(-1) === sourceNodeId
          || entry?.path?.at?.(-1) === sourceNodeId;
        if (!matchesSource) {
          return false;
        }
        return ['vectorPaths', 'strokeVectorPaths', 'fills', 'strokes'].some((field) => (
          Array.isArray(entry?.[field]) && entry[field].length > 0
        ));
      });
    }

    function booleanNodeOwnsPaint(nodeToInspect) {
      if (String(nodeToInspect?.type || '').toUpperCase() !== 'BOOLEAN_OPERATION') {
        return false;
      }
      return (
        (Array.isArray(nodeToInspect?.vectorPaths) && nodeToInspect.vectorPaths.length > 0)
        || ['fills', 'strokes'].some((collection) => (
          normalizePaintList(nodeToInspect?.[collection] || [])
            .some((paint) => paint?.visible !== false && isSelectionColorPaint(paint))
        ))
      );
    }

    function visitSelectionColorNode(sourceNodeId, instances = [], activeSymbols = new Set(), options = {}) {
      const sourceNode = options.rootNode || nodeById.get(sourceNodeId);
      const visitKey = JSON.stringify([options.owner || 'document', instances.map((instance) => instance.id), sourceNodeId]);
      if (visited.has(visitKey) || visited.size >= 100000) return;
      visited.add(visitKey);
      if (!sourceNode) {
        return;
      }
      // Optional native-only dependency observation includes unpainted/hidden
      // nodes too. A displayed group must not adopt an unseen descendant edit
      // at its first intent. This port does not change traversal or grouping.
      observe?.(options.owner || 'document', options.localSourceId || sourceNodeId, sourceNode, childrenById.get(sourceNode.id) || []);
      const effectiveNode = instances.length
        ? effectiveInstanceMasterNode(instances, sourceNode)
        : sourceNode;
      const derivedVisible = instances.some((instance) => (
        instanceDerivedVisuallyMaterializes(instance, sourceNode.id)
      ));
      if (effectiveNode.visible === false && !derivedVisible) {
        return;
      }
      const materializedNode = derivedVisible && effectiveNode.visible === false
        ? { ...effectiveNode, visible: true }
        : effectiveNode;
      pushPaintEntries(materializedNode, { ...options, instanceMaster: instances.length > 0 });
      if (
        String(materializedNode.type || '').toUpperCase() === 'INSTANCE'
        && materializedNode.symbolId
        && !activeSymbols.has(materializedNode.symbolId)
      ) {
        const nextActiveSymbols = new Set(activeSymbols);
        nextActiveSymbols.add(materializedNode.symbolId);
        pending.push([
          materializedNode.symbolId,
          [...instances, materializedNode],
          nextActiveSymbols,
          { instanceMasterRoot: true, owner: options.owner },
        ]);
      }
      if (options.owner !== 'local' && !booleanNodeOwnsPaint(materializedNode)) {
        const childIds = childrenById.get(sourceNode.id) || [];
        if (childIds.length > Math.max(0, 100000 - pending.length)) incompleteScope = true;
        for (let index = childIds.length - 1; index >= 0 && pending.length < 100000; index -= 1) {
          pending.push([childIds[index], instances, activeSymbols, { owner: options.owner }]);
        }
      }
    }

    const selectionEntries = node.__mixedSelection === true
      ? (node.__mixedSelectionEntries || [])
      : [{ record: node }];
    if (selectionEntries.length > 100000) incompleteScope = true;
    for (const selectionEntry of selectionEntries.slice(0, 100000).reverse()) {
      const owner = selectionEntry.owner === 'local' ? 'local' : 'document';
      const root = owner === 'local'
        ? (selectionEntry.inspectorNode || selectionEntry.record || selectionEntry)
        : (selectionEntry.record || selectionEntry.inspectorNode || selectionEntry.node || selectionEntry);
      if (!root?.id) continue;
      pending.push([root.id, [], new Set(), {
        rootPaint: true,
        rootNode: root,
        owner,
        localSourceId: owner === 'local' ? (selectionEntry.sourceId || root.id) : '',
      }]);
    }
    while (pending.length && visited.size < 100000) {
      visitSelectionColorNode(...pending.pop());
    }
    // A bounded preview is not a complete editing scope. Never let a palette
    // input update only the visited subset of an over-budget selection.
    if (incompleteScope || pending.length) entries.forEach((entry) => { entry.incompleteScope = true; });
    if (node.__mixedSelection === true) {
      const ordered = orderMixedSelectionColorEntries(entries);
      if (node.__mixedTextSelection === true) return ordered.reverse();
      if (isComponentSetDesignSelection(node)) return ordered;
      // Binding one ordinary palette row must not reorder its unbound peers
      // back into layer-tree order. Bound rows precede the ordinary colors.
      return [...ordered.filter((entry) => entry.variableId || entry.styleId), ...ordered.filter((entry) => !entry.variableId && !entry.styleId).sort((left, right) => right.usageCount - left.usageCount
        || solidColorToken(left.color).localeCompare(solidColorToken(right.color))
        || left.opacity - right.opacity || left.firstIndex - right.firstIndex)];
    }
    return entries;
  }

  function solidColorToken(color) {
    const parts = rgbaParts(color, 'rgba(255,255,255,1)');
    return [parts.r, parts.g, parts.b]
      .map((channel) => Math.max(0, Math.min(255, Math.round(channel))).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
  }

  // Native-only section model. The React projection consumes this one
  // collector/order/disclosure policy. Entries
  // contain native paints/usages and must never be delivered to a UI store.
  function selectionColorsSectionModel(node, observe = null) {
    const ordinaryMixedPaints = node?.__mixedSelection === true
      && node.__mixedTextSelection !== true
      && !isComponentSetDesignSelection(node)
      && ['fills', 'strokes'].some((field) => node.__mixedSelectionValues?.[field]?.kind === 'mixed');
    if (!designShowsSelectionUtilitySections(node) && !ordinaryMixedPaints) {
      return null;
    }
    if (node?.__mixedSelection === true) {
      const entries = designSelectionColorEntries(node, observe);
      if (ordinaryMixedPaints) {
        return { entries, utility: false, connector: false,
          summaryKind: entries.length > 3 ? 'mixed' : 'none',
          summaryEntries: entries.slice(0, 3), summaryTitle: '', moreCount: Math.max(0, entries.length - 3), options: {
            fixedOpen: entries.length <= 3, defaultOpen: false, semanticHeading: true,
            className: 'design-selection-colors-section', headerActionsInsideToggle: true,
          } };
      }
      return { entries, utility: true, connector: false, summaryKind: 'none',
        summaryEntries: [], summaryTitle: '', moreCount: 0,
        options: { fixedOpen: true, semanticHeading: false } };
    }
    const entries = designSelectionColorEntries(node, observe);
    // The collector's identity map already guarantees uniqueness. Repeating
    // an all-pairs identity scan here stalls containers with many colors.
    const uniqueEntries = entries;
    const orderedEntries = uniqueEntries.slice().reverse();
    const variableEntries = uniqueEntries
      .map((entry, index) => ({ entry, index }))
      .filter(({ entry }) => entry.variableId)
      .sort((left, right) => (
        selectionColorVariableScopeRank(left.entry) - selectionColorVariableScopeRank(right.entry)
        || left.index - right.index
      ))
      .map(({ entry }) => entry);
    const usageOrderedEntries = uniqueEntries
      .slice()
      .sort((left, right) => (
        Number(Boolean(right.styleId)) - Number(Boolean(left.styleId))
        || Number(right.styleId ? right.occurrenceCount : right.usageCount)
          - Number(left.styleId ? left.occurrenceCount : left.usageCount)
        || Number(left.firstIndex || 0) - Number(right.firstIndex || 0)
      ));
    const useUsageOrder = uniqueEntries.length > 3
      && !uniqueEntries.some((entry) => entry.variableId);
    const expandedEntries = useUsageOrder
      ? usageOrderedEntries
      : [
          ...variableEntries,
          ...uniqueEntries.filter((entry) => !entry.variableId && !entry.rootPaint),
          ...uniqueEntries.filter((entry) => !entry.variableId && entry.rootPaint),
        ];
    const visibleEntries = (useUsageOrder ? usageOrderedEntries : orderedEntries).slice(0, 3);
    const moreCount = Math.max(uniqueEntries.length - visibleEntries.length, 0);
    const summaryTitle = uniqueEntries.map((entry) => entry.label).join(', ');
    const fixedOpen = uniqueEntries.length > 0 && (
      uniqueEntries.length <= 3
      || uniqueEntries.some((entry) => entry.variableId)
    );
    if (fixedOpen) {
      const connectorSelection = String(node?.type || '').toUpperCase() === 'CONNECTOR';
      const fixedOpenEntries = String(node?.type || '').toUpperCase() === 'SYMBOL'
        || uniqueEntries.length <= 3
        ? orderedEntries
        : expandedEntries;
      return { entries: fixedOpenEntries, utility: false, connector: connectorSelection,
        summaryKind: 'none', summaryEntries: [], summaryTitle: '', moreCount: 0, options: {
          fixedOpen: true,
          semanticHeading: true,
          className: `design-selection-colors-section${connectorSelection ? ' design-selection-colors-section--connector' : ''}`,
        } };
    }
    return { entries: expandedEntries, utility: false, connector: false,
      summaryKind: uniqueEntries.length ? 'ordered' : 'none', summaryEntries: visibleEntries, summaryTitle, moreCount, options: {
        defaultOpen: false,
        className: 'design-selection-colors-section',
        headerActionsInsideToggle: true,
        semanticHeading: true,
      } };
  }

  return {
    designSelectionColorEntries,
    selectionColorsSectionModel,
    selectionColorPaintSignature: stablePaintSignature,
    selectionColorSwatchBackground,
  };
}
