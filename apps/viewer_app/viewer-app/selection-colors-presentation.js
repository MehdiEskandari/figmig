const gradientLabels = Object.freeze({ GRADIENT_LINEAR: 'Linear', GRADIENT_RADIAL: 'Radial', GRADIENT_ANGULAR: 'Angular', GRADIENT_DIAMOND: 'Diamond' });
const string = value => typeof value === 'string' ? value : '';

/** Native-only primitive projection. The section model and resolveEntry port
 * retain usages, complete Style stacks, consumers and capabilities privately.
 * Nothing from their record objects is spread into this frozen UI DTO. */
export function createSelectionColorsPresentation({ rgbaParts, rgbaToHex, resolveEntry }) {
  if ([rgbaParts, rgbaToHex, resolveEntry].some(value => typeof value !== 'function')) throw new TypeError('Palette projection requires native ports');
  function row(entry) {
    const resolved = resolveEntry(entry) || {};
    const fallback = resolved.carrier !== true;
    const solid = entry.paintType === 'SOLID';
    const binding = entry.styleId ? 'style' : entry.variableId ? 'variable' : null;
    const token = rgbaToHex(entry.color).slice(1);
    const opacity = Number(((solid ? rgbaParts(entry.color).a : entry.opacity ?? 1) * 100).toFixed(2));
    const usageCount = new Set((entry.usages || []).map(usage => JSON.stringify([usage.owner, usage.nodeId]))).size;
    const label = binding === 'style' ? string(resolved.styleName) || entry.label
      : binding === 'variable' ? string(resolved.variableName) || entry.label
      : gradientLabels[entry.paintType] || token;
    const compact = /^([0-9A-F])\1([0-9A-F])\2([0-9A-F])\3$/.test(token) ? `${token[0]}${token[2]}${token[4]}` : token;
    const fallbackOpacity = Math.round(rgbaParts(entry.color).a * 100);
    const ariaLabel = binding === 'style' ? `Color Style ${label}`
      : binding === 'variable' ? `Color Variable ${label} with value #${fallback ? compact : token} · ${fallback ? fallbackOpacity : opacity}%`
      : solid ? `Solid color hex: ${token}${fallback && fallbackOpacity < 100 ? ` · ${fallbackOpacity}%` : ''}`
      : fallback ? `${gradientLabels[entry.paintType] || ''} gradient · ${fallbackOpacity}%` : `${entry.paintType.replace('GRADIENT_', '').toLowerCase()} gradient`;
    const selectLabel = binding === 'style' ? usageCount === 1 ? 'Select item using this style' : `Select ${usageCount} items using this style`
      : usageCount === 1 ? 'Select item using this color' : `Select ${usageCount} using this color`;
    const enabled = !fallback && resolved.editable === true;
    return Object.freeze({
      key: string(entry.key),
      id: JSON.stringify((entry.usages || []).map(usage => usage.key || JSON.stringify([usage.owner, usage.nodeId, usage.collection, usage.paintIndex])).sort()),
      fallback, binding, label: string(label), title: string(binding ? label : entry.label), ariaLabel, selectLabel,
      variableId: string(entry.variableId), styleId: string(entry.styleId),
      active: !fallback && resolved.active === true, libraryOpen: !fallback && resolved.libraryOpen === true,
      swatch: Object.freeze({ background: binding === 'style' && !fallback ? string(resolved.stackBackground) : string(entry.swatchBackground || entry.color),
        opacity: fallback || binding || solid ? 1 : entry.opacity ?? 1 }),
      hex: Object.freeze({ present: !fallback && !binding && solid, value: token, enabled: enabled && !binding && solid }),
      opacity: Object.freeze({ present: !fallback && !binding, value: String(opacity), enabled: enabled && !binding }),
      controls: Object.freeze({ picker: enabled, library: enabled && !binding, detach: enabled && !!binding,
        select: !fallback && resolved.selectable === true }),
    });
  }
  return Object.freeze({
    read(model) {
      if (!model) return null;
      return Object.freeze({
        title: 'Selection colors', utility: model.utility === true, connector: model.connector === true,
        rows: Object.freeze(model.entries.map(row)),
        disclosure: Object.freeze({ fixedOpen: model.options.fixedOpen === true, defaultOpen: model.options.defaultOpen !== false,
          semanticHeading: model.options.semanticHeading === true, headerActionsInsideToggle: model.options.headerActionsInsideToggle === true }),
        summary: model.summaryKind === 'none' ? null : Object.freeze({ title: string(model.summaryTitle) || null,
          backgrounds: Object.freeze(model.summaryEntries.map(entry => string(entry.swatchBackground || entry.color))), moreCount: model.moreCount }),
      });
    },
  });
}
