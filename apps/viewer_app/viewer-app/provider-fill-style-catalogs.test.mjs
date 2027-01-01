import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BUILTIN_PROVIDER_FILL_STYLE_CATALOGS,
  mergeProviderFillStyleCatalogs,
  providerFillStylesForFilter,
} from './provider-fill-style-catalogs.js';
import { VARIABLE_LIBRARY_KEYS } from './variable-library-catalogs.js';

test('built-in provider Fill styles reproduce every audited live catalog row', () => {
  const counts = Object.fromEntries(BUILTIN_PROVIDER_FILL_STYLE_CATALOGS.map((catalog) => [
    catalog.library.name,
    catalog.styles.length,
  ]));
  assert.deepEqual(counts, {
    'iOS and iPadOS 27': 50,
    'Material 3 Design Kit': 725,
    'Simple Design System': 1,
  });

  const material = BUILTIN_PROVIDER_FILL_STYLE_CATALOGS.find((catalog) => (
    catalog.library.key === VARIABLE_LIBRARY_KEYS.material3
  ));
  assert.equal(material.styles[0].name, 'M3/white');
  assert.equal(material.styles.at(-1).name, 'M3/state-layers/dark/surfaceDim/opacity-0.16');
  assert.equal(material.styles.find((style) => style.name === 'M3/sys/light/primary').fills[0].color, 'rgba(103, 80, 164, 1)');
  assert.equal(material.styles.filter((style) => style.applicationStatus === 'preview-only').length, 0);
  assert.deepEqual(
    material.styles.find((style) => style.name === 'M3/surfaces/light/surface3').fills,
    [
      { type: 'SOLID', color: 'rgba(103, 80, 164, 1)', opacity: 0.11, visible: true, blendMode: 'NORMAL' },
      { type: 'SOLID', color: 'rgba(254, 247, 255, 1)', opacity: 1, visible: true, blendMode: 'NORMAL' },
    ],
  );
  assert.equal(
    material.styles.find((style) => style.name === 'M3/surfaces/light/surface3').description,
    'Surface 3',
  );
  assert.deepEqual(
    material.styles.find((style) => style.name === 'M3/surfaces/dark/surface5').fills,
    [
      { type: 'SOLID', color: 'rgba(208, 188, 255, 1)', opacity: 0.14, visible: true, blendMode: 'NORMAL' },
      { type: 'SOLID', color: 'rgba(20, 18, 24, 1)', opacity: 1, visible: true, blendMode: 'NORMAL' },
    ],
  );

  const ios = BUILTIN_PROVIDER_FILL_STYLE_CATALOGS.find((catalog) => (
    catalog.library.key === VARIABLE_LIBRARY_KEYS.ios27
  ));
  assert.equal(ios.styles[0].name, 'Colors/Red');
  assert.equal(ios.styles.at(-1).name, 'Vibrant Labels/Light/Vibrant Quaternary');
  assert.equal(ios.styles.find((style) => style.name === 'Fills/Quaternary').fills[0].color, 'rgba(116, 116, 128, 0.08)');
  assert.equal(ios.styles.filter((style) => style.applicationStatus === 'preview-only').length, 0);
  assert.deepEqual(
    ios.styles.find((style) => style.name === 'Vibrant Labels/Light/Vibrant Secondary').fills,
    [
      { type: 'SOLID', color: 'rgba(61, 61, 61, 1)', opacity: 1, visible: true, blendMode: 'NORMAL' },
      { type: 'SOLID', color: 'rgba(127, 127, 127, 1)', opacity: 0.5, visible: true, blendMode: 'NORMAL' },
    ],
  );

  const simple = BUILTIN_PROVIDER_FILL_STYLE_CATALOGS.find((catalog) => (
    catalog.library.key === VARIABLE_LIBRARY_KEYS.simple
  ));
  assert.equal(simple.styles[0].name, 'Image Placeholder');
  assert.equal(simple.styles[0].applicationStatus, 'preview-only');
  assert.equal(simple.styles[0].definitionStatus, 'missing-image-resource');
  assert.equal(simple.styles[0].fills[0].type, 'IMAGE');
  assert.equal(simple.styles[0].fills[0].opacity, 0.2);
  assert.equal(simple.styles[0].fills[1].color, 'rgba(227, 227, 227, 1)');
  assert.equal(simple.styles[0].description, undefined);
});

test('provider Fill styles are remote catalog records and never local definitions', () => {
  const { providerFillStyles } = mergeProviderFillStyleCatalogs();
  assert.equal(providerFillStyles.length, 776);
  assert.ok(providerFillStyles.every((style) => (
    style.styleType === 'FILL'
    && style.catalogOnly === true
    && style.remote === true
    && style.isPublishable === true
    && style.sourceLibraryKey
  )));
  assert.equal(providerFillStylesForFilter(providerFillStyles, 'local').length, 0);
  assert.equal(providerFillStylesForFilter(providerFillStyles, VARIABLE_LIBRARY_KEYS.simple).length, 1);
  assert.equal(providerFillStylesForFilter(providerFillStyles, 'all').length, 776);
});

test('an exact manifest provider replaces the same built-in style catalog', () => {
  const replacement = {
    library: { key: VARIABLE_LIBRARY_KEYS.simple, name: 'Simple Design System' },
    styles: [{
      id: 'published:image-placeholder',
      key: 'published:image-placeholder',
      version: '42',
      name: 'Image Placeholder',
      fills: [{ type: 'SOLID', color: 'rgba(1, 2, 3, 1)' }],
    }],
  };
  const result = mergeProviderFillStyleCatalogs({ providerFillStyleCatalogs: [replacement] });
  const simple = result.providerFillStyleCatalogs.find((catalog) => (
    catalog.library.key === VARIABLE_LIBRARY_KEYS.simple
  ));
  assert.equal(simple.styles.length, 1);
  assert.equal(simple.styles[0].id, 'published:image-placeholder');
  assert.equal(simple.styles[0].fills[0].color, 'rgba(1, 2, 3, 1)');
  assert.equal(simple.styles[0].applicationStatus, 'ready');
});

test('invalid manifest style catalogs fail closed without suppressing built-ins', () => {
  const result = mergeProviderFillStyleCatalogs({
    providerFillStyleCatalogs: [{ library: { key: VARIABLE_LIBRARY_KEYS.simple }, styles: [] }],
  });
  const simple = result.providerFillStyleCatalogs.find((catalog) => (
    catalog.library.key === VARIABLE_LIBRARY_KEYS.simple
  ));
  assert.equal(simple.styles.length, 1);
  assert.equal(simple.styles[0].name, 'Image Placeholder');
});
