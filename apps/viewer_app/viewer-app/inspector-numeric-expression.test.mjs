import assert from 'node:assert/strict';
import test from 'node:test';
import { parseInspectorNumericExpression as parse } from './inspector-numeric-expression.js';

test('numeric expressions match the live width-field arithmetic and decimal-comma evidence', () => {
  for (const [text, value] of [
    ['300/2', 150], ['(150+3)*2', 306], ['2^3^2', 512],
    ['-2^2+10', 6], ['30px+2', 32], ['1,000', 1], ['1,5', 1.5],
    [' 300 ', 300], ['300+2*3', 306], ['(300+2)*3', 906],
  ]) assert.equal(parse(text), value, text);
});

test('signed decimals, exponents and existing field display units remain usable', () => {
  for (const [text, value] of [
    ['-.5', -0.5], ['+0.25', 0.25], ['1.', 1], ['-369', -369],
    ['1e2', 100], ['1.5E-2', 0.015], ['2^-2', 0.25], ['(-2)^2', 4],
    ['100%', 100], ['-15°', -15], ['2.5px', 2.5], ['(100+20)%', 120],
    ['30 px / 2', 15], ['(10px + 20px)/2', 15], [0, 0], [-0.5, -0.5],
  ]) assert.equal(parse(text), value, String(text));
});

test('malformed and incomplete authored input never yields a numeric prefix', () => {
  for (const text of [
    '', ' ', '-', '+', '.', '-.', '+.', '300/', '300+', '1e', '1e+',
    'http://127.0.0.1:8123/', 'width: 300', '300 + junk', 'size300',
    '300foo', '300pxfoo', '10.20.30', '10,20,30', '1 2', '2(3)',
    '(1+2', '1+2)', '()', '1**2', '1//2', '1px%', '10%+2px',
    'NaN', 'Infinity', '0x10', '1_000', 'Math.PI', 'Mixed+100',
    null, undefined, true, [], {},
  ]) assert.equal(parse(text), null, String(text));
});

test('nonfinite arithmetic and zero divisors cannot enter scene records', () => {
  for (const text of [
    '1/0', '0/0', '1/-0', '1/(2-2)', '1e999', '1e308*2',
    '1e308+1e308', '10^999', '(-2)^.5', '0^-1', Infinity, NaN,
  ]) assert.equal(parse(text), null, String(text));
});

test('input size, token count and recursive depth are bounded without executing text', () => {
  assert.equal(parse(' '.repeat(513) + '1'), null);
  assert.equal(parse('1+'.repeat(100) + '1'), null);
  assert.equal(parse('('.repeat(40) + '1' + ')'.repeat(40)), null);
  assert.equal(parse('-'.repeat(40) + '1'), null);
  assert.equal(parse('1^'.repeat(40) + '1'), null);
  assert.equal(parse('('.repeat(12) + '1+2*3' + ')'.repeat(12)), 7);
  for (const text of [
    'globalThis.numericExecuted=1', '(function(){return 1})()',
    'constructor.constructor("return 1")()', '1;alert(1)', '${1+2}',
  ]) assert.equal(parse(text), null);
});
