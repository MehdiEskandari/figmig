/** Detached display data for the native and Atomic Text styles consumers.
 * The caller retains definition filtering/order, reference resolution and every
 * apply/create/edit command; this reader never returns definition records. */
export function readTypographyStyleCatalog({ styles = [], presets = [], query = '', activeStyleKey = '', activePresetId = '', formatMetric = String } = {}) {
  const search = String(query).trim().toLowerCase();
  const rows = [];
  for (const style of styles) {
    const fullName = String(style?.name || 'Text style').trim();
    const parts = fullName.split('/').map(part => part.trim()).filter(Boolean);
    const name = parts.pop() || fullName;
    const group = String(style?.libraryName || parts.join('/') || 'Document').trim();
    const height = String(style?.lineHeightUnit || '').trim().toUpperCase() === 'AUTO'
      ? 'Auto' : formatMetric(style.lineHeight || Math.round((style.fontSize || 16) * 1.4));
    const metric = `${formatMetric(style.fontSize || 16)}/${height}`;
    if (search && !`${fullName} ${group} ${name} ${metric}`.toLowerCase().includes(search)) continue;
    rows.push(Object.freeze({ id: String(style.id), fullName, name, group, metric, kind: 'style',
      active: activeStyleKey === style.id || activeStyleKey === `${style.key || ''}@${style.version || ''}`,
      unavailable: style.catalogOnly === true && style.applicationStatus !== 'ready' }));
  }
  // Native presets are a fallback for an empty definition catalog. A search
  // that hides existing definitions must not expose unrelated presets instead.
  if (!styles.length) {
    for (const preset of presets) {
      const metric = `${preset.fontSize}/${preset.lineHeight}`;
      if (search && !`${preset.label} ${metric}`.toLowerCase().includes(search)) continue;
      rows.push(Object.freeze({ id: String(preset.id), fullName: String(preset.label), name: String(preset.label),
        group: 'Typography presets', metric, kind: 'preset', active: activePresetId === preset.id, unavailable: false }));
    }
  }
  return Object.freeze({ rows: Object.freeze(rows), hasDefinitions: styles.length > 0 });
}

export function typographyStyleChoiceAllowed(choice) {
  return choice?.action === 'apply-typography-style' && ['style', 'preset'].includes(choice.kind)
    && typeof choice.id === 'string' && !!choice.id && choice.id.length <= 4096;
}

/** The shared native preset contract; definitions still use textStylePatch. */
export function nodeWithTypographyPreset(node, preset, { mergedTextStyleVariableBindings, fontWeightForStyle }) {
  if (!preset) return node;
  const next = { ...node, variableBindings: mergedTextStyleVariableBindings(node, {}) };
  delete next.fontStyleVariableId; delete next.boundFontStyleVariableId;
  return { ...next, fontSize: preset.fontSize, lineHeight: preset.lineHeight, lineHeightUnit: 'PIXELS',
    fontStyle: preset.fontStyle, fontWeight: fontWeightForStyle(preset.fontStyle, node.fontWeight) };
}
