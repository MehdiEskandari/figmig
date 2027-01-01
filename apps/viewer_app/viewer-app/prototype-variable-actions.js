const MAX_EXPRESSION_DEPTH = 32;

function normalizedType(value) {
  const type = String(value || '').trim().toUpperCase();
  return type === 'NUMBER' ? 'FLOAT' : type;
}

function finiteNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function rgbaString(value) {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object') return '';
  const scale = Math.max(
    Number(value.r) || 0,
    Number(value.g) || 0,
    Number(value.b) || 0,
  ) <= 1 ? 255 : 1;
  const alpha = Math.max(0, Math.min(1, Number(value.a ?? 1)));
  return `rgba(${Math.round((Number(value.r) || 0) * scale)}, ${Math.round((Number(value.g) || 0) * scale)}, ${Math.round((Number(value.b) || 0) * scale)}, ${alpha})`;
}

export function prototypeVariableRecordValue(record) {
  if (record === null || typeof record === 'undefined') return null;
  if (typeof record !== 'object') return record;
  if (typeof record.boolValue === 'boolean') return record.boolValue;
  if (Number.isFinite(Number(record.numberValue))) return Number(record.numberValue);
  if (typeof record.stringValue === 'string') return record.stringValue;
  if (record.color) return rgbaString(record.color);
  if (typeof record.value === 'boolean' || typeof record.value === 'number' || typeof record.value === 'string') {
    return record.value;
  }
  return null;
}

export function prototypeVariableExpressionLabel(data, options = {}, depth = 0) {
  if (depth > MAX_EXPRESSION_DEPTH || data === null || typeof data === 'undefined') return '';
  if (typeof data !== 'object') return String(data);
  const type = normalizedType(data.type || data.dataType);
  const aliasId = String(data.aliasId || data.id || data.value?.aliasId || '').trim();
  if ((type === 'ALIAS' || type === 'VARIABLE_ALIAS' || aliasId) && aliasId) {
    return String(options.resolveVariableName?.(aliasId) || aliasId);
  }
  const expression = data.expression || data.expressionValue || data.value?.expressionValue;
  if (type === 'EXPRESSION' || expression) {
    const fn = normalizedType(expression?.function || expression?.expressionFunction);
    const argumentData = expression?.arguments || expression?.expressionArguments || [];
    const args = (Array.isArray(argumentData) ? argumentData : [])
      .map((argument) => prototypeVariableExpressionLabel(argument, options, depth + 1));
    const binaryOperator = new Map([
      ['ADDITION', '+'],
      ['SUBTRACTION', '-'],
      ['MULTIPLY', '*'],
      ['MULTIPLICATION', '*'],
      ['DIVIDE', '/'],
      ['DIVISION', '/'],
      ['EQUALS', '=='],
      ['NOT_EQUAL', '!='],
      ['LESS_THAN', '<'],
      ['LESS_THAN_OR_EQUAL', '≤'],
      ['GREATER_THAN', '>'],
      ['GREATER_THAN_OR_EQUAL', '≥'],
      ['AND', 'and'],
      ['OR', 'or'],
    ]).get(fn);
    if (binaryOperator) return args.filter(Boolean).join(` ${binaryOperator} `);
    if (fn === 'NOT') return args[0] ? `not ${args[0]}` : '';
    if (fn === 'NEGATE') return args[0] ? `-${args[0]}` : '';
    if (fn === 'STRINGIFY') return args[0] || '';
    if (fn === 'TERNARY') return args.length >= 3 ? `${args[0]} ? ${args[1]} : ${args[2]}` : '';
    return args.find(Boolean) || '';
  }
  const value = prototypeVariableRecordValue(data);
  if (value === true) return 'True';
  if (value === false) return 'False';
  return value === null || typeof value === 'undefined' ? '' : String(value);
}

export function prototypeConditionalPlaybackAction(parentAction, nestedAction) {
  if (!parentAction || !nestedAction) return nestedAction;
  const parentNavigationType = normalizedType(parentAction.navigationType);
  const nestedNavigationType = normalizedType(nestedAction.navigationType);
  const parentDestinationId = String(parentAction.destinationId || '');
  const nestedDestinationId = String(nestedAction.destinationId || '');
  if (
    !parentNavigationType
    || parentNavigationType !== nestedNavigationType
    || !parentDestinationId
    || parentDestinationId !== nestedDestinationId
  ) {
    return nestedAction;
  }
  const inherited = {};
  for (const key of [
    'transitionType',
    'transitionDuration',
    'easingType',
    'easingFunction',
    'springFunction',
    'direction',
    'transitionShouldSmartAnimate',
    'transitionShouldMatchLayers',
  ]) {
    if (
      !Object.prototype.hasOwnProperty.call(nestedAction, key)
      && Object.prototype.hasOwnProperty.call(parentAction, key)
    ) {
      inherited[key] = parentAction[key];
    }
  }
  return Object.keys(inherited).length ? { ...nestedAction, ...inherited } : nestedAction;
}

export function prototypeVariableDataForLiteral(resolvedType, value) {
  const type = normalizedType(resolvedType);
  if (type === 'BOOLEAN') {
    return { type, resolvedType: type, boolValue: value === true || String(value).toLowerCase() === 'true' };
  }
  if (type === 'FLOAT') {
    return { type, resolvedType: type, numberValue: finiteNumber(value) };
  }
  if (type === 'COLOR') {
    return { type, resolvedType: type, color: rgbaString(value) || 'rgba(0, 0, 0, 1)' };
  }
  return { type: 'STRING', resolvedType: 'STRING', stringValue: String(value ?? '') };
}

function inferredResolvedType(data, value) {
  const explicit = normalizedType(data?.resolvedType || data?.resolvedDataType || data?.type || data?.dataType);
  if (explicit && explicit !== 'ALIAS' && explicit !== 'VARIABLE_ALIAS' && explicit !== 'EXPRESSION') {
    return explicit;
  }
  if (typeof value === 'boolean') return 'BOOLEAN';
  if (typeof value === 'number') return 'FLOAT';
  if (typeof data?.color === 'string' || data?.colorValue) return 'COLOR';
  return 'STRING';
}

function compareValues(left, right) {
  if (typeof left === 'number' && typeof right === 'number') {
    return left - right;
  }
  return String(left ?? '').localeCompare(String(right ?? ''));
}

function expressionScalar(data, options, depth, seen) {
  const expression = data?.expression || data?.expressionValue || data?.value?.expressionValue;
  const fn = normalizedType(expression?.function || expression?.expressionFunction);
  const argumentData = expression?.arguments || expression?.expressionArguments || [];
  const args = (Array.isArray(argumentData) ? argumentData : [])
    .map((argument) => prototypeVariableScalar(argument, options, depth + 1, seen));
  const left = args[0];
  const right = args[1];

  if (fn === 'ADDITION') {
    return typeof left === 'string' || typeof right === 'string'
      ? `${left ?? ''}${right ?? ''}`
      : finiteNumber(left) + finiteNumber(right);
  }
  if (fn === 'SUBTRACTION') return finiteNumber(left) - finiteNumber(right);
  if (fn === 'MULTIPLY' || fn === 'MULTIPLICATION') return finiteNumber(left) * finiteNumber(right);
  if (fn === 'DIVIDE' || fn === 'DIVISION') {
    const divisor = finiteNumber(right);
    return divisor === 0 ? 0 : finiteNumber(left) / divisor;
  }
  if (fn === 'EQUALS') return Object.is(left, right) || left === right;
  if (fn === 'NOT_EQUAL') return !(Object.is(left, right) || left === right);
  if (fn === 'LESS_THAN') return compareValues(left, right) < 0;
  if (fn === 'LESS_THAN_OR_EQUAL') return compareValues(left, right) <= 0;
  if (fn === 'GREATER_THAN') return compareValues(left, right) > 0;
  if (fn === 'GREATER_THAN_OR_EQUAL') return compareValues(left, right) >= 0;
  if (fn === 'AND') return args.every(Boolean);
  if (fn === 'OR') return args.some(Boolean);
  if (fn === 'NOT') return !left;
  if (fn === 'NEGATE') return -finiteNumber(left);
  if (fn === 'IS_TRUTHY') return Boolean(left);
  if (fn === 'STRINGIFY') return String(left ?? '');
  if (fn === 'TERNARY') return left ? args[1] : args[2];
  if (fn === 'VAR_MODE_LOOKUP') return left;
  return left ?? null;
}

export function prototypeVariableScalar(data, options = {}, depth = 0, seen = new Set()) {
  if (depth > MAX_EXPRESSION_DEPTH || data === null || typeof data === 'undefined') return null;
  if (typeof data !== 'object') return data;
  const type = normalizedType(data.type || data.dataType);
  const aliasId = String(data.aliasId || data.id || data.value?.aliasId || '').trim();
  if ((type === 'ALIAS' || type === 'VARIABLE_ALIAS' || aliasId) && aliasId) {
    if (seen.has(aliasId)) return null;
    const nextSeen = new Set(seen);
    nextSeen.add(aliasId);
    const resolved = options.resolveVariable?.(aliasId, nextSeen);
    return prototypeVariableScalar(resolved, options, depth + 1, nextSeen);
  }
  if (type === 'EXPRESSION' || data.expression || data.expressionValue || data.value?.expressionValue) {
    return expressionScalar(data, options, depth, seen);
  }
  return prototypeVariableRecordValue(data);
}

export function prototypeVariableValueRecord(data, options = {}) {
  const scalar = prototypeVariableScalar(data, options);
  const type = inferredResolvedType(data, scalar);
  return prototypeVariableDataForLiteral(type, scalar);
}

export function prototypeConditionIsTruthy(data, options = {}) {
  return Boolean(prototypeVariableScalar(data, options));
}

export function prototypeConditionalActions(action, options = {}) {
  const blocks = Array.isArray(action?.conditionalBlocks)
    ? action.conditionalBlocks
    : [];
  let fallback = [];
  for (const block of blocks) {
    const actions = Array.isArray(block?.actions) ? block.actions : [];
    if (!block?.condition) {
      fallback.push(...actions);
      continue;
    }
    if (prototypeConditionIsTruthy(block.condition, options)) {
      return actions;
    }
  }
  return fallback;
}

export function prototypeActionOwnsConditionalBlocks(action) {
  return Array.isArray(action?.conditionalBlocks) && action.conditionalBlocks.length > 0;
}

export function prototypeConditionalBranchActions(action, options = {}) {
  return prototypeActionOwnsConditionalBlocks(action)
    ? prototypeConditionalActions(action, options)
    : null;
}

export function prototypeVariableColor(record) {
  const value = prototypeVariableRecordValue(record);
  return normalizedType(record?.resolvedType || record?.type) === 'COLOR'
    ? rgbaString(record?.color || value)
    : '';
}
