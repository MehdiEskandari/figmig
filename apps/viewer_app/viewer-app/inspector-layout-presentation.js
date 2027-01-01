import {
  layoutVariableBindingForProperty,
  layoutVariableFieldsForProperty,
  layoutVariableNumericDetachIsWired,
} from '../inspector/layout-variable-binding-utils.js';
import { nativeLineHeightIsEditable } from './native-line-presentation-utils.js';
import { normalizeTextAutoResizeMode } from './native-text-tool-utils.js';
import { selectionSpacingValues } from './selection-spacing-utils.js';
import {
  autoLayoutCommandCapability,
  autoLayoutLooseSelectionPlan,
} from './auto-layout-command-capability.js';
import { normalizeGridTracksForNode } from './grid-track-utils.js';
import { variableDefinitionAvailableForBinding } from '../data/variable-lifecycle.js';

const freeze = (value) => {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.values(value).forEach(freeze);
  return Object.freeze(value);
};
const upper = (value) =>
  String(value || '')
    .trim()
    .toUpperCase();
const numeric = (value) => typeof value === 'number' && Number.isFinite(value);
const rounded = (value) => Math.round(value - Number.EPSILON * Math.max(Math.abs(value), 1));
const shared = (values) => ({
  value: values[0] ?? 0,
  mixed: values.some((value) =>
    typeof value === 'number' && typeof values[0] === 'number'
      ? Math.abs(value - values[0]) >= 0.001
      : value !== values[0],
  ),
});
const CONSTRAINTS = ['minWidth', 'minHeight', 'maxWidth', 'maxHeight'];
const EMPTY = freeze({
  visible: false,
  variant: 'inactive',
  title: 'Layout',
  dimensionLabel: 'Dimensions',
  showDimensionLabel: true,
  fields: [],
  flow: [],
  textResize: [],
  fit: false,
  toggle: null,
  aspect: null,
  clip: null,
  wrap: null,
  gridAutoPosition: null,
  alignment: [],
  direction: 'horizontal',
  spaceBetween: false,
  padding: null,
  settings: null,
  grid: null,
});
/** Native records remain private here; every returned value is bounded control metadata. */
export function createInspectorLayoutPresentation(deps) {
  const {
    nodeById,
    childrenById,
    autoLayoutInfo,
    parentForInspector,
    sizingForAxis,
    isAspectRatioLocked,
    formatMetric,
    variableById,
    variableCollectionById,
    variableResolvedType,
    variableDisplayName,
    variableLeafName,
    variableCollectionName,
    variableValueLabel,
    dimensionVariableValueLabel,
    getVariables,
    getVariableLibraries,
  } = deps;
  const fmt = (value) => String(formatMetric(value));
  function locked(node) {
    const visited = new Set();
    let current = node;
    while (current?.id && !visited.has(current.id)) {
      if (current.locked === true) return true;
      visited.add(current.id);
      current = nodeById.get(current.parentId);
    }
    return false;
  }
  const child = (node) =>
    ['VERTICAL', 'HORIZONTAL', 'GRID'].includes(upper(parentForInspector(node)?.layoutMode));
  const hug = (node) => upper(node?.type) === 'TEXT' || !!autoLayoutInfo(node);
  const loose = (entries) =>
    autoLayoutLooseSelectionPlan({
      nodeById,
      childrenById,
      selectedIds: entries
        .map((entry) => entry.sourceId || entry.inspectorNode?.id)
        .filter(Boolean),
      isLocked: locked,
    }).valid;
  const choice = (value, label, icon, selected, disabled = false, placeholder = false) => ({
    value,
    label,
    icon,
    selected: !!selected,
    disabled: !!disabled,
    placeholder,
  });
  function binding(node, property) {
    const info = layoutVariableBindingForProperty(node, property);
    if (!info) return null;
    const variable = variableById.get(info.aliasId);
    return {
      id: info.aliasId,
      name: variable ? variableDisplayName(variable) : info.aliasId,
      value: variable
        ? String(dimensionVariableValueLabel(variable, node) || '')
        : fmt(node[property] ?? 0),
      detachable: layoutVariableNumericDetachIsWired(property),
    };
  }
  function field(node, property, options = {}) {
    const value = Object.hasOwn(options, 'value')
        ? options.value
        : numeric(node?.[property])
          ? node[property]
          : 0,
      mixed = options.mixed === true;
    const bound = binding(node, property),
      dimension = property === 'width' || property === 'height';
    const editable = options.editable !== false && !locked(node);
    const target = options.target || { kind: 'property', property };
    return {
      id: options.id || property,
      target,
      label: options.label || property,
      icon: options.icon || '',
      prefix: options.prefix || '',
      row: options.row || 'dimensions',
      value: mixed || !numeric(value) ? null : value,
      scrubValue: numeric(options.scrubValue) ? options.scrubValue : !mixed && numeric(value) ? value : null,
      display: mixed ? 'Mixed' : String(options.display ?? fmt(value)),
      editorValue: String(options.editorValue ?? (mixed ? 'Mixed' : value)),
      placeholder: options.placeholder || '',
      compactMode: options.compactMode || '',
      mixed,
      editable,
      scrubbable: editable && (!mixed || numeric(options.scrubValue)) && !bound && options.scrubbable !== false,
      persistent: options.persistent !== false,
      live: options.live ?? true,
      escape: [
        'horizontal',
        'vertical',
        'paddingLeft',
        'paddingRight',
        'paddingTop',
        'paddingBottom',
        'itemSpacing',
        'counterAxisSpacing',
        'gridColumnSpan',
        'gridRowSpan',
        ...CONSTRAINTS,
      ].includes(property)
        ? 'commit'
        : 'cancel',
      min:
        options.min ??
        (dimension
          ? property === 'height' && ['LINE', 'ARROW'].includes(upper(node?.type))
            ? 0
            : 1
          : null),
      max: options.max ?? null,
      fixedScrub: options.fixedScrub ?? dimension,
      menu: options.menu || null,
      variable:
        layoutVariableFieldsForProperty(property).length && !node?.sourceLocalObjectId
          ? property
          : null,
      binding: bound,
    };
  }
  function dimension(node, axis, { sizing = false, text = false, ...options } = {}) {
    const value = numeric(node?.[axis]) ? node[axis] : 0,
      mode = sizingForAxis(node, axis, autoLayoutInfo(node));
    const textMode = normalizeTextAutoResizeMode(node.textAutoResize);
    const textHug = axis === 'width' ? textMode === 'WIDTH_AND_HEIGHT' : textMode !== 'NONE';
    return field(node, axis, {
      prefix: axis === 'width' ? 'W' : 'H',
      label: sizing
        ? axis === 'width'
          ? 'Horizontal resizing'
          : 'Vertical resizing'
        : axis === 'width'
          ? 'Width'
          : 'Height',
      value,
      display: text ? fmt(rounded(value)) : fmt(value),
      editorValue: text && (textHug || sizing) ? rounded(value) : value,
      compactMode: sizing
        ? mode === 'HUG'
          ? 'Hug'
          : mode === 'FILL'
            ? 'Fill'
            : ''
        : text && textHug
          ? 'Hug'
          : '',
      menu: sizing ? { kind: 'sizing', axis } : null,
      persistent: !sizing && (!text || !textHug),
      ...options,
    });
  }
  function constraints(node, ui) {
    return CONSTRAINTS.filter(
      (property) =>
        ui.pendingConstraint === property ||
        numeric(node[property]) ||
        layoutVariableBindingForProperty(node, property),
    ).map((property) => {
      const axis = property.endsWith('Height') ? 'height' : 'width',
        kind = property.startsWith('max') ? 'Max' : 'Min';
      return field(node, property, {
        row: kind.toLowerCase(),
        icon: `sizing${kind}${axis === 'height' ? 'Height' : 'Width'}`,
        label: `${kind} ${axis}`,
        value: numeric(node[property]) ? node[property] : null,
        display: numeric(node[property]) ? fmt(node[property]) : '',
        editorValue: binding(node, property) ? '' : numeric(node[property]) ? node[property] : '',
        placeholder: `${kind} ${axis === 'height' ? 'H' : 'W'}`,
        min: null,
        menu: { kind: 'constraint', property },
        scrubbable: false,
        live: false,
      });
    });
  }
  function spans(node) {
    const parent = parentForInspector(node),
      layout = parent && autoLayoutInfo(parent);
    if (upper(layout?.layoutMode || parent?.layoutMode) !== 'GRID') return [];
    const columns = Math.max(
        Math.floor(Number(layout?.gridColumnCount ?? parent.gridColumnCount)) || 1,
        1,
      ),
      rows = Math.floor(Number(layout?.gridRowCount ?? parent.gridRowCount)) || null;
    return [
      field(node, 'gridColumnSpan', {
        row: 'span',
        value: Math.min(columns, Math.max(1, Math.floor(Number(node.gridColumnSpan)) || 1)),
        label: 'Column span',
        min: 1,
        max: columns,
      }),
      field(node, 'gridRowSpan', {
        row: 'span',
        value: Math.max(1, Math.floor(Number(node.gridRowSpan)) || 1),
        label: 'Row span',
        min: 1,
        max: rows,
      }),
    ];
  }
  function tracks(node) {
    const layout = autoLayoutInfo(node) || {},
      source = { ...node, ...layout };
    return ['column', 'row'].flatMap((axis) =>
      normalizeGridTracksForNode(source, axis, {
        resolvedSize:
          Number(
            layout[axis === 'column' ? 'gridColumnTrackSize' : 'gridRowTrackSize'] ??
              node[axis === 'column' ? 'gridColumnTrackSize' : 'gridRowTrackSize'],
          ) || 0,
      }).map((track) => ({
        id: track.id,
        axis,
        mode: track.mode,
        value: track.value,
        display:
          track.mode === 'FILL'
            ? `${fmt(track.value)}fr`
            : fmt(track.mode === 'HUG' ? track.resolvedSize : track.value),
        resolved: fmt(track.resolvedSize ?? track.value),
      })),
    );
  }
  function componentSpacings(node) {
    if (upper(node.kind) !== 'COMPONENT_SET') return [];
    const records = (childrenById.get(node.id) || [])
      .map((id) => nodeById.get(id))
      .filter(
        (record) =>
          record &&
          ['x', 'y', 'width', 'height'].every((property) =>
            Number.isFinite(Number(record[property])),
          ),
      );
    return ['x', 'y'].flatMap((axis) => {
      const orthogonal = axis === 'x' ? 'y' : 'x',
        size = axis === 'x' ? 'width' : 'height',
        groups = [];
      for (const record of records) {
        let group = groups.find((value) => Math.abs(value.coordinate - record[orthogonal]) < 0.001);
        if (!group) {
          group = { coordinate: record[orthogonal], records: [] };
          groups.push(group);
        }
        group.records.push(record);
      }
      const gaps = groups.flatMap((group) => {
        const sorted = group.records.slice().sort((a, b) => a[axis] - b[axis]);
        return sorted
          .slice(1)
          .map((record, index) => record[axis] - sorted[index][axis] - sorted[index][size]);
      });
      if (!gaps.length || gaps.some((value) => value < -0.001)) return [];
      return [
        { axis, value: gaps[0], mixed: gaps.some((value) => Math.abs(value - gaps[0]) >= 0.001) },
      ];
    });
  }
  function read({ active = true, node = null, selection = null, route = 'auto' } = {}, ui = {}) {
    if (!active || (!node && !selection?.isMulti)) return EMPTY;
    const entries = selection?.isMulti
        ? (selection.entries || []).filter((entry) => entry.inspectorNode)
        : [],
      nodes = entries.map((entry) => entry.inspectorNode);
    if (selection?.isMulti) {
      if (nodes.length < 2) return EMPTY;
      const text = route === 'text-multi',
        primary = nodes[0],
        editable = entries.every((entry) => !entry.locked && !entry.layerVirtual),
        active = nodes.map((value) => !!autoLayoutInfo(value));
      const all = active.every(Boolean),
        none = active.every((value) => !value),
        can = (intent) =>
          entries.every(
            (entry, index) =>
              autoLayoutCommandCapability(entry.inspectorNode, intent, {
                active: active[index],
                locked: entry.locked === true,
              }).allowed,
          );
      const add = none && can('add'),
        remove = all && can('remove'),
        textMode = shared(nodes.map((value) => normalizeTextAutoResizeMode(value.textAutoResize)));
      const activeText = textMode.mixed
        ? ''
        : textMode.value === 'WIDTH_AND_HEIGHT'
          ? 'Auto width'
          : textMode.value === 'HEIGHT'
            ? 'Auto height'
            : 'Fixed size';
      const dimensions = ['width', 'height'].map((axis) => {
        const scalar = shared(nodes.map((value) => Number(value[axis]) || 0)),
          sizing = text && nodes.every(child),
          sizingValue = shared(nodes.map((value) =>
            value[axis === 'width' ? 'layoutSizingHorizontal' : 'layoutSizingVertical'] || 'HUG')),
          textHug = axis === 'width'
            ? activeText === 'Auto width'
            : activeText === 'Auto width' || activeText === 'Auto height';
        return dimension(primary, axis, {
          sizing,
          text,
          value: scalar.value,
          mixed: scalar.mixed,
          display: scalar.mixed ? 'Mixed' : fmt(text ? Math.round(scalar.value) : scalar.value),
          editorValue: scalar.mixed
            ? sizing ? fmt(Number(primary[axis]) || 0) : 'Mixed'
            : text ? Math.round(scalar.value) : scalar.value,
          ...(text ? {
            label: axis === 'width' ? 'Horizontal resizing' : 'Vertical resizing',
            scrubValue: Number(primary[axis]) || 0,
            ...(sizing ? sizingValue.mixed ? { compactMode: 'Hug' } : {}
              : { compactMode: textHug ? 'Hug' : '' }),
          } : {}),
          editable,
          scrubbable: text || !scalar.mixed,
          min: text ? 1 : 0.01,
          persistent: !text,
        });
      });
      const frames =
        !text &&
        nodes.every((value) =>
          ['FRAME', 'INSTANCE', 'SYMBOL', 'COMPONENT', 'COMPONENT_SET'].includes(upper(value.type)),
        );
      const spacingEditable = entries.every(
        (entry) => entry.movable !== false && !entry.locked && !entry.layerVirtual,
      );
      const spacing = text
        ? []
        : selectionSpacingValues(entries).map((value) =>
            field(primary, value.axis, {
              id: `spacing:selection:${value.axis}`,
              target: { kind: 'list-spacing', owner: 'selection', axis: value.axis },
              row: 'spacing',
              value: value.value,
              editorValue: value.mixed ? 'Mixed' : fmt(value.value),
              live: false,
              mixed: value.mixed,
              editable: spacingEditable,
              scrubbable: !value.mixed,
              label: value.axis === 'x' ? 'Horizontal spacing' : 'Vertical spacing',
              icon: value.axis === 'x' ? 'listSpacingHorizontal' : 'listSpacingVertical',
              min: null,
            }),
          );
      return freeze({
        ...EMPTY,
        visible: true,
        variant: text ? 'text-multi' : 'multi',
        dimensionLabel: text ? 'Resizing' : 'Dimensions',
        fields: [...dimensions, ...spacing],
        toggle: {
          enabled: text ? loose(entries) : add || (none && loose(entries)) || remove,
          checked: !text && all,
        },
        aspect: { enabled: editable, checked: !text && nodes.every(isAspectRatioLocked) },
        clip: frames
          ? { enabled: editable, checked: nodes.every((value) => value.clipsContent === true) }
          : null,
        flow: frames
          ? ['NONE', 'VERTICAL', 'HORIZONTAL', 'GRID'].map((value, index) =>
              choice(
                value,
                ['Freeform', 'Vertical', 'Horizontal', 'Grid'][index],
                ['layoutNone', 'layoutVerticalSmall', 'layoutHorizontalSmall', 'layoutGrid'][index],
                false,
                value === 'NONE' ? !remove : !add,
              ),
            )
          : [],
        textResize: text ? textResizeChoices(activeText) : [],
      });
    }
    const type = upper(node.type),
      layout = autoLayoutInfo(node),
      activeLayout = !!layout,
      fillChild = child(node),
      own = ['FRAME', 'SYMBOL', 'COMPONENT', 'COMPONENT_SET'].includes(type),
      editable = !locked(node);
    const simple = route !== 'auto',
      variant =
        route === 'auto'
          ? activeLayout
            ? 'active'
            : fillChild && !own
              ? 'child'
              : 'inactive'
          : route;
    const text = route === 'text',
      textOnPath = node.textOnPath === true || upper(node.shapeType) === 'TEXT_ON_PATH';
    const sizing = fillChild || activeLayout;
    const textMode = text ? normalizeTextAutoResizeMode(node.textAutoResize) : null;
    const fields = [
      dimension(node, 'width', { sizing, text }),
      dimension(node, 'height', {
        sizing: route === 'line' ? false : sizing,
        text,
        ...(route === 'line' && !nativeLineHeightIsEditable(node)
          ? { editable: false, scrubbable: false }
          : {}),
      }),
    ];
    if (activeLayout || text) fields.push(...constraints(node, ui));
    if (route !== 'section') fields.push(...spans(node));
    const output = {
      ...EMPTY,
      visible: true,
      variant,
      title: activeLayout && !simple ? 'Auto layout' : 'Layout',
      dimensionLabel: (text && !textOnPath) || !simple ? 'Resizing' : 'Dimensions',
      showDimensionLabel: !text || !textOnPath,
      fields,
      aspect:
        route === 'line' && type !== 'CONNECTOR'
          ? null
          : { enabled: editable, checked: isAspectRatioLocked(node) },
      fit: route === 'section',
      textResize:
        text && !textOnPath
          ? textResizeChoices(
              textMode === 'WIDTH_AND_HEIGHT'
                ? 'Auto width'
                : textMode === 'HEIGHT'
                  ? 'Auto height'
                  : 'Fixed size',
            )
          : [],
    };
    if (simple) return freeze(output);
    if (variant === 'child') {
      output.clip =
        type === 'INSTANCE' ? { enabled: editable, checked: node.clipsContent === true } : null;
      return freeze(output);
    }
    const canAdd = autoLayoutCommandCapability(node, 'add', {
        active: activeLayout,
        locked: !editable,
      }).allowed,
      canRemove = autoLayoutCommandCapability(node, 'remove', {
        active: activeLayout,
        locked: !editable,
      }).allowed;
    const mode = activeLayout ? upper(layout.layoutMode) : 'NONE';
    output.toggle = {
      enabled: activeLayout
        ? canRemove
        : canAdd || loose([{ sourceId: node.id, inspectorNode: node }]),
      checked: activeLayout,
    };
    output.fit = !activeLayout;
    output.clip = { enabled: editable, checked: (layout || node).clipsContent === true };
    output.flow = ['NONE', 'VERTICAL', 'HORIZONTAL', 'GRID'].map((value, index) =>
      choice(
        value,
        ['Freeform', 'Vertical', 'Horizontal', 'Grid'][index],
        ['layoutNone', 'layoutVerticalSmall', 'layoutHorizontalSmall', 'layoutGrid'][index],
        mode === value,
        value === 'NONE' ? activeLayout && !canRemove : !activeLayout && !canAdd,
        activeLayout && mode !== 'GRID' && type !== 'FRAME' && (index === 0 || index === 3),
      ),
    );
    if (!activeLayout) {
      output.fields.push(
        ...componentSpacings(node).map((value) =>
          field(node, value.axis, {
            id: `spacing:component-set:${value.axis}`,
            target: { kind: 'list-spacing', owner: 'component-set', axis: value.axis },
            row: 'spacing',
            icon: value.axis === 'x' ? 'gapHorizontal' : 'gapVertical',
            label: `List spacing ${value.axis.toUpperCase()}`,
            value: value.value,
            mixed: value.mixed,
            editable: !value.mixed,
            scrubbable: !value.mixed,
            fixedScrub: true,
            min: 0,
          }),
        ),
      );
      return freeze(output);
    }
    output.direction = mode === 'VERTICAL' ? 'vertical' : 'horizontal';
    const grid = mode === 'GRID',
      vertical = mode === 'VERTICAL',
      distribution = upper(node.primaryAxisAlignItems || node.primaryAxisAlignment),
      spaceBetween = ['SPACE_BETWEEN', 'SPACE_EVENLY'].includes(distribution);
    output.spaceBetween = spaceBetween;
    output.wrap = mode === 'HORIZONTAL' ? upper(layout.layoutWrap) === 'WRAP' : null;
    output.gridAutoPosition = grid ? layout.gridAutoPosition !== false : null;
    const primary = upper(layout.primaryAxisAlign || node.primaryAxisAlignItems || 'MIN'),
      counter = upper(layout.counterAxisAlign || node.counterAxisAlignItems || 'MIN');
    const normalize = (value) =>
      ['CENTER', 'BASELINE'].includes(value) ? 'center' : value === 'MAX' ? 'end' : 'start';
    if (!grid) {
      const rows = spaceBetween
        ? vertical
          ? [
              ['space-between-left', 'Align left', 'MIN'],
              ['space-between-center', 'Align center', 'CENTER'],
              ['space-between-right', 'Align right', 'MAX'],
            ]
          : [
              ['space-between-top', 'Align top', 'MIN'],
              ['space-between-center', 'Align center', 'CENTER'],
              ['space-between-bottom', 'Align bottom', 'MAX'],
            ]
        : ['top', 'center', 'bottom'].flatMap((y) =>
            ['left', 'center', 'right'].map((x) => [
              `${y}-${x}`,
              `Align ${y === 'center' ? '' : `${y} `}${x === 'center' && y === 'center' ? 'center' : x}`,
              '',
            ]),
          );
      const row = normalize(vertical ? primary : counter),
        col = normalize(vertical ? counter : primary),
        selected = `${row === 'start' ? 'top' : row === 'end' ? 'bottom' : 'center'}-${col === 'start' ? 'left' : col === 'end' ? 'right' : 'center'}`;
      output.alignment = rows.map(([value, label, counterValue]) =>
        choice(
          value,
          label.trim(),
          '',
          spaceBetween
            ? counter === counterValue || (counterValue === 'CENTER' && counter === 'BASELINE')
            : value === selected,
          !editable,
        ),
      );
    }
    const gap = grid
      ? layoutVariableBindingForProperty(node, 'itemSpacing')
        ? 'itemSpacing'
        : 'gridColumnGap'
      : 'itemSpacing';
    const counterGap = grid
      ? layoutVariableBindingForProperty(node, 'counterAxisSpacing')
        ? 'counterAxisSpacing'
        : 'gridRowGap'
      : 'counterAxisSpacing';
    output.fields.push(
      field(node, gap, {
        row: 'gap',
        value: layout.itemSpacing ?? 0,
        display: !grid && spaceBetween ? 'Auto' : fmt(layout.itemSpacing ?? 0),
        editorValue: !grid && spaceBetween ? 'Auto' : (layout.itemSpacing ?? 0),
        scrubbable: grid || !spaceBetween,
        icon: vertical ? 'gapVertical' : 'gapHorizontal',
        label: grid
          ? 'Gap between columns'
          : vertical
            ? 'Vertical gap between objects'
            : 'Horizontal gap between objects',
        menu: { kind: 'spacing', property: gap },
        min: grid ? 0 : null,
      }),
    );
    if (grid || upper(layout.layoutWrap) === 'WRAP') {
      const automatic = upper(layout.alignContent) === 'SPACE_BETWEEN',
        value = numeric(layout.counterSpacing)
          ? layout.counterSpacing
          : grid
            ? (layout.itemSpacing ?? 0)
            : '';
      output.fields.push(
        field(node, counterGap, {
          row: 'gap',
          value,
          display: automatic ? 'Auto' : fmt(value),
          editorValue: automatic ? 'Auto' : value,
          scrubbable: !automatic,
          icon: vertical ? 'gapHorizontal' : 'gapVertical',
          label: grid
            ? 'Gap between rows'
            : vertical
              ? 'Horizontal gap between columns'
              : 'Vertical gap between rows',
          min: 0,
          menu: { kind: 'spacing', property: counterGap },
        }),
      );
    }
    const padding = layout.padding || {},
      forced = padding.left !== padding.right || padding.top !== padding.bottom,
      independent = forced || ui.paddingIndependent === true;
    output.padding = { independent, forced };
    const paddingFields = independent
      ? [
          ['paddingLeft', 'Left padding', 'paddingLeft', padding.left],
          ['paddingRight', 'Right padding', 'paddingRight', padding.right],
          ['paddingTop', 'Top padding', 'paddingTop', padding.top],
          ['paddingBottom', 'Bottom padding', 'paddingBottom', padding.bottom],
        ]
      : [
          [
            'horizontal',
            'Horizontal padding',
            'paddingHorizontal',
            ((Number(padding.left) || 0) + (Number(padding.right) || 0)) / 2,
          ],
          [
            'vertical',
            'Vertical padding',
            'paddingVertical',
            ((Number(padding.top) || 0) + (Number(padding.bottom) || 0)) / 2,
          ],
        ];
    output.fields.push(
      ...paddingFields.map(([property, label, icon, value]) =>
        field(node, property, {
          row: independent ? 'padding-side' : 'padding-pair',
          value: Number(value) || 0,
          label,
          icon,
          min: 0,
        }),
      ),
    );
    output.settings = {
      strokes:
        node.layoutStrokesIncluded === true ||
        node.strokesIncludedInLayout === true ||
        node.includeStrokesInLayout === true
          ? 'INCLUDED'
          : 'EXCLUDED',
      stacking: ['FIRST_ON_TOP', 'FIRST'].includes(
        upper(node.layoutCanvasStacking || node.canvasStacking),
      )
        ? 'FIRST_ON_TOP'
        : ['LAST_ON_TOP', 'LAST'].includes(upper(node.layoutCanvasStacking || node.canvasStacking))
          ? 'LAST_ON_TOP'
          : node.itemReverseZIndex === true
            ? 'FIRST_ON_TOP'
            : 'LAST_ON_TOP',
      baseline:
        node.layoutAlignTextBaseline === true ||
        node.alignTextBaseline === true ||
        upper(node.textBaselineAlignment) === 'ENABLED',
      baselineEnabled: mode === 'HORIZONTAL',
    };
    if (grid)
      output.grid = {
        columns: Math.max(Number(layout.gridColumnCount) || 1, 1),
        rows: Number(layout.gridRowCount) > 0 ? Number(layout.gridRowCount) : null,
        tracks: tracks(node),
      };
    return freeze(output);
  }
  function textResizeChoices(active) {
    return ['Auto width', 'Auto height', 'Fixed size'].map((value, index) =>
      choice(
        value,
        value,
        ['textResizeAutoWidth', 'textResizeAutoHeight', 'textResizeFixed'][index],
        active === value,
      ),
    );
  }
  function menu(descriptor, { node, selection = null } = {}) {
    if (!node) return [];
    const row = (id, label, command, options = {}) => ({
      id,
      label,
      icon: '',
      divider: false,
      selected: false,
      disabled: false,
      intent: command ? { kind: 'command', command } : null,
      ...options,
    });
    const divider = (id) => row(id, '', null, { divider: true });
    let rows = [];
    if (descriptor.kind === 'sizing') {
      const axis = descriptor.axis,
        suffix = axis === 'width' ? 'Width' : 'Height',
        mode = sizingForAxis(node, axis, autoLayoutInfo(node));
      rows.push(
        row(
          'FIXED',
          `Fixed ${axis} (${fmt(rounded(Number(node[axis]) || 0))})`,
          { kind: 'sizing', axis, value: 'FIXED' },
          { selected: mode === 'FIXED', icon: `sizing${suffix}Fixed` },
        ),
      );
      for (const [value, enabled, label] of [
        ['HUG', hug(node), 'Hug contents'],
        ['FILL', child(node), 'Fill container'],
      ])
        if (enabled)
          rows.push(
            row(
              value,
              label,
              { kind: 'sizing', axis, value },
              {
                selected: mode === value,
                icon: `sizing${suffix}${value === 'HUG' ? 'Hug' : 'Fill'}`,
              },
            ),
          );
      rows.push(divider('bounds'));
      for (const prefix of ['min', 'max']) {
        const property = `${prefix}${suffix}`,
          exists = numeric(node[property]);
        rows.push(
          row(
            property,
            exists
              ? `${prefix === 'min' ? 'Min' : 'Max'} ${axis}: ${fmt(node[property])}`
              : `Add ${prefix} ${axis}…`,
            null,
            {
              icon: `sizing${prefix === 'min' ? 'Min' : 'Max'}${suffix}`,
              intent: { kind: 'constraint-draft', property, current: false },
            },
          ),
        );
      }
      if (['min', 'max'].some((prefix) => numeric(node[`${prefix}${suffix}`])))
        rows.push(divider('remove'));
      for (const prefix of ['min', 'max']) {
        const property = `${prefix}${suffix}`;
        if (numeric(node[property]))
          rows.push(
            row(
              `remove-${property}`,
              `Remove ${prefix}`,
              { kind: 'remove-constraint', property },
              { icon: `sizing${prefix === 'min' ? 'Min' : 'Max'}${suffix}` },
            ),
          );
      }
    } else if (descriptor.kind === 'constraint') {
      const property = descriptor.property,
        axis = property.endsWith('Height') ? 'height' : 'width',
        kind = property.startsWith('max') ? 'max' : 'min';
      if (!binding(node, property))
        rows.push(
          row('current', `Set to current ${axis}`, null, {
            intent: { kind: 'constraint-draft', property, current: true },
          }),
        );
      rows.push(
        row('remove', `Remove ${kind} ${axis}`, { kind: 'remove-constraint', property }),
        divider('variable'),
        row('variable', 'Apply variable…', null, {
          icon: 'layoutGuideVariable',
          intent: { kind: 'variables', property, filter: 'CREATED_IN_FILE' },
        }),
      );
    } else if (descriptor.kind === 'spacing') {
      const property = descriptor.property,
        layout = autoLayoutInfo(node) || {},
        counter = ['counterAxisSpacing', 'gridRowGap'].includes(property),
        value =
          Number(
            node[property] ??
              (counter ? (layout.counterSpacing ?? layout.itemSpacing) : layout.itemSpacing),
          ) || 0;
      const automatic =
        upper(
          counter
            ? node.counterAxisAlignContent || node.alignContent || layout.alignContent
            : node.primaryAxisAlignItems ||
                node.primaryAxisAlignment ||
                layout.primaryAxisAlignItems,
        ) === 'SPACE_BETWEEN';
      rows = [
        row('metric', fmt(value), { kind: 'spacing', property, value }, { selected: !automatic }),
        row('auto', 'Auto', { kind: 'spacing', property, value: 'AUTO' }, { selected: automatic }),
        divider('variable'),
        row('variable', 'Apply variable…', null, {
          icon: 'layoutGuideVariable',
          intent: { kind: 'variables', property, filter: 'ALL_LIBRARIES' },
        }),
      ];
    } else if (descriptor.kind === 'settings-choice') {
      const settings = read({ node, selection }).settings;
      rows = (
        descriptor.property === 'strokes'
          ? [
              ['EXCLUDED', 'Excluded'],
              ['INCLUDED', 'Included'],
            ]
          : [
              ['FIRST_ON_TOP', 'First on top'],
              ['LAST_ON_TOP', 'Last on top'],
            ]
      ).map(([value, label]) =>
        row(
          value,
          label,
          { kind: descriptor.property, value },
          { selected: settings?.[descriptor.property] === value },
        ),
      );
    } else if (descriptor.kind === 'track-sizing' || descriptor.kind === 'track-fill') {
      const track = tracks(node).find(
        (value) => value.axis === descriptor.axis && value.id === descriptor.id,
      );
      if (!track) return [];
      if (descriptor.kind === 'track-sizing')
        rows = ['FIXED', 'HUG', 'FILL'].map((mode) =>
          row(
            mode,
            mode === 'FIXED'
              ? `Fixed ${track.axis === 'column' ? 'width' : 'height'} (${track.resolved})`
              : mode === 'HUG'
                ? 'Hug contents'
                : 'Fill container (1fr)',
            { kind: 'track-mode', axis: track.axis, id: track.id, value: mode },
            {
              selected: track.mode === mode,
              icon: `${track.axis}${mode === 'FIXED' ? 'Fixed' : mode === 'HUG' ? 'Hug' : 'Fill'}`,
            },
          ),
        );
      // Fill values use the same captured native numeric session as free input.
      else
        rows = [0.25, 0.5, 0.75, 1, 2, 3, 4, 5].map((value) =>
          row(String(value), `${value}fr`, null, {
            selected: Math.abs(track.value - value) < 0.0001,
          }),
        );
    }
    return freeze(rows);
  }
  function variables(property, query = '', filter = 'ALL_LIBRARIES', { node } = {}) {
    if (!node || !layoutVariableFieldsForProperty(property).length)
      return freeze({ rows: [], libraries: [] });
    const boundId = binding(node, property)?.id || '',
      active = String(variableById.get(boundId)?.id || boundId),
      dimension = ['width', 'height', ...CONSTRAINTS].includes(property),
      search = query.trim().toLowerCase(),
      library = filter.startsWith('LIBRARY:') ? filter.slice(8) : '';
    const rows = getVariables()
      .filter((variable) => ['FLOAT', 'NUMBER'].includes(variableResolvedType(variable)))
      .filter((variable) => variableDefinitionAvailableForBinding(variable, variableCollectionById))
      .filter((variable) => {
        const remote = variable.remote === true || !!String(variable.sourceLibraryKey || '').trim();
        return library
          ? remote && variable.sourceLibraryKey === library
          : filter === 'CREATED_IN_FILE'
            ? !remote || String(variable.id) === active
            : true;
      })
      .filter((variable) => {
        const scopes = Array.isArray(variable.scopes) ? variable.scopes.map(upper) : [];
        return !scopes.length
          ? !dimension || variable.isPublishable !== false || variable.id === active
          : scopes.includes('ALL_SCOPES') || scopes.includes(dimension ? 'WIDTH_HEIGHT' : 'GAP');
      })
      .filter(
        (variable) =>
          !search ||
          [
            variableDisplayName(variable),
            variableCollectionName(variable),
            variableValueLabel(variable),
          ]
            .join(' ')
            .toLowerCase()
            .includes(search),
      )
      .sort((a, b) => {
        const left = String(a.sortPosition || ''),
          right = String(b.sortPosition || '');
        return left === right ? 0 : !left ? 1 : !right ? -1 : left < right ? -1 : 1;
      })
      .slice(0, 96)
      .map((variable) => {
        const name = String(variableDisplayName(variable)),
          index = name.lastIndexOf('/');
        return {
          id: String(variable.id),
          name,
          leaf: String(variableLeafName(variable)),
          collection: String(variableCollectionName(variable)),
          path: index < 0 ? '' : name.slice(0, index),
          value: String(
            dimensionVariableValueLabel(variable, node) || variableValueLabel(variable),
          ),
          selected: String(variable.id) === active,
        };
      });
    return freeze({
      rows,
      libraries: getVariableLibraries()
        .filter(
          (library) => String(library?.key || '').trim() && String(library?.name || '').trim(),
        )
        .map((library) => ({
          id: `LIBRARY:${String(library.key).trim()}`,
          label: String(library.name).trim(),
        })),
    });
  }
  return Object.freeze({ read, menu, variables });
}
