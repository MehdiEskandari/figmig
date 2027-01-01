import { pickerHsv, pickerPointerHsv } from './color-model-data.js';
import { documentRecordsEquivalent } from '../core/document-records.js';
import { paintWithoutColorVariableBinding } from '../data/paint-variable-bindings.js';
import { imagePaintForScaleMode, imagePaintForTileScalePercent, imagePaintAfterQuarterTurn } from './image-paint-editor-lifecycle.js';
import { parseInspectorNumericExpression } from './inspector-numeric-expression.js';

const channels = { red: 'r', green: 'g', blue: 'b', hue: 'h', saturation: 's', brightness: 'b', lightness: 'l' };
const adjustments = new Set(['exposure', 'contrast', 'saturation', 'temperature', 'tint', 'highlights', 'shadows']);
const numeric = value => Number.parseFloat(String(value || '').replace(/[^0-9+-.]/g, ''));
const invalid = paint => Object.freeze({ valid: false, changed: false, nextPaint: paint });

/** Pure native-only paint plans. Captured records/slots, capability, transaction,
 * installation, history, source/style detachment and UI lifetime remain outside.
 *
 * value(paint, typedControl, scalarValue, context) / command(paint, typedCommand,
 * context) return {valid,changed,nextPaint,activeGradientStop?}. nextPaint may
 * share untouched metadata with the captured paint; NEVER bridge it to React.
 * valid means recognized native value policy, not permission or commit success.
 *
 * context: collection, model, activeGradientStop, gradientStopIndex and optional
 * modelValues (typed field keys, scalar drafts for all displayed model siblings).
 * Without modelValues, siblings use the native displayed channel values. A
 * nested picker always carries the PARENT gradient paint and gradientStopIndex.
 * Pointer inputs: spectrum={x,y} fractions with y top-down; hue/alpha/gradient
 * stop are fractions. Native host measures 12px hue/alpha gutters before calling.
 *
 * Helpers are the existing native color, gradient and media policy, injected
 * without selectedNode/state/DOM. No color or affine math is reimplemented here.
 * UI-only commands, definitions/bindings, uploads, eyedropper, contrast backdrop,
 * crop sessions, media reset/flip and gradient angle/scale are unsupported here.
 */
export function createPaintEditorValues(deps) {
  const { utils, rgbaParts, rgbaFromParts, rgbToHsv, hsvToRgb, paintDisplayColor,
    gradientStopsForPaint, paintWithGradientStops, defaultPaintForType,
    defaultGradientCompanionColor, gradientStopColorAtPosition, gradientStopInsertIndex,
    gradientHandlePositionPoints, normalizedGradientHandleTriplet, gradientPaintTransformForType,
    mediaAdjustmentPatch, normalizeLayoutGuide } = deps;
  const clamp = utils.clamp;
  const result = (paint, nextPaint, extra = {}) => Object.freeze({ valid: true,
    changed: !documentRecordsEquivalent(paint, nextPaint), nextPaint, ...extra });
  const nestedIndex = context => Number.isInteger(context.gradientStopIndex) ? context.gradientStopIndex : null;
  function stop(paint, index, mutate) {
    const stops = gradientStopsForPaint(paint);
    const safe = clamp(Number.isInteger(index) ? index : 0, 0, Math.max(stops.length - 1, 0));
    stops[safe] = mutate({ ...stops[safe] });
    return paintWithGradientStops(paint, stops);
  }
  function color(paint, nextColor, context, alpha) {
    if (context.collection === 'layoutGrids') {
      const before = rgbaParts(normalizeLayoutGuide(paint).color);
      const after = { ...rgbaParts(nextColor), a: typeof alpha === 'number' ? clamp(alpha, 0, 1) : before.a };
      return documentRecordsEquivalent(before, after) ? paint : paintWithoutColorVariableBinding(paint, rgbaFromParts(after));
    }
    const index = nestedIndex(context);
    if (index !== null) return stop(paint, index, current => ({ ...current,
      color: rgbaFromParts({ ...rgbaParts(nextColor), a: typeof alpha === 'number'
        ? clamp(alpha, 0, 1) : rgbaParts(current.color || 'rgba(255,255,255,1)').a }),
    }));
    const next = paintWithoutColorVariableBinding(paint, nextColor);
    for (const key of ['stops', 'gradientStops']) if (Array.isArray(next[key]) && next[key].length) {
      const active = clamp(Number(context.activeGradientStop) || 0, 0, next[key].length - 1);
      next[key] = next[key].map((entry, index) => index === active ? { ...entry, color: nextColor } : entry);
    }
    return next;
  }
  function displayedColor(paint, context) {
    const index = nestedIndex(context);
    if (index === null && context.collection === 'layoutGrids') return normalizeLayoutGuide(paint).color;
    return index === null ? paintDisplayColor(paint, 'rgba(255,255,255,1)')
      : gradientStopsForPaint(paint)[index]?.color || paintDisplayColor(paint, 'rgba(255,255,255,1)');
  }
  function opacity(paint, value, context) {
    if (context.collection === 'layoutGrids') {
      const parts = rgbaParts(normalizeLayoutGuide(paint).color);
      return parts.a === value ? paint : { ...paint, color: rgbaFromParts({ ...parts, a: value }) };
    }
    if (nestedIndex(context) !== null) return stop(paint, nestedIndex(context), current => ({ ...current,
      color: rgbaFromParts({ ...rgbaParts(current.color || 'rgba(255,255,255,1)'), a: value }) }));
    return { ...paint, opacity: value };
  }
  function channelColor(paint, field, value, context) {
    const model = context.model || 'hex';
    if (!['rgb', 'hsl', 'hsb'].includes(model)) return null;
    const rgb = rgbaParts(displayedColor(paint, context)), hsv = pickerHsv(rgb, context.pickerPosition, rgbToHsv), hsl = utils.rgbToHsl(rgb);
    const defaults = model === 'rgb' ? { red: rgb.r, green: rgb.g, blue: rgb.b }
      : model === 'hsl' ? { hue: Math.round(hsl.s ? hsl.h : hsv.h), saturation: Math.round(hsl.s * 100), lightness: Math.round(hsl.l * 100) }
        : { hue: Math.round(hsv.h), saturation: Math.round(hsv.s * 100), brightness: Math.round(hsv.v * 100) };
    if (!Object.hasOwn(defaults, field)) return null;
    const fields = { ...defaults, ...context.modelValues, [field]: value };
    const number = key => Number.parseFloat(String(fields[key] ?? '').replace(/[^0-9.+-]/g, ''));
    if (model === 'rgb') return { r: clamp(Math.round(number('red')) || 0, 0, 255),
      g: clamp(Math.round(number('green')) || 0, 0, 255), b: clamp(Math.round(number('blue')) || 0, 0, 255) };
    const hue = ((Math.round(number('hue')) || 0) % 360 + 360) % 360;
    const saturation = clamp((number('saturation') || 0) / 100, 0, 1);
    if (model === 'hsl') {
      const rgb = utils.hslToRgb(hue, saturation, clamp((number('lightness') || 0) / 100, 0, 1));
      return { ...rgb, hsv: { ...rgbToHsv(rgb), h: hue } };
    }
    const brightness = clamp((number('brightness') || 0) / 100, 0, 1);
    return { ...hsvToRgb(hue, saturation, brightness), hsv: { h: hue, s: saturation, v: brightness } };
  }
  function position(paint, index, value) {
    const stops = gradientStopsForPaint(paint);
    const safe = clamp(Number.isInteger(index) ? index : 0, 0, stops.length - 1);
    const moved = { ...stops[safe], position: clamp(value, 0, 1) };
    stops.splice(safe, 1);
    const activeGradientStop = gradientStopInsertIndex(stops, moved.position);
    stops.splice(activeGradientStop, 0, moved);
    return result(paint, paintWithGradientStops(paint, stops), { activeGradientStop });
  }
  function value(paint, control, input, context = {}) {
    if (!paint || typeof paint !== 'object' || !control) return invalid(paint);
    if (control.kind === 'gradient-stop') return Number.isInteger(control.stopIndex) && Number.isFinite(input)
      ? position(paint, control.stopIndex, input) : invalid(paint);
    if (control.kind === 'gradient-field') {
      if (!Number.isInteger(control.stopIndex)) return invalid(paint);
      if (control.field === 'position') return position(paint, control.stopIndex, clamp((numeric(input) || 0) / 100, 0, 1));
      if (control.field === 'opacity') return result(paint, opacity(paint, clamp((numeric(input) || 0) / 100, 0, 1), { gradientStopIndex: control.stopIndex }));
      if (control.field === 'color') return value(paint, { kind: 'field', field: 'hex' }, input, { ...context, collection: 'fills', gradientStopIndex: control.stopIndex });
      return invalid(paint);
    }
    if (['spectrum', 'hue', 'alpha'].includes(control.kind)) {
      if (control.kind === 'spectrum' ? !Number.isFinite(input?.x) || !Number.isFinite(input?.y) : !Number.isFinite(input)) return invalid(paint);
      if (control.kind === 'alpha') return result(paint, opacity(paint, clamp(input, 0, 1), context));
      const current = rgbaParts(displayedColor(paint, context));
      const hsv = pickerPointerHsv(pickerHsv(current, context.pickerPosition, rgbToHsv), control.kind, input, clamp);
      const rgb = hsvToRgb(hsv.h, hsv.s, hsv.v);
      const next = rgb.r === current.r && rgb.g === current.g && rgb.b === current.b
        ? paint : color(paint, rgbaFromParts({ ...rgb, a: 1 }), context, current.a);
      return result(paint, next, { pickerPosition: { ...rgb, hsv } });
    }
    if (control.kind === 'media-adjustment') {
      const parsed = Number.parseFloat(String(input || '0'));
      return Number.isFinite(parsed) && adjustments.has(control.field)
        ? result(paint, mediaAdjustmentPatch(paint, control.field, parsed)) : invalid(paint);
    }
    if (control.kind === 'pattern-field') {
      const parsed = numeric(input);
      if (!Number.isFinite(parsed)) return invalid(paint);
      if (control.field === 'scale') return result(paint, { ...paint, patternScale: clamp(parsed / 100, .01, 10) });
      if (control.field === 'spacing-x' || control.field === 'spacing-y') {
        const axis = control.field.at(-1);
        return result(paint, { ...paint, [axis === 'x' ? 'patternSpacingX' : 'patternSpacingY']: parsed,
          patternSpacing: { ...paint.patternSpacing, [axis]: parsed } });
      }
      return invalid(paint);
    }
    if (control.kind !== 'field') return invalid(paint);
    const field = control.field;
    if (field === 'scale' || field === 'rotation') {
      const parsed = numeric(input);
      return Number.isFinite(parsed) ? result(paint, field === 'scale' ? imagePaintForTileScalePercent(paint, clamp(parsed, 1, 1000))
        : { ...paint, imageTransformRotation: parsed }) : invalid(paint);
    }
    if (field === 'opacity') {
      const parsed = context.collection === 'layoutGrids' ? parseInspectorNumericExpression(input) : numeric(input) || 0;
      return Number.isFinite(parsed) ? result(paint, opacity(paint, clamp(parsed, 0, 100) / 100, context)) : invalid(paint);
    }
    if (field === 'hex') {
      const raw = String(input || '').trim().replace(/^#/, '');
      if (!/^[0-9a-f]{3}([0-9a-f]{3})?$/i.test(raw)) return invalid(paint);
      return result(paint, color(paint, utils.parseColorString(`#${raw}`, paintDisplayColor(paint, 'rgba(255,255,255,1)')), context));
    }
    if (field === 'css') {
      const parsed = utils.parseColorString(String(input || '').trim(), null);
      if (!parsed) return invalid(paint);
      const parts = rgbaParts(parsed), alpha = clamp(parts.a ?? 1, 0, 1);
      const next = color(paint, rgbaFromParts({ r: parts.r, g: parts.g, b: parts.b, a: 1 }), context, alpha);
      return result(paint, nestedIndex(context) === null && context.collection !== 'layoutGrids' ? { ...next, opacity: alpha } : next);
    }
    if (Object.hasOwn(channels, field)) {
      const parts = channelColor(paint, field, input, context);
      if (!parts) return invalid(paint);
      // A present sibling opacity input is authoritative for nested models.
      const alpha = context.modelValues && Object.hasOwn(context.modelValues, 'opacity')
        ? clamp((numeric(context.modelValues.opacity) || 0) / 100, 0, 1)
        : nestedIndex(context) !== null
          ? Math.round(clamp(rgbaParts(displayedColor(paint, context)).a ?? 1, 0, 1) * 100) / 100
          : undefined;
      const { hsv, ...rgb } = parts;
      return result(paint, color(paint, rgbaFromParts({ ...rgb, a: 1 }), context, alpha),
        hsv ? { pickerPosition: parts } : {});
    }
    return invalid(paint);
  }
  function command(paint, input, context = {}) {
    if (!paint || typeof paint !== 'object' || !input) return invalid(paint);
    if (input.kind === 'paint-type') return context.collection === 'layoutGrids'
      ? String(input.value).toUpperCase() === 'SOLID' ? result(paint, paint) : invalid(paint)
      : result(paint, defaultPaintForType(input.value, paint), { activeGradientStop: 0 });
    if (input.kind === 'blend') return result(paint, { ...paint, blendMode: String(input.value || 'NORMAL').toUpperCase() });
    if (input.kind === 'swatch') {
      if (!input.color) return invalid(paint);
      // Native swatch opacity intentionally uses || 1, including an explicit 0.
      const alpha = clamp(Number.parseFloat(String(input.opacity ?? 1)) || 1, 0, 1);
      // React supplies a CSS hex token, while native swatch datasets contain
      // bare hex. Normalize one optional prefix before the shared color parser.
      const hex = String(input.color).trim().replace(/^#/, '');
      const parsed = utils.parseColorString(`#${hex}`, paint.color || 'rgba(255,255,255,1)');
      const next = color(paint, nestedIndex(context) === null ? parsed
        : utils.parseColorString(`#${hex}`, 'rgba(255,255,255,1)'), context, alpha);
      return result(paint, nestedIndex(context) === null && context.collection !== 'layoutGrids' ? { ...next, opacity: alpha } : next);
    }
    if (input.kind === 'media-mode') {
      const mode = String(input.value || 'FILL').toUpperCase();
      return result(paint, { ...imagePaintForScaleMode(paint, mode), scaleMode: mode, imageScaleMode: mode });
    }
    if (input.kind === 'media-rotate') return result(paint, imagePaintAfterQuarterTurn(paint, 1));
    if (input.kind === 'pattern-setting') {
      if (input.field === 'tile-type') {
        const tile = input.value === 'HEXAGONAL' ? 'HEXAGONAL' : 'RECTANGULAR';
        return result(paint, { ...paint, pattern: 'TILE', patternTileType: tile, patternTile: tile });
      }
      if (input.field === 'anchor') return result(paint, { ...paint, patternAnchor: input.value });
      return invalid(paint);
    }
    const stops = input.kind?.startsWith('gradient-') ? gradientStopsForPaint(paint) : null;
    if (!stops) return invalid(paint);
    const active = clamp(Number(context.activeGradientStop) || 0, 0, Math.max(stops.length - 1, 0));
    if (input.kind === 'gradient-add') {
      if (stops.length === 1 && !Number.isFinite(input.position)) {
        const anchor = stops[0], nextPosition = Number(anchor.position) >= .5 ? 0 : 1;
        const index = gradientStopInsertIndex(stops, nextPosition);
        stops.splice(index, 0, { position: nextPosition, color: defaultGradientCompanionColor(anchor.color) });
        return result(paint, paintWithGradientStops(paint, stops), { activeGradientStop: index });
      }
      const anchor = stops[active] || stops[0], next = stops[active + 1] || stops[active - 1] || anchor;
      const fallback = next !== anchor ? (Number(anchor.position || 0) + Number(next.position || 0)) / 2 : Number(anchor.position || 0) + .12;
      const nextPosition = clamp(Number.isFinite(input.position) ? input.position : fallback, 0, 1);
      const index = gradientStopInsertIndex(stops, nextPosition);
      stops.splice(index, 0, { position: nextPosition, color: gradientStopColorAtPosition(stops, nextPosition, anchor.color || 'rgba(255,255,255,1)') });
      return result(paint, paintWithGradientStops(paint, stops), { activeGradientStop: index });
    }
    if (input.kind === 'gradient-remove') {
      const index = clamp(Number.isInteger(input.stopIndex) ? input.stopIndex : 0, 0, stops.length - 1);
      if (stops.length <= 1) return result(paint, paint, { activeGradientStop: index });
      stops.splice(index, 1);
      return result(paint, paintWithGradientStops(paint, stops), { activeGradientStop: clamp(index, 0, stops.length - 1) });
    }
    if (input.kind === 'gradient-reverse') return result(paint, paintWithGradientStops(paint,
      stops.map(stop => ({ ...stop, position: clamp(1 - (stop.position ?? 0), 0, 1) }))), { activeGradientStop: stops.length - 1 - active });
    if (input.kind === 'gradient-rotate') {
      const type = String(paint.type || 'GRADIENT_LINEAR').toUpperCase();
      const handles = normalizedGradientHandleTriplet(gradientHandlePositionPoints(paint), type);
      // Preserve native zero fallbacks; do not silently replace || with ??.
      const center = type === 'GRADIENT_LINEAR' ? { x: ((Number(handles[0]?.x) || 0) + (Number(handles[1]?.x) || 1)) / 2,
        y: ((Number(handles[0]?.y) || .5) + (Number(handles[1]?.y) || .5)) / 2 } : handles[0] || { x: .5, y: .5 };
      const rotate = point => ({ x: center.x - ((Number(point?.y) || 0) - center.y), y: center.y + ((Number(point?.x) || 0) - center.x) });
      const from = type === 'GRADIENT_LINEAR' ? rotate(handles[0] || { x: 0, y: .5 }) : center;
      const to = rotate(handles[1] || { x: 1, y: .5 });
      const cross = handles[2] ? rotate(handles[2]) : { x: from.x, y: to.y };
      const nextHandles = normalizedGradientHandleTriplet([from, to, cross], type);
      const transform = gradientPaintTransformForType(type, nextHandles);
      const next = paintWithGradientStops(paint, stops);
      return result(paint, transform ? { ...next, transform, gradientHandlePositions: nextHandles } : next);
    }
    return invalid(paint);
  }
  return Object.freeze({ value, command });
}
