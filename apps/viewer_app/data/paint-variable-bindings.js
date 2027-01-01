function variableAliasId(value) {
  if (typeof value === 'string') {
    return value.trim();
  }
  if (!value || typeof value !== 'object') {
    return '';
  }
  const direct = String(
    value.aliasId
    || value.id
    || value.variableId
    || value.variableAliasId
    || '',
  ).trim();
  return direct || variableAliasId(value.value);
}

function colorBindingEntry(binding) {
  const field = String(binding?.field || binding?.property || '').trim().toUpperCase();
  return field === 'COLOR' || field === 'PAINT_COLOR' || field === 'FILL_COLOR';
}

function colorObjectEntry([key]) {
  const normalized = String(key || '').trim().toLowerCase();
  return normalized === 'color' || normalized === 'paintcolor' || normalized === 'fillcolor';
}

/**
 * Returns the variable alias carried by a paint. `colorVariableId` is the
 * converter's canonical field; the remaining forms keep imported plugin/REST
 * records consumable without leaking those compatibility shapes into callers.
 */
export function paintColorVariableId(paint) {
  if (!paint || typeof paint !== 'object') {
    return '';
  }
  const direct = [
    paint.colorVariableId,
    paint.variableAliasId,
    paint.boundVariableId,
  ].map(variableAliasId).find(Boolean);
  if (direct) {
    return direct;
  }
  const boundColor = Object.entries(paint.boundVariables || {}).find(colorObjectEntry)?.[1];
  const objectBinding = Object.entries(
    Array.isArray(paint.variableBindings) ? {} : (paint.variableBindings || {}),
  ).find(colorObjectEntry)?.[1];
  const arrayBinding = Array.isArray(paint.variableBindings)
    ? paint.variableBindings.find(colorBindingEntry)
    : null;
  return [
    boundColor,
    objectBinding,
    arrayBinding?.value || arrayBinding,
    paint.colorVar,
    paint.variableId,
  ].map(variableAliasId).find(Boolean) || '';
}

function objectWithoutColorBinding(source) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    return source;
  }
  const entries = Object.entries(source).filter((entry) => !colorObjectEntry(entry));
  return entries.length ? Object.fromEntries(entries) : undefined;
}

/**
 * Detaches only the color binding and optionally materializes its currently
 * resolved value. Other paint bindings remain intact.
 */
export function paintWithoutColorVariableBinding(paint, resolvedColor) {
  if (!paint || typeof paint !== 'object') {
    return paint;
  }
  const nextPaint = { ...paint };
  delete nextPaint.colorVariableId;
  delete nextPaint.variableAliasId;
  delete nextPaint.boundVariableId;
  delete nextPaint.variableId;
  delete nextPaint.colorVar;

  if (Array.isArray(nextPaint.variableBindings)) {
    const remaining = nextPaint.variableBindings.filter((binding) => !colorBindingEntry(binding));
    nextPaint.variableBindings = remaining.length ? remaining : undefined;
  } else if (nextPaint.variableBindings && typeof nextPaint.variableBindings === 'object') {
    nextPaint.variableBindings = objectWithoutColorBinding(nextPaint.variableBindings);
  }
  if (nextPaint.boundVariables && typeof nextPaint.boundVariables === 'object') {
    nextPaint.boundVariables = objectWithoutColorBinding(nextPaint.boundVariables);
  }
  if (resolvedColor !== undefined && resolvedColor !== null && resolvedColor !== '') {
    nextPaint.color = resolvedColor;
  }
  return nextPaint;
}
