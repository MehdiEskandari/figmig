const assert = require('node:assert/strict');
const test = require('node:test');

const {
  summarizeVariableLibraries,
  summarizeVariableDataValue,
  variableSetReferenceKey,
} = require('../parse_canvas.cjs');

test('remote variable references preserve asset collection keys', () => {
  assert.equal(
    variableSetReferenceKey({ assetRef: { key: 'remote-collection-key', version: '1:2' } }),
    'remote-collection-key',
  );
  assert.equal(
    variableSetReferenceKey({ guid: { sessionID: 31, localID: 48 } }),
    '31:48',
  );
});

test('remote variable value aliases preserve asset variable keys', () => {
  assert.deepEqual(
    summarizeVariableDataValue({
      dataType: 'ALIAS',
      resolvedDataType: 'COLOR',
      value: {
        alias: {
          assetRef: {
            key: 'remote-variable-key',
            version: '4351:2365',
          },
        },
      },
    }),
    {
      type: 'ALIAS',
      resolvedType: 'COLOR',
      aliasId: 'remote-variable-key',
    },
  );
});

test('node binding expressions preserve scalar functions and recursive alias arguments', () => {
  assert.deepEqual(
    summarizeVariableDataValue({
      dataType: 'EXPRESSION',
      resolvedDataType: 'STRING',
      value: {
        expressionValue: {
          expressionFunction: 'STRINGIFY',
          expressionArguments: [{
            dataType: 'ALIAS',
            resolvedDataType: 'FLOAT',
            value: {
              alias: { guid: { sessionID: 85, localID: 1509 } },
            },
          }],
        },
      },
    }),
    {
      type: 'EXPRESSION',
      resolvedType: 'STRING',
      expression: {
        function: 'STRINGIFY',
        arguments: [{
          type: 'ALIAS',
          resolvedType: 'FLOAT',
          aliasId: '85:1509',
        }],
      },
    },
  );
});

test('variant binding maps preserve every keyed value and component-property identity', () => {
  assert.deepEqual(
    summarizeVariableDataValue({
      dataType: 'MAP',
      resolvedDataType: 'MAP',
      value: {
        mapValue: {
          values: [
            {
              key: 'enabled',
              guidKey: { sessionID: 21, localID: 22 },
              value: {
                dataType: 'EXPRESSION',
                resolvedDataType: 'STRING',
                value: {
                  expressionValue: {
                    expressionFunction: 'STRINGIFY',
                    expressionArguments: [{
                      dataType: 'ALIAS',
                      resolvedDataType: 'BOOLEAN',
                      value: { alias: { guid: { sessionID: 31, localID: 32 } } },
                    }],
                  },
                },
              },
            },
            {
              key: 'size',
              guidKey: { sessionID: 41, localID: 42 },
              value: {
                dataType: 'ALIAS',
                resolvedDataType: 'STRING',
                value: { alias: { guid: { sessionID: 51, localID: 52 } } },
              },
            },
          ],
        },
      },
    }),
    {
      type: 'MAP',
      resolvedType: 'MAP',
      mapEntries: [
        {
          key: 'enabled',
          guidKey: '21:22',
          value: {
            type: 'EXPRESSION',
            resolvedType: 'STRING',
            expression: {
              function: 'STRINGIFY',
              arguments: [{
                type: 'ALIAS',
                resolvedType: 'BOOLEAN',
                aliasId: '31:32',
              }],
            },
          },
        },
        {
          key: 'size',
          guidKey: '41:42',
          value: {
            type: 'ALIAS',
            resolvedType: 'STRING',
            aliasId: '51:52',
          },
        },
      ],
    },
  );
});

test('subscribed variable nodes form a fail-closed imported library catalog', () => {
  assert.deepEqual(summarizeVariableLibraries([
    {
      type: 'VARIABLE_SET',
      key: 'remote-collection-key',
      sourceLibraryKey: 'lk-library',
    },
    {
      type: 'VARIABLE',
      key: 'remote-variable-one',
      sourceLibraryKey: 'lk-library',
      variableSetID: { assetRef: { key: 'remote-collection-key' } },
    },
    {
      type: 'VARIABLE',
      key: 'remote-variable-two',
      sourceLibraryKey: 'lk-library',
      variableSetID: { assetRef: { key: 'remote-collection-key' } },
    },
    {
      type: 'VARIABLE',
      key: 'local-variable',
      variableSetID: { guid: { sessionID: 1, localID: 2 } },
    },
  ]), [{
    key: 'lk-library',
    importedOnly: true,
    collectionKeys: ['remote-collection-key'],
    variableKeys: ['remote-variable-one', 'remote-variable-two'],
  }]);
});
