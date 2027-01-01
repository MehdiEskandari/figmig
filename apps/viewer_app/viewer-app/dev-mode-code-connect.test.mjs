import assert from 'node:assert/strict';
import test from 'node:test';

import {
  devModeCodeConnectSnippet,
  normalizeDevModeCodeConnect,
} from './dev-mode-code-connect.js';

test('normalizes React Code Connect mappings and resolves instance property values', () => {
  const node = {
    name: 'Primary button',
    componentProperties: {
      Label: { value: 'Publish' },
      Disabled: { value: false },
    },
    codeConnect: {
      componentName: 'Button',
      importPath: '@product/ui',
      sourceUrl: 'https://example.test/components/Button.tsx',
      filePath: 'src/components/Button.tsx',
      framework: 'React',
      props: {
        Label: { codeName: 'children' },
        Disabled: { codeName: 'disabled', defaultValue: true },
      },
    },
  };
  assert.deepEqual(normalizeDevModeCodeConnect(node), {
    componentName: 'Button',
    importPath: '@product/ui',
    sourceUrl: 'https://example.test/components/Button.tsx',
    filePath: 'src/components/Button.tsx',
    language: 'react',
    props: [
      { designName: 'Label', codeName: 'children', value: 'Publish' },
      { designName: 'Disabled', codeName: 'disabled', value: false },
    ],
  });
  assert.equal(
    devModeCodeConnectSnippet(node),
    'import { Button } from "@product/ui";\n\n<Button children="Publish" disabled={false} />',
  );
});

test('supports legacy component mappings and native snippets', () => {
  const swiftNode = {
    name: 'Account card',
    variantProps: { State: 'Active' },
    mainComponent: {
      name: 'Account card',
      code_connect: {
        language: 'SwiftUI',
        file_path: 'AccountCard.swift',
        properties: {
          State: 'state',
        },
      },
    },
  };
  const swiftMapping = normalizeDevModeCodeConnect(swiftNode);
  assert.equal(swiftMapping.componentName, 'AccountCard');
  assert.equal(swiftMapping.filePath, 'AccountCard.swift');
  assert.equal(devModeCodeConnectSnippet(swiftNode), 'AccountCard(state: "Active")');

  const composeNode = {
    codeComponent: {
      component: 'status pill',
      platform: 'Android',
      propMappings: [{ designName: 'Selected', parameter: 'selected', value: true }],
    },
  };
  assert.equal(devModeCodeConnectSnippet(composeNode), 'StatusPill(selected = true)');
});

test('returns no mapping for ordinary unmapped layers', () => {
  assert.equal(normalizeDevModeCodeConnect({ id: '42:1', name: 'Rectangle' }), null);
  assert.equal(devModeCodeConnectSnippet({ id: '42:1' }), '');
});
