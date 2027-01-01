const channels = new Map([['red', 'r'], ['green', 'g'], ['blue', 'b'], ['hue', 'h'],
  ['saturation', 's'], ['brightness', 'b'], ['lightness', 'l']]);

/** Shared scalar-control policy. Capability and initial value come from the
 * captured presentation; this module never resolves a target or writes paint. */
export function paintEditorControlAllowed(view, intent) {
  if (!view) return false;
  if (intent.control === 'field') return intent.field === 'scale'
    ? view.media?.tileScale.visible === true && view.media.tileScale.enabled === true
    : view.color.visible && view.color.model.fields.some(field => field.key === (channels.get(intent.field) || intent.field) && field.enabled);
  if (['spectrum', 'hue', 'alpha'].includes(intent.control)) return view.color.visible && view.color[intent.control].enabled;
  if (['gradient-field', 'gradient-stop'].includes(intent.control)) return view.gradient?.stops.some(stop => stop.index === intent.stopIndex && stop.editable) === true;
  if (intent.control === 'media-adjustment') return view.media?.adjustments.some(field => field.key === intent.field && field.enabled) === true;
  if (intent.control === 'pattern-field') return view.pattern?.fields.some(field => field.key === intent.field && field.enabled) === true;
  return false;
}

export function paintEditorControlValue(view, control) {
  if (!control) return '';
  if (!view) return null;
  if (control.kind === 'field') return control.field === 'scale' ? String(view.media?.tileScale.value ?? '')
    : view.color.model.fields.find(field => field.key === (channels.get(control.field) || control.field))?.value ?? null;
  if (control.kind === 'gradient-field') {
    const stop = view.gradient?.stops.find(value => value.index === control.stopIndex);
    return stop ? ({ color: stop.hex, position: stop.positionLabel, opacity: stop.opacityLabel })[control.field] ?? null : null;
  }
  if (control.kind === 'media-adjustment') return String(view.media?.adjustments.find(field => field.key === control.field)?.value ?? '');
  if (control.kind === 'pattern-field') return view.pattern?.fields.find(field => field.key === control.field)?.value ?? null;
  return '';
}

export function paintEditorPureCommandAllowed(view, intent) {
  if (intent.command === 'select-tab') return view.tabs.some(tab => tab.value === intent.tab && tab.enabled);
  if (intent.command === 'paint-type') return view.paintType.options.some(row => row.value === intent.value && row.enabled)
    || view.gradient?.types.some(row => row.value === intent.value && row.enabled) === true;
  if (intent.command === 'blend') return view.blend.visible && view.blend.groups.flat().some(row => row.value === intent.value && row.enabled);
  if (intent.command === 'swatch') return view.swatches.visible && view.editable;
  if (intent.command === 'gradient-select') return view.gradient?.stops.some(stop => stop.index === intent.stopIndex && stop.editable) === true;
  if (intent.command === 'gradient-remove') return view.gradient?.stops.some(stop => stop.index === intent.stopIndex && stop.remove) === true;
  if (intent.command.startsWith('gradient-')) return view.gradient?.[intent.command.slice(9)] === true;
  if (intent.command === 'media-rotate') return view.media?.rotate === true;
  if (intent.command === 'media-mode') return view.media?.scaleOptions.some(row => row.value === intent.value && row.enabled) === true;
  if (intent.command === 'pattern-setting') return (intent.field === 'tile-type' ? view.pattern?.tileTypes : view.pattern?.anchors)
    ?.some(row => row.value === intent.value && row.enabled) === true;
  return false;
}
