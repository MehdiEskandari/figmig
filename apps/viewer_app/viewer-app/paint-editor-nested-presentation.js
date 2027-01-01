/** Scalar read-only projection for native local style editing and paint
 * definition creation. Scope/source versions remain in the native caller.
 * Every successful result is detached, JSON-only and recursively frozen.
 * The injected collection reader is the existing writable-collection policy;
 * the mode/alias resolver and paint previews retain native authority. */
const text = value => value == null ? '' : String(value);
const list = value => Array.isArray(value) ? value : [];
const freeze = value => {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
};
const copyJson = value => JSON.parse(JSON.stringify(value));
const filterOptions = Object.freeze([
  ['local', 'Created in this file', false],
  ['ios', 'iOS and iPadOS 27', true],
  ['team', "Masoud Pakbaz's team library", false],
  ['material', 'Material 3 Design Kit', false],
  ['simple', 'Simple Design System', false],
]);
export function createPaintEditorNestedPresentation(deps) {
  const validCreate = input => input?.active === true && input.current === true
    && input.node && input.draft && ['fills', 'strokes', 'layoutGrids'].includes(input.draft.collection);
  const colorFor = paint => deps.paintDisplayColor(paint, 'rgba(255,255,255,1)');
  const localPreview = paints => deps.colorStylePreviewBackground(paints, {
    imageUrlForPaint: deps.assetPreviewUrlForPaint,
    backgroundForPaint: paint => String(paint?.type || 'SOLID').toUpperCase() === 'SOLID'
      ? deps.paintCssColorWithOpacity(paint, 'transparent')
      : deps.paintPreviewBackground(paint, deps.paintDisplayColor(paint, 'transparent')),
  });
  const readStyle = input => {
    if (input?.active !== true || input.current !== true || !input.draft || !input.style
      || String(input.style.styleType || '').toUpperCase() !== 'FILL'
      || input.style.catalogOnly === true || text(input.draft.styleId) !== text(input.style.id)) return null;
    const { style, draft } = input;
    const paints = list(style.fills), editable = input.editable === true;
    return freeze({ kind: 'local-style', styleId: text(style.id), name: text(draft.name),
      description: text(draft.description), width: 304,
      height: Math.min(448, 230 + Math.max(paints.length, 1) * 34),
      preview: text(localPreview(paints)) || 'transparent', editable,
      rows: [...paints.entries()].reverse().map(([sourceIndex, paint]) => {
        const type = text(paint?.type || 'SOLID').toUpperCase();
        return { sourceIndex, type, kindLabel: text(deps.shortType(type)), solid: type === 'SOLID',
          hex: text(deps.colorHexToken(colorFor(paint))), preview: text(localPreview([paint])),
          opacityLabel: String(Math.round(deps.clamp(Number(paint?.opacity ?? 1), 0, 1) * 100)),
          visible: paint?.visible !== false, editable };
      }),
    });
  };
  const readCreate = input => {
    if (!validCreate(input)) return null;
    const { draft, node } = input;
    const editable = input.editable === true, style = draft.tab === 'style';
    const collections = list(deps.collectionRows());
    const selected = collections.find(row => row.id === draft.collectionId) || collections[0] || null;
    const variable = deps.variableById.get(text(draft.aliasVariableId)) || null;
    const aliasName = variable ? text(deps.designVariableDisplayName(variable)) : '';
    const aliasColor = variable ? deps.variableResolver.resolveColor(variable.id, deps.activeVariableModesForNode(node)) || draft.sourceColor : draft.sourceColor;
    const paints = list(draft.stylePaints);
    return freeze({ kind: 'definition', collection: draft.collection, tab: style ? 'style' : 'variable', name: text(draft.name), description: text(draft.description),
      editable, width: 304, extraRows: style ? Math.max(0, (paints.length || 1) - 1) : 0,
      preview: text(deps.selectionColorStackPreview(paints)),
      rows: [...paints.entries()].reverse().map(([sourceIndex, paint]) => {
        const type = text(paint?.type || 'SOLID').toUpperCase();
        const bound = deps.variableById.get(deps.paintColorVariableId(paint)) || null;
        const color = colorFor(paint), hex = text(deps.colorHexToken(color));
        const name = bound ? text(deps.designVariableDisplayName(bound)) : '';
        return { sourceIndex, type, hex, preview: text(deps.selectionColorStackPreview([paint])),
          label: name || (type === 'SOLID' ? `#${hex}` : text(paint?.type).replace('GRADIENT_', '').toLowerCase()),
          colorInput: type === 'SOLID' && !bound,
          opacityLabel: String(Number(((paint?.opacity ?? 1) * 100).toFixed(2))),
          visible: paint?.visible !== false, editable };
      }),
      collections: collections.map(row => ({ id: text(row.id), label: text(row.name || 'Variables'), selected: row.id === selected?.id, enabled: editable })),
      collectionLabel: text(selected?.name || 'Choose collection'), collectionMenuOpen: draft.collectionMenuOpen === true,
      alias: { id: text(draft.aliasVariableId), label: aliasName, color: text(aliasColor), shown: !!aliasName && draft.detached !== true },
      direct: { color: text(draft.sourceColor), hex: text(deps.colorHexToken(draft.sourceColor)),
        opacityLabel: String(Number((deps.rgbaParts(draft.sourceColor).a * 100).toFixed(2))) },
      submitLabel: style ? 'Create style' : 'Create variable',
    });
  };
  const readAlias = input => {
    if (!validCreate(input) || input.draft.aliasPickerOpen !== true) return null;
    const { node, draft } = input;
    if (draft.aliasPickerTab === 'custom') {
      const picker = deps.readDraftPicker(node, draft, input.editable === true);
      return picker ? freeze({ kind: 'custom', picker: copyJson(picker) }) : null;
    }
    const query = text(draft.aliasSearch).trim().toLowerCase(), editable = input.editable === true;
    const activeModes = deps.activeVariableModesForNode(node);
    const scopes = draft.collection === 'strokes' ? new Set(['ALL_SCOPES', 'STROKE'])
      : text(node.type).toUpperCase() === 'TEXT' ? new Set(['ALL_SCOPES', 'ALL_FILLS', 'TEXT_FILL'])
      : deps.isPrimitiveShapeDesignSelection(node) ? new Set(['ALL_SCOPES', 'ALL_FILLS', 'SHAPE_FILL'])
      : new Set(['ALL_SCOPES', 'ALL_FILLS', 'FRAME_FILL']);
    const groups = list(deps.collectionRows()).filter(row => text(row.id) !== text(draft.collectionId)).map(collection => {
      const variables = list(collection.variables).filter(variable => deps.variableResolvedType(variable) === 'COLOR' && variable.isSoftDeleted !== true)
        .filter(variable => !list(variable.scopes).length || variable.scopes.some(scope => scopes.has(text(scope).toUpperCase())))
        .filter(variable => !query || `${collection.name || ''} ${deps.designVariableDisplayName(variable)}`.toLowerCase().includes(query))
        .slice().sort((a, b) => text(a.sortPosition) !== text(b.sortPosition) ? text(a.sortPosition) < text(b.sortPosition) ? -1 : 1 : text(a.name).localeCompare(text(b.name)));
      return { id: text(collection.id), label: text(collection.name || 'Variables'), headingVisible: !query,
        rows: variables.map(variable => {
          const names = text(deps.designVariableDisplayName(variable)).split('/').filter(Boolean);
          return { id: text(variable.id), group: names.slice(0, -1).join('/'), leaf: names.at(-1) || text(deps.designVariableDisplayName(variable)),
            color: text(deps.variableResolver.resolveColor(variable.id, activeModes)
              || deps.variableValueColor(deps.variableValueForMode(variable, collection.modes?.[0]?.id)) || 'rgba(255,255,255,1)'),
            selected: text(variable.id) === text(draft.aliasVariableId), enabled: editable };
        }),
      };
    }).filter(group => group.rows.length);
    return freeze({ kind: 'libraries', editable, query: text(draft.aliasSearch), grid: input.librariesGrid === true && !query,
      gridRequested: input.librariesGrid === true, gridToggleVisible: !query, sourceMenuOpen: draft.aliasLibraryMenuOpen === true,
      sources: filterOptions.map(([value, label, separatorBefore]) => ({ value, label, separatorBefore, selected: value === 'local', enabled: true })),
      groups, emptyText: groups.length ? '' : 'No matching color variables.',
    });
  };
  return Object.freeze({ readStyle, readCreate, readAlias });
}
