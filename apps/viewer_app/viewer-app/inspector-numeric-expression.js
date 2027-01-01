// Inspector input is authored text, never executable JavaScript. Consume the
// whole expression so URLs, partial exponents and trailing junk cannot become
// geometry merely because they contain a numeric prefix.
export function parseInspectorNumericExpression(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || value.length > 512) return null;
  const source = value.trim().replace(/,/g, '.');
  if (!source) return null;

  const tokens = [];
  const tokenPattern = /\s*(?:(\d+(?:\.\d*)?|\.\d+)(?:e([+-]?\d+))?|(px|%|°)|([+*/^()-]))/iy;
  let offset = 0;
  let unit = '';
  while (offset < source.length) {
    if (tokens.length >= 128) return null;
    tokenPattern.lastIndex = offset;
    const match = tokenPattern.exec(source);
    if (!match) return null;
    offset = tokenPattern.lastIndex;
    if (match[1] !== undefined) {
      const number = Number(match[1] + (match[2] === undefined ? '' : `e${match[2]}`));
      if (!Number.isFinite(number)) return null;
      tokens.push({ kind: 'number', value: number });
    } else if (match[3]) {
      const nextUnit = match[3].toLowerCase();
      // Unit conversion belongs to the field. Do not silently mix dimensions.
      if (unit && unit !== nextUnit) return null;
      unit = nextUnit;
      tokens.push({ kind: 'unit' });
    } else {
      tokens.push({ kind: match[4] });
    }
  }

  let cursor = 0;
  let depth = 0;
  const take = (kind) => tokens[cursor]?.kind === kind && (++cursor, true);
  const finite = (number) => Number.isFinite(number) ? number : null;

  function primary() {
    let number;
    if (take('(')) {
      number = sum();
      if (!take(')')) return null;
    } else if (tokens[cursor]?.kind === 'number') {
      number = tokens[cursor++].value;
    } else {
      return null;
    }
    take('unit');
    return number;
  }

  function unary() {
    if (++depth > 32) return null;
    let number;
    if (take('+')) {
      number = unary();
    } else if (take('-')) {
      const operand = unary();
      number = operand === null ? null : -operand;
    } else {
      number = primary();
      if (number !== null && take('^')) {
        const exponent = unary();
        number = exponent === null ? null : finite(number ** exponent);
      }
    }
    depth--;
    return number;
  }

  function product() {
    let number = unary();
    while (number !== null && ['*', '/'].includes(tokens[cursor]?.kind)) {
      const operator = tokens[cursor++].kind;
      const operand = unary();
      if (operand === null || (operator === '/' && operand === 0)) return null;
      number = finite(operator === '*' ? number * operand : number / operand);
    }
    return number;
  }

  function sum() {
    let number = product();
    while (number !== null && ['+', '-'].includes(tokens[cursor]?.kind)) {
      const operator = tokens[cursor++].kind;
      const operand = product();
      if (operand === null) return null;
      number = finite(operator === '+' ? number + operand : number - operand);
    }
    return number;
  }

  const result = sum();
  return cursor === tokens.length ? result : null;
}
