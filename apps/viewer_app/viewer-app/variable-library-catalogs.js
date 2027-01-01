export const VARIABLE_LIBRARY_KEYS = Object.freeze({
  ios27: 'lk-3167e7e1386e96621fc3b20782e2ec1b199754eeceff2ef04bf90d28a124be6414b67982dc8fb71ea1896b0310c316f54d7b9f0ac598cb3111748728c039a567',
  material3: 'lk-5a31d104cabc6a74d4edf6425e7bc6575e9c0f18cda7efb746193aef4d915b077d115c985e6cf49d36d97d455a17d5127a2cbbfbc618b8a70a38669dccb61462',
  simple: 'lk-e0ffcff14368019c4f30f45401cd233d6cbc5f869988484192d04cbbef801fb0064ef68feaa8a2775ee4f1f05d9a4af1a6d07b2658eac4aefb7afb18728c4066',
});

const PROVIDER_ID = 'figmig-live-variable-picker-evidence';
const OBSERVED_AT = '2026-08-02';
const NUMBER_SCOPE = Object.freeze(['WIDTH_HEIGHT']);

function stableSegment(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'value';
}

function variableCatalog({
  libraryKey,
  libraryName,
  prefix,
  collections,
  colorCollections = [],
  stringCollections = [],
}) {
  let sortIndex = 0;
  const normalizedCollections = [];
  const variables = [];
  for (const collection of collections) {
    const collectionId = `catalog:${prefix}:${stableSegment(collection.name)}`;
    const modeId = `${collectionId}:default`;
    normalizedCollections.push({
      id: collectionId,
      key: collectionId,
      name: collection.name,
      modes: [{ id: modeId, name: 'Default' }],
      defaultModeId: modeId,
      sourceLibraryKey: libraryKey,
      remote: true,
      isPublishable: true,
      catalogOnly: true,
      catalogProviderId: PROVIDER_ID,
    });
    for (const [name, value] of collection.variables) {
      const id = `${collectionId}:${stableSegment(name)}`;
      variables.push({
        id,
        key: id,
        name,
        collectionId,
        resolvedType: 'FLOAT',
        scopes: [...NUMBER_SCOPE],
        values: [{ modeId, value: { numberValue: value } }],
        sortPosition: String(sortIndex++).padStart(5, '0'),
        sourceLibraryKey: libraryKey,
        remote: true,
        isPublishable: true,
        catalogOnly: true,
        catalogProviderId: PROVIDER_ID,
        providerIdentity: 'stable-path',
      });
    }
  }
  for (const collection of colorCollections) {
    const collectionId = `catalog:${prefix}:${stableSegment(collection.name)}`;
    const modeId = `${collectionId}:default`;
    const scopes = Array.isArray(collection.scope) && collection.scope.length
      ? collection.scope.map((scope) => String(scope || '').trim().toUpperCase()).filter(Boolean)
      : ['ALL_SCOPES'];
    normalizedCollections.push({
      id: collectionId,
      key: collectionId,
      name: collection.name,
      modes: [{ id: modeId, name: 'Default' }],
      defaultModeId: modeId,
      sourceLibraryKey: libraryKey,
      remote: true,
      isPublishable: true,
      catalogOnly: true,
      catalogProviderId: PROVIDER_ID,
    });
    for (const [name, value] of collection.variables) {
      const id = `${collectionId}:${stableSegment(name)}`;
      variables.push({
        id,
        key: id,
        name,
        collectionId,
        resolvedType: 'COLOR',
        scopes: [...scopes],
        values: [{ modeId, value: { color: value } }],
        sortPosition: String(sortIndex++).padStart(5, '0'),
        sourceLibraryKey: libraryKey,
        remote: true,
        isPublishable: true,
        catalogOnly: true,
        catalogProviderId: PROVIDER_ID,
        providerIdentity: 'stable-path',
      });
    }
  }
  for (const collection of stringCollections) {
    const collectionId = `catalog:${prefix}:${stableSegment(collection.name)}`;
    const modeId = `${collectionId}:default`;
    if (!normalizedCollections.some((candidate) => candidate.id === collectionId)) {
      normalizedCollections.push({
        id: collectionId,
        key: collectionId,
        name: collection.name,
        modes: [{ id: modeId, name: 'Default' }],
        defaultModeId: modeId,
        sourceLibraryKey: libraryKey,
        remote: true,
        isPublishable: true,
        catalogOnly: true,
        catalogProviderId: PROVIDER_ID,
      });
    }
    for (const name of collection.variables) {
      const id = `${collectionId}:${stableSegment(name)}`;
      variables.push({
        id,
        key: id,
        name,
        collectionId,
        resolvedType: 'STRING',
        scopes: [],
        values: [],
        catalogValueStatus: 'unobserved',
        sortPosition: String(sortIndex++).padStart(5, '0'),
        sourceLibraryKey: libraryKey,
        remote: true,
        isPublishable: true,
        catalogOnly: true,
        catalogProviderId: PROVIDER_ID,
        providerIdentity: 'stable-path',
      });
    }
  }
  const completeVariableTypes = [
    ...(collections.length ? ['FLOAT'] : []),
    ...(colorCollections.length ? ['COLOR'] : []),
  ];
  const observedScopes = Array.from(new Set([
    ...(collections.length ? NUMBER_SCOPE : []),
    ...colorCollections.flatMap((collection) => collection.scope || ['ALL_SCOPES']),
  ]));
  return {
    schemaVersion: 1,
    provider: {
      id: PROVIDER_ID,
      kind: 'live-evidence-snapshot',
      observedAt: OBSERVED_AT,
      identity: 'stable-path',
    },
    library: {
      key: libraryKey,
      name: libraryName,
      catalogStatus: 'complete-for-types',
      completeVariableTypes,
      observedScopes,
    },
    collections: normalizedCollections,
    variables,
  };
}

export const BUILTIN_VARIABLE_LIBRARY_CATALOGS = Object.freeze([
  variableCatalog({
    libraryKey: VARIABLE_LIBRARY_KEYS.ios27,
    libraryName: 'iOS and iPadOS 27',
    prefix: 'ios27',
    collections: [
      {
        name: 'Dimensions',
        variables: [
          ['Sheet Top Radius', 34],
          ['Sheet Bottom Radius', 58],
          ['Grabber Width', 58],
          ['Grabber Height', 4],
          ['Margin', 16],
          ['Readable Content Margin', 260],
          ['Popover Corner Radius', 38],
          ['Menus/Section Titles/Font Size', 13],
          ['Menus/Section Titles/Top Padding', 4],
          ['Menus/Section Titles/Bottom Padding', 10],
          ['Menus/Control Group/Padding Top', 6],
          ['Menus/Control Group/Item Spacing', 5],
          ['Menus/Control Group/Symbol Height', 22],
          ['Menus/Menu Items/Title Font Size', 17],
          ['Menus/Menu Items/Title Line Height', 20],
          ['Menus/Menu Items/Subtitle Line Height', 18],
          ['Menus/Menu Items/Padding Sides', 16],
          ['Menus/Menu Items/Padding Top + Bottom', 10],
          ['Menus/Menu Items/Label and Subtitle Padding Left', 0],
          ['Menus/Menu Items/Separator Padding Top', 10],
          ['Menus/Menu Items/Separator Padding Bottom', 10],
          ['Status Bar/Height', 62],
          ['Home Indicator/Portrait Width', 144],
          ['Home Indicator/Landscape Width', 226],
          ['Home Indicator/Height', 5],
        ],
      },
      {
        name: 'Kit',
        variables: [
          ['Top', 27],
          ['Bottom', 62],
          ['Scroll Edge Effect/Blur Radius', 10],
          ['Liquid Glass/Light Angle', 0],
          ['Liquid Glass/Opacity', 25],
          ['Liquid Glass/Refraction', 70],
          ['Liquid Glass/Depth - Regular', 30],
          ['Liquid Glass/Depth - Medium and Large', 30],
          ['Liquid Glass/Dispersion', 20],
          ['Liquid Glass/Frost - Regular', 6],
          ['Liquid Glass/Frost - Medium', 16],
          ['Liquid Glass/Frost - Large', 16],
          ['Liquid Glass/Splay - Regular', 20],
          ['Liquid Glass/Splay - Medium and Large', 20],
        ],
      },
    ],
    colorCollections: [{
      name: 'Colors',
      scope: ['ALL_SCOPES'],
      variables: [
        ['Accents/Red', 'rgba(255, 56, 60, 1)'],
        ['Accents/Orange', 'rgba(255, 141, 40, 1)'],
        ['Accents/Yellow', 'rgba(255, 204, 0, 1)'],
        ['Accents/Green', 'rgba(52, 199, 89, 1)'],
        ['Accents/Mint', 'rgba(0, 200, 179, 1)'],
        ['Accents/Teal', 'rgba(0, 195, 208, 1)'],
        ['Accents/Cyan', 'rgba(0, 192, 232, 1)'],
        ['Accents/Blue', 'rgba(0, 136, 255, 1)'],
        ['Accents/Indigo', 'rgba(97, 85, 245, 1)'],
        ['Accents/Purple', 'rgba(203, 48, 224, 1)'],
        ['Accents/Pink', 'rgba(255, 45, 85, 1)'],
        ['Accents/Brown', 'rgba(172, 127, 94, 1)'],
        ['Backgrounds/Primary', 'rgba(255, 255, 255, 1)'],
        ['Backgrounds/Secondary', 'rgba(242, 242, 247, 1)'],
        ['Backgrounds/Tertiary', 'rgba(255, 255, 255, 1)'],
        ['Backgrounds/Primary - Elevated', 'rgba(255, 255, 255, 1)'],
        ['Backgrounds/Secondary - Elevated', 'rgba(242, 242, 247, 1)'],
        ['Backgrounds/Tertiary - Elevated', 'rgba(255, 255, 255, 1)'],
        ['Backgrounds (Grouped)/Primary', 'rgba(242, 242, 247, 1)'],
        ['Backgrounds (Grouped)/Secondary', 'rgba(255, 255, 255, 1)'],
        ['Backgrounds (Grouped)/Tertiary', 'rgba(242, 242, 247, 1)'],
        ['Backgrounds (Grouped)/Primary - Elevated', 'rgba(242, 242, 247, 1)'],
        ['Backgrounds (Grouped)/Secondary - Elevated', 'rgba(255, 255, 255, 1)'],
        ['Backgrounds (Grouped)/Tertiary - Elevated', 'rgba(242, 242, 247, 1)'],
        ['Fills/Primary', 'rgba(120, 120, 120, 0.2)'],
        ['Fills/Secondary', 'rgba(120, 120, 128, 0.16)'],
        ['Fills/Tertiary', 'rgba(118, 118, 128, 0.12)'],
        ['Fills/Quaternary', 'rgba(116, 116, 128, 0.08)'],
        ['Fills - Vibrant/Primary', 'rgba(204, 204, 204, 1)'],
        ['Fills - Vibrant/Secondary', 'rgba(224, 224, 224, 1)'],
        ['Fills - Vibrant/Tertiary', 'rgba(237, 237, 237, 1)'],
        ['Grays/Black', 'rgba(0, 0, 0, 1)'],
        ['Grays/White', 'rgba(255, 255, 255, 1)'],
        ['Grays/Gray', 'rgba(142, 142, 147, 1)'],
        ['Grays/Gray 2', 'rgba(174, 174, 178, 1)'],
        ['Grays/Gray 3', 'rgba(199, 199, 204, 1)'],
        ['Grays/Gray 4', 'rgba(209, 209, 214, 1)'],
        ['Grays/Gray 5', 'rgba(229, 229, 234, 1)'],
        ['Grays/Gray 6', 'rgba(242, 242, 247, 1)'],
        ['Labels/Primary', 'rgba(0, 0, 0, 1)'],
        ['Labels/Secondary', 'rgba(60, 60, 67, 0.6)'],
        ['Labels/Tertiary', 'rgba(60, 60, 67, 0.3)'],
        ['Labels/Quaternary', 'rgba(60, 60, 67, 0.18)'],
        ['Labels - Vibrant/Primary', 'rgba(26, 26, 26, 1)'],
        ['Labels - Vibrant/Secondary', 'rgba(114, 114, 114, 1)'],
        ['Labels - Vibrant/Tertiary', 'rgba(191, 191, 191, 1)'],
        ['Labels - Vibrant/Quaternary', 'rgba(217, 217, 217, 1)'],
        ['Labels - Vibrant - Controls/Primary', 'rgba(26, 26, 26, 1)'],
        ['Labels - Vibrant - Controls/Secondary', 'rgba(114, 114, 114, 1)'],
        ['Labels - Vibrant - Controls/Tertiary', 'rgba(191, 191, 191, 1)'],
        ['Overlays/Default', 'rgba(0, 0, 0, 0.2)'],
        ['Overlays/Activity View Controller', 'rgba(0, 0, 0, 0.2)'],
        ['Separators/Opaque', 'rgba(198, 198, 200, 1)'],
        ['Separators/Non-opaque', 'rgba(0, 0, 0, 0.12)'],
        ['Separators/Vibrant', 'rgba(230, 230, 230, 1)'],
        ['Miscellaneous/Segmented Control - Selected Fill', 'rgba(255, 255, 255, 1)'],
        ['Miscellaneous/Tab Bar Selection', 'rgba(0, 136, 255, 1)'],
        ['Miscellaneous/Buttons/BG - Destructive', 'rgba(255, 56, 60, 0.14)'],
        ['Miscellaneous/Keyboards/Emoji + Mic', 'rgba(0, 0, 0, 1)'],
        ['Miscellaneous/Toggle/AX Label - Off', 'rgba(179, 179, 179, 1)'],
        ['Miscellaneous/Sidebar/Sidebar - BG - Active', 'rgba(218, 230, 242, 1)'],
        ['Miscellaneous/Sidebar/Sidebar - BG - Inactive', 'rgba(237, 244, 250, 1)'],
        ['Kit/Link', 'rgba(152, 204, 255, 1)'],
      ],
    }],
    stringCollections: [
      { name: 'Colors', variables: ['Mode'] },
      { name: 'Icons', variables: ['Mode'] },
    ],
  }),
  variableCatalog({
    libraryKey: VARIABLE_LIBRARY_KEYS.material3,
    libraryName: 'Material 3 Design Kit',
    prefix: 'material3',
    collections: [],
    colorCollections: [{
      name: 'Schemes',
      scope: ['ALL_SCOPES'],
      variables: [
        ['Primary', 'rgba(103, 80, 164, 1)'],
        ['On Primary', 'rgba(255, 255, 255, 1)'],
        ['Primary Container', 'rgba(234, 221, 255, 1)'],
        ['On Primary Container', 'rgba(79, 55, 138, 1)'],
        ['Secondary', 'rgba(98, 91, 113, 1)'],
        ['On Secondary', 'rgba(255, 255, 255, 1)'],
        ['Secondary Container', 'rgba(232, 222, 248, 1)'],
        ['On Secondary Container', 'rgba(74, 68, 89, 1)'],
        ['Tertiary', 'rgba(125, 82, 96, 1)'],
        ['On Tertiary', 'rgba(255, 255, 255, 1)'],
        ['Tertiary Container', 'rgba(255, 216, 228, 1)'],
        ['On Tertiary Container', 'rgba(99, 59, 72, 1)'],
        ['Error', 'rgba(179, 38, 30, 1)'],
        ['On Error', 'rgba(255, 255, 255, 1)'],
        ['Error Container', 'rgba(249, 222, 220, 1)'],
        ['On Error Container', 'rgba(133, 34, 33, 1)'],
        ['Background', 'rgba(254, 247, 255, 1)'],
        ['On Background', 'rgba(29, 27, 32, 1)'],
        ['Surface', 'rgba(254, 247, 255, 1)'],
        ['On Surface', 'rgba(29, 27, 32, 1)'],
        ['Surface Variant', 'rgba(231, 224, 236, 1)'],
        ['On Surface Variant', 'rgba(73, 69, 79, 1)'],
        ['Outline', 'rgba(121, 116, 126, 1)'],
        ['Outline Variant', 'rgba(202, 196, 208, 1)'],
        ['Surface Tint', 'rgba(103, 80, 164, 1)'],
        ['Shadow', 'rgba(0, 0, 0, 1)'],
        ['Scrim', 'rgba(0, 0, 0, 1)'],
        ['Inverse Surface', 'rgba(50, 47, 53, 1)'],
        ['Inverse On Surface', 'rgba(245, 239, 247, 1)'],
        ['Inverse Primary', 'rgba(208, 188, 255, 1)'],
        ['Primary Fixed', 'rgba(234, 221, 255, 1)'],
        ['On Primary Fixed', 'rgba(33, 0, 93, 1)'],
        ['Primary Fixed Dim', 'rgba(208, 188, 255, 1)'],
        ['On Primary Fixed Variant', 'rgba(79, 55, 139, 1)'],
        ['Secondary Fixed', 'rgba(232, 222, 248, 1)'],
        ['On Secondary Fixed', 'rgba(29, 25, 43, 1)'],
        ['Secondary Fixed Dim', 'rgba(204, 194, 220, 1)'],
        ['On Secondary Fixed Variant', 'rgba(74, 68, 88, 1)'],
        ['Tertiary Fixed', 'rgba(255, 216, 228, 1)'],
        ['On Tertiary Fixed', 'rgba(49, 17, 29, 1)'],
        ['Tertiary Fixed Dim', 'rgba(239, 184, 200, 1)'],
        ['On Tertiary Fixed Variant', 'rgba(99, 59, 72, 1)'],
        ['Surface Dim', 'rgba(222, 216, 225, 1)'],
        ['Surface Bright', 'rgba(254, 247, 255, 1)'],
        ['Surface Container Lowest', 'rgba(255, 255, 255, 1)'],
        ['Surface Container Low', 'rgba(247, 242, 250, 1)'],
        ['Surface Container', 'rgba(243, 237, 247, 1)'],
        ['Surface Container High', 'rgba(236, 230, 240, 1)'],
        ['Surface Container Highest', 'rgba(230, 224, 233, 1)'],
      ],
    }],
  }),
  variableCatalog({
    libraryKey: VARIABLE_LIBRARY_KEYS.simple,
    libraryName: 'Simple Design System',
    prefix: 'simple',
    collections: [
      {
        name: 'Responsive',
        variables: [['Device Width', 1200]],
      },
      {
        name: 'Size',
        variables: [
          ['Blur/100', 4],
          ['Stroke/Border', 1],
          ['Stroke/Focus Ring', 2],
          ['Icon/Small', 24],
          ['Icon/Medium', 32],
          ['Icon/Large', 40],
        ],
      },
    ],
    colorCollections: [
      {
        name: 'Text/Default',
        scope: ['TEXT_FILL'],
        variables: [
          ['Default', 'rgba(30, 30, 30, 1)'],
          ['Secondary', 'rgba(117, 117, 117, 1)'],
          ['Tertiary', 'rgba(179, 179, 179, 1)'],
        ],
      },
      {
        name: 'Text/Neutral',
        scope: ['TEXT_FILL'],
        variables: [
          ['Default', 'rgba(48, 48, 48, 1)'],
          ['Secondary', 'rgba(90, 90, 90, 1)'],
          ['Tertiary', 'rgba(118, 118, 118, 1)'],
          ['On Neutral', 'rgba(243, 243, 243, 1)'],
          ['On Neutral Secondary', 'rgba(48, 48, 48, 1)'],
          ['On Neutral Tertiary', 'rgba(67, 67, 67, 1)'],
        ],
      },
      {
        name: 'Text/Brand',
        scope: ['TEXT_FILL'],
        variables: [
          ['Default', 'rgba(44, 44, 44, 1)'],
          ['Secondary', 'rgba(68, 68, 68, 1)'],
          ['Tertiary', 'rgba(117, 117, 117, 1)'],
          ['On Brand', 'rgba(245, 245, 245, 1)'],
          ['On Brand Secondary', 'rgba(30, 30, 30, 1)'],
          ['On Brand Tertiary', 'rgba(44, 44, 44, 1)'],
        ],
      },
      {
        name: 'Text/Positive',
        scope: ['TEXT_FILL'],
        variables: [
          ['Default', 'rgba(2, 84, 45, 1)'],
          ['Secondary', 'rgba(0, 153, 81, 1)'],
          ['Tertiary', 'rgba(20, 174, 92, 1)'],
          ['On Positive', 'rgba(235, 255, 238, 1)'],
          ['On Positive Secondary', 'rgba(2, 84, 45, 1)'],
          ['On Positive Tertiary', 'rgba(2, 84, 45, 1)'],
        ],
      },
      {
        name: 'Text/Warning',
        scope: ['TEXT_FILL'],
        variables: [
          ['Default', 'rgba(82, 37, 4, 1)'],
          ['Secondary', 'rgba(151, 81, 2, 1)'],
          ['Tertiary', 'rgba(191, 106, 2, 1)'],
          ['On Warning', 'rgba(64, 27, 1, 1)'],
          ['On Warning Secondary', 'rgba(104, 45, 3, 1)'],
          ['On Warning Tertiary', 'rgba(82, 37, 4, 1)'],
        ],
      },
      {
        name: 'Text/Danger',
        scope: ['TEXT_FILL'],
        variables: [
          ['Default', 'rgba(144, 11, 9, 1)'],
          ['Secondary', 'rgba(192, 15, 12, 1)'],
          ['Tertiary', 'rgba(236, 34, 31, 1)'],
          ['On Danger', 'rgba(254, 233, 231, 1)'],
          ['On Danger Secondary', 'rgba(144, 11, 9, 1)'],
          ['On Danger Tertiary', 'rgba(144, 11, 9, 1)'],
        ],
      },
      {
        name: 'Text/Disabled',
        scope: ['TEXT_FILL'],
        variables: [
          ['Default', 'rgba(179, 179, 179, 1)'],
          ['On Disabled', 'rgba(179, 179, 179, 1)'],
        ],
      },
      {
        name: 'Text/Utilities',
        scope: ['TEXT_FILL'],
        variables: [
          ['Text On Overlay', 'rgba(12, 12, 13, 1)'],
          ['Text On Measurement', 'rgba(138, 34, 111, 1)'],
        ],
      },
    ],
    stringCollections: [
      { name: 'Responsive', variables: ['Device'] },
      { name: 'Typography', variables: ['Body', 'Font Style Italic'] },
    ],
  }),
]);

function normalizeCatalog(catalog) {
  const key = String(catalog?.library?.key || '').trim();
  if (Number(catalog?.schemaVersion) !== 1 || !key) return null;
  return {
    ...catalog,
    library: { ...catalog.library, key },
    collections: Array.isArray(catalog.collections) ? catalog.collections : [],
    variables: Array.isArray(catalog.variables) ? catalog.variables : [],
  };
}

function normalizedIdentityName(value) {
  return String(value || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function recordIdentityValues(record = {}) {
  return Array.from(new Set([
    record?.id,
    record?.key,
    record?.publishId,
    record?.publishID,
    record?.providerStableId,
    record?.providerIdentityKey,
    ...(Array.isArray(record?.identityAliases) ? record.identityAliases : []),
    ...(Array.isArray(record?.providerIdentityAliases) ? record.providerIdentityAliases : []),
  ].map((identity) => String(identity || '').trim()).filter(Boolean)));
}

function uniqueRecordMap(records, keyForRecord) {
  const result = new Map();
  for (const record of records || []) {
    const key = keyForRecord(record);
    if (!key) continue;
    if (!result.has(key)) {
      result.set(key, record);
    } else if (result.get(key) !== record) {
      result.set(key, null);
    }
  }
  return result;
}

function collectionNameByIdentity(collections) {
  const result = new Map();
  for (const collection of collections || []) {
    for (const identity of recordIdentityValues(collection)) {
      if (!result.has(identity)) result.set(identity, collection?.name || '');
    }
  }
  return result;
}

function variablePathKey(variable, collectionNames) {
  const collectionName = normalizedIdentityName(collectionNames.get(String(variable?.collectionId || '')) || '');
  const variableName = normalizedIdentityName(variable?.name);
  return collectionName && variableName ? `${collectionName}\u0000${variableName}` : '';
}

function recordWithReplacementAliases(record, previousRecord) {
  if (!previousRecord) return { ...record };
  const currentPrimaryIdentities = new Set([
    record?.id,
    record?.key,
    record?.publishId,
    record?.publishID,
    record?.providerStableId,
    record?.providerIdentityKey,
  ].map((identity) => String(identity || '').trim()).filter(Boolean));
  const identityAliases = Array.from(new Set([
    ...(Array.isArray(record?.identityAliases) ? record.identityAliases : []),
    ...recordIdentityValues(previousRecord),
  ].map((identity) => String(identity || '').trim()).filter((identity) => identity && !currentPrimaryIdentities.has(identity))));
  return identityAliases.length ? { ...record, identityAliases } : { ...record };
}

function catalogWithReplacementAliases(catalog, previousCatalog) {
  if (!previousCatalog) return catalog;
  const previousCollectionsByName = uniqueRecordMap(
    previousCatalog.collections,
    (collection) => normalizedIdentityName(collection?.name),
  );
  const collections = catalog.collections.map((collection) => recordWithReplacementAliases(
    collection,
    previousCollectionsByName.get(normalizedIdentityName(collection?.name)),
  ));
  const previousCollectionNames = collectionNameByIdentity(previousCatalog.collections);
  const currentCollectionNames = collectionNameByIdentity(collections);
  const previousVariablesByPath = uniqueRecordMap(
    previousCatalog.variables,
    (variable) => variablePathKey(variable, previousCollectionNames),
  );
  const variables = catalog.variables.map((variable) => recordWithReplacementAliases(
    variable,
    previousVariablesByPath.get(variablePathKey(variable, currentCollectionNames)),
  ));
  return { ...catalog, collections, variables };
}

function upsertRecord(records, record, indexes) {
  const id = String(record?.id || '').trim();
  const key = String(record?.key || '').trim();
  const existingIndex = (id && indexes.byId.get(id)) ?? (key && indexes.byKey.get(key));
  if (Number.isInteger(existingIndex)) {
    records[existingIndex] = { ...records[existingIndex], ...record };
    const merged = records[existingIndex];
    if (merged?.id) indexes.byId.set(String(merged.id), existingIndex);
    if (merged?.key) indexes.byKey.set(String(merged.key), existingIndex);
    return;
  }
  if (!id) return;
  const nextIndex = records.length;
  records.push({ ...record });
  indexes.byId.set(id, nextIndex);
  if (key) indexes.byKey.set(key, nextIndex);
}

function recordIndexes(records) {
  const byId = new Map();
  const byKey = new Map();
  records.forEach((record, index) => {
    if (record?.id) byId.set(String(record.id), index);
    if (record?.key) byKey.set(String(record.key), index);
  });
  return { byId, byKey };
}

/**
 * Merge complete provider catalogs into the decoded document without treating
 * them as archive-owned variables. A manifest-supplied catalog replaces the
 * built-in snapshot for the same source-library key, so an exact API/provider
 * payload can take over without leaving stale evidence rows behind.
 */
export function mergeVariableLibraryCatalogs(data = {}, builtins = BUILTIN_VARIABLE_LIBRARY_CATALOGS) {
  const catalogsByLibrary = new Map();
  for (const catalog of [...(Array.isArray(builtins) ? builtins : []), ...(Array.isArray(data.variableLibraryCatalogs) ? data.variableLibraryCatalogs : [])]) {
    const normalized = normalizeCatalog(catalog);
    if (normalized) {
      catalogsByLibrary.set(
        normalized.library.key,
        catalogWithReplacementAliases(normalized, catalogsByLibrary.get(normalized.library.key)),
      );
    }
  }
  const catalogs = Array.from(catalogsByLibrary.values());
  const variableLibraryCatalogCollections = [];
  const variableLibraryCatalogVariables = [];
  const collectionIndexes = recordIndexes(variableLibraryCatalogCollections);
  const variableIndexes = recordIndexes(variableLibraryCatalogVariables);
  const librariesByKey = new Map(
    (Array.isArray(data.variableLibraries) ? data.variableLibraries : [])
      .map((library) => [String(library?.key || '').trim(), { ...library }])
      .filter(([key]) => key),
  );

  for (const catalog of catalogs) {
    const { library, provider } = catalog;
    librariesByKey.set(library.key, {
      ...(librariesByKey.get(library.key) || {}),
      ...library,
      key: library.key,
      importedOnly: false,
      catalogProvider: provider ? { ...provider } : null,
    });
    for (const collection of catalog.collections) {
      upsertRecord(variableLibraryCatalogCollections, {
        ...collection,
        sourceLibraryKey: collection.sourceLibraryKey || library.key,
        sourceLibraryName: collection.sourceLibraryName || library.name || '',
        remote: true,
        catalogOnly: true,
        catalogProviderId: collection.catalogProviderId || provider?.id || '',
      }, collectionIndexes);
    }
    for (const variable of catalog.variables) {
      upsertRecord(variableLibraryCatalogVariables, {
        ...variable,
        sourceLibraryKey: variable.sourceLibraryKey || library.key,
        sourceLibraryName: variable.sourceLibraryName || library.name || '',
        remote: true,
        catalogOnly: true,
        catalogProviderId: variable.catalogProviderId || provider?.id || '',
      }, variableIndexes);
    }
  }

  return {
    ...data,
    variableLibraryCatalogCollections,
    variableLibraryCatalogVariables,
    variableLibraries: Array.from(librariesByKey.values()),
    resolvedVariableLibraryCatalogs: catalogs.map((catalog) => ({
      schemaVersion: catalog.schemaVersion,
      provider: catalog.provider ? { ...catalog.provider } : null,
      library: { ...catalog.library },
      collectionCount: catalog.collections.length,
      variableCount: catalog.variables.length,
    })),
  };
}
