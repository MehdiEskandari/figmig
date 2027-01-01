import test from 'node:test';
import assert from 'node:assert/strict';

import {
  colorStyleEditorSourceSignature,
  colorStyleNodeWithEditorField,
  colorStylePaintsAfterAction,
  colorStylePreviewBackground,
  defaultColorStylePaint,
} from './color-style-editor.js';

const style = {
  id: 'color-style',
  styleType: 'FILL',
  name: 'Surface/Primary',
  styleDescription: 'Primary surface',
  fills: [
    { type: 'SOLID', color: 'rgba(10, 20, 30, 1)', opacity: 0.8, visible: true },
    { type: 'GRADIENT_LINEAR', opacity: 1, visible: true, gradientStops: [{ position: 0, color: '#fff' }] },
  ],
};

test('native Color definition fingerprint covers the complete opaque record', () => {
  assert.equal(colorStyleEditorSourceSignature(null), '');
  const source = { ...style, privateMetadata: { retained: ['opaque', 'record'] } };
  assert.equal(colorStyleEditorSourceSignature(source), JSON.stringify(source));
  const changed = structuredClone(source);changed.privateMetadata.retained.push('external revision');
  assert.notEqual(colorStyleEditorSourceSignature(changed), colorStyleEditorSourceSignature(source));
});

test('Color editor name and description edits preserve the style paint stack', () => {
  const renamed = colorStyleNodeWithEditorField(style, 'name', 'Surface/Raised');
  assert.equal(renamed.name, 'Surface/Raised');
  assert.deepEqual(renamed.fills, style.fills);
  const described = colorStyleNodeWithEditorField(renamed, 'description', 'Raised surface');
  assert.equal(described.description, 'Raised surface');
  assert.equal(described.styleDescription, 'Raised surface');
  assert.deepEqual(described.fills, style.fills);
});

test('Color editor add, visibility, and removal preserve unrelated paint data', () => {
  const hidden = colorStylePaintsAfterAction(style.fills, 'toggle', 0, false);
  assert.equal(hidden[0].visible, false);
  assert.deepEqual(hidden[1].gradientStops, style.fills[1].gradientStops);
  const added = colorStylePaintsAfterAction(hidden, 'add');
  assert.deepEqual(added[2], defaultColorStylePaint());
  const removed = colorStylePaintsAfterAction(added, 'remove', 1);
  assert.equal(removed.length, 2);
  assert.equal(removed[0].color, 'rgba(10, 20, 30, 1)');
});

test('Color editor solid hex and opacity fields are bounded and fail closed', () => {
  const recolored = colorStylePaintsAfterAction(style.fills, 'color', 0, '#AABBCC');
  assert.equal(recolored[0].color, 'rgba(170, 187, 204, 1)');
  const opaque = colorStylePaintsAfterAction(recolored, 'opacity', 0, '150');
  assert.equal(opaque[0].opacity, 1);
  const transparent = colorStylePaintsAfterAction(opaque, 'opacity', 0, '-20');
  assert.equal(transparent[0].opacity, 0);
  assert.deepEqual(colorStylePaintsAfterAction(style.fills, 'color', 1, '123456'), style.fills);
  assert.deepEqual(colorStylePaintsAfterAction(style.fills, 'color', 0, 'bad'), style.fills);
});

test('Color editor preview retains ordered image and gradient style layers', () => {
  const imagePaint = {
    type: 'IMAGE',
    opacity: 1,
    visible: true,
    imageRef: '6424b0d14893954b1bbf127484daab7d652e2e3f',
    imageScaleMode: 'FILL',
  };
  const solidPaint = {
    type: 'SOLID',
    opacity: 1,
    visible: true,
    color: 'rgba(207, 203, 220, 1)',
  };
  const imageStack = colorStylePreviewBackground([solidPaint, imagePaint], {
    imageUrlForPaint: (paint) => paint.imageRef ? `/jobs/images/${paint.imageRef}.png` : '',
    backgroundForPaint: (paint) => paint.color || 'transparent',
  });
  assert.equal(
    imageStack,
    'url("/jobs/images/6424b0d14893954b1bbf127484daab7d652e2e3f.png") center / cover no-repeat, linear-gradient(rgba(207, 203, 220, 1), rgba(207, 203, 220, 1))',
  );

  const gradient = 'linear-gradient(90deg, rgba(224, 244, 249, 1) 0%, rgba(203, 237, 244, 1) 100%)';
  assert.equal(
    colorStylePreviewBackground([style.fills[1]], {
      backgroundForPaint: () => gradient,
    }),
    gradient,
  );
  assert.equal(
    colorStylePreviewBackground([{ ...imagePaint, visible: false }], {
      imageUrlForPaint: () => '/hidden.png',
    }),
    '',
  );
});
