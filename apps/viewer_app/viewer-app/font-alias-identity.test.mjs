import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const start = source.indexOf('function sceneDocumentFontAliasDescriptors(primaryFamily)');
const end = source.indexOf('function sceneDocumentFontAliasSrc(', start);

function aliases(family, descriptors, preferred = '') {
  const context = {
    primaryFontFamily: (value) => String(value || '').trim(),
    utils: { normalizeFontFamilyName: (value) => value.toLowerCase() },
    sceneDocumentFontFaceDescriptors: () => descriptors,
    sceneFontFamilyIsAppleTextOpticalFace: () => false,
    normalizedInstalledFontFamilies: new Set(),
    preferredLocalFallbackFontFamily: () => '',
    preferredInstalledFontFamily: () => preferred,
    embeddedFontFamilyNames: descriptors.map((d) => d.family),
  };
  vm.createContext(context);
  vm.runInContext(source.slice(start, end), context);
  return JSON.parse(JSON.stringify(context.sceneDocumentFontAliasDescriptors(family)));
}

test('missing SF Mono must not be renamed to an unrelated embedded SF Pro face', () => {
  assert.deepEqual(aliases('SF Mono', [{ family: 'SF Pro', weight: '400', src: 'sf-pro.otf' }]), []);
});

test('an exact job font retains its identity regardless of embedded font order', () => {
  const mono = { family: 'SF Mono', weight: '400', src: 'sf-mono.otf' };
  assert.deepEqual(aliases('SF Mono', [{ family: 'SF Pro' }, mono]), [{ ...mono, sourceFamily: 'SF Mono' }]);
});

test('only a declared compatible substitution can supply a missing family alias', () => {
  const replacement = { family: 'IRANSansXFaNum', src: 'persian.woff2' };
  assert.deepEqual(aliases('IRANSansFaNum', [{ family: 'SF Pro' }, replacement], 'IRANSansXFaNum'), [
    { ...replacement, sourceFamily: 'IRANSansXFaNum' },
  ]);
});
