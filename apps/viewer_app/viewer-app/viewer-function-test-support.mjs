import assert from 'node:assert/strict';
import { parseAst } from 'rolldown/parseAst';

let cachedSource;
let declarations;
let methodCalls;
let factoryCalls;

function indexSource(source) {
  if (source !== cachedSource) {
    declarations = new Map();
    methodCalls = [];
    factoryCalls = [];
    const pending = [parseAst(source)];
    while (pending.length) {
      const node = pending.pop();
      if (!node || typeof node !== 'object') continue;
      if (node.type === 'FunctionDeclaration' && node.id) {
        const entries = declarations.get(node.id.name) || [];
        entries.push(source.slice(node.start, node.end));
        declarations.set(node.id.name, entries);
      }
      if (node.type === 'CallExpression' && node.callee?.type === 'MemberExpression') methodCalls.push(node);
      if (node.type === 'CallExpression' && node.callee?.type === 'Identifier') factoryCalls.push(node);
      for (const value of Object.values(node)) {
        if (Array.isArray(value)) pending.push(...value);
        else if (value && typeof value === 'object') pending.push(value);
      }
    }
    cachedSource = source;
  }
}

/** Extract one actual declaration, without borrowing the following function
 * as an endpoint. Reject duplicate names instead of silently changing scope. */
export function viewerFunctionSource(source, name) {
  indexSource(source);
  const matches = declarations.get(name) || [];
  assert.equal(matches.length, 1, `Expected one installed declaration: ${name}`);
  return matches[0];
}

/** Inspect one installed subscriber without including neighboring writers. */
export function viewerMethodCallSource(source, object, method, firstArgument, { inlineCallback = false } = {}) {
  indexSource(source);
  const matches = methodCalls.filter(node => node.callee.object?.type === 'Identifier'
    && node.callee.object.name === object && node.callee.property?.name === method
    && node.arguments[0]?.value === firstArgument
    && (!inlineCallback || ['ArrowFunctionExpression', 'FunctionExpression'].includes(node.arguments[1]?.type)));
  assert.equal(matches.length, 1, `Expected one installed call: ${object}.${method}(${firstArgument})`);
  return source.slice(matches[0].start, matches[0].end);
}

/** Extract a concrete installed factory port without adjacent object methods. */
export function viewerFactoryPortSource(source, factory, port) {
  indexSource(source);
  const calls = factoryCalls.filter(node => node.callee.name === factory
    && node.arguments[0]?.type === 'ObjectExpression');
  assert.equal(calls.length, 1, `Expected one installed factory: ${factory}`);
  const ports = calls[0].arguments[0].properties.filter(node => node.key?.name === port);
  assert.equal(ports.length, 1, `Expected one installed port: ${factory}.${port}`);
  const property = ports[0];
  return property.method ? `function ${source.slice(property.start, property.end)}`
    : source.slice(property.value.start, property.value.end);
}
