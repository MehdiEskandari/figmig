import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  documentStyleDescription,
  documentStyleNodeWithDescription,
  preserveDocumentStyleDescription,
} from './document-style-metadata.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

function functionSource(name, nextName) {
  const start = viewerSource.indexOf(`    function ${name}(`);
  const end = viewerSource.indexOf(`    function ${nextName}(`, start + 1);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${nextName} must follow ${name}`);
  return viewerSource.slice(start, end);
}

const digitalHealthEffectStyle = {
  id: '1:120',
  name: 'Shadows/shadow-xs',
  styleType: 'EFFECT',
  styleDescription: 'Shadows allow you to add depth and realism to designs by positioning elements on a z-axis.',
  effects: [{ type: 'DROP_SHADOW', radius: 2 }],
};

const digitalHealthFillStyle = {
  id: '1:149',
  name: 'Avatar company logo/Layers',
  styleType: 'FILL',
  styleDescription: 'getlayers.io',
  fills: [{ type: 'SOLID', color: 'rgba(255, 255, 255, 1)' }],
};

test('decoded Digital Health styleDescription is the editor-facing description', () => {
  assert.equal(
    documentStyleDescription(digitalHealthEffectStyle),
    digitalHealthEffectStyle.styleDescription,
  );
  assert.equal(
    documentStyleDescription(digitalHealthFillStyle),
    digitalHealthFillStyle.styleDescription,
  );
});

test('an explicit runtime description wins and clearing updates both schema aliases', () => {
  const edited = documentStyleNodeWithDescription(
    digitalHealthEffectStyle,
    'Use for raised surfaces.',
  );
  assert.equal(documentStyleDescription(edited), 'Use for raised surfaces.');
  assert.equal(edited.description, 'Use for raised surfaces.');
  assert.equal(edited.styleDescription, 'Use for raised surfaces.');

  const cleared = documentStyleNodeWithDescription(edited, '');
  assert.equal(documentStyleDescription(cleared), '');
  assert.equal(cleared.description, '');
  assert.equal(cleared.styleDescription, '');
});

test('updating a style definition from a consumer preserves metadata without changing payload ownership', () => {
  const replacement = {
    id: 'replacement',
    name: digitalHealthFillStyle.name,
    styleType: 'FILL',
    fills: [{ type: 'SOLID', color: 'rgba(0, 0, 0, 1)' }],
  };
  const preserved = preserveDocumentStyleDescription(digitalHealthFillStyle, replacement);
  assert.equal(preserved.styleDescription, 'getlayers.io');
  assert.equal(preserved.description, 'getlayers.io');
  assert.deepEqual(preserved.fills, replacement.fills);
  assert.equal(preserved.id, replacement.id);

  assert.deepEqual(
    preserveDocumentStyleDescription(
      { id: 'no-metadata', styleType: 'GRID' },
      replacement,
    ),
    replacement,
  );
});

test('active create and update owners preserve canonical description metadata', () => {
  const createSource = functionSource(
    'createDocumentStyleFromSelection',
    'textStylePatch',
  );
  const updateSource = functionSource(
    'updateDocumentStyleFromSelection',
    'renameDocumentStyle',
  );
  assert.match(
    createSource,
    /documentStyleNodeWithDescription\(nextStyle, String\(options\.description\)\.trim\(\)\)/,
  );
  assert.match(
    updateSource,
    /nextStyle = preserveDocumentStyleDescription\(styleNode, nextStyle\)/,
  );
});
