import { PROVIDER_FILL_STYLE_CATALOG_DATA } from './provider-fill-style-catalog-data.js';
import { VARIABLE_LIBRARY_KEYS } from './variable-library-catalogs.js';

const PROVIDER_ID = 'figmig-live-fill-style-picker-evidence';
const OBSERVED_AT = '2026-07-22';
const CATALOG_VERSION = `catalog:${OBSERVED_AT}`;

const solidPaint = (color, opacity = 1) => ({
  type: 'SOLID',
  color,
  opacity,
  visible: true,
  blendMode: 'NORMAL',
});

const RECOVERED_FILL_STYLE_DEFINITIONS = new Map([
  ...[
    ['Vibrant Labels/Light/Vibrant Secondary', 1, 0.5],
    ['Vibrant Labels/Light/Vibrant Tertiary', 0.5, 0.4],
    ['Vibrant Labels/Light/Vibrant Quaternary', 0.5, 0.2],
  ].map(([name, primaryOpacity, secondaryOpacity]) => [
    `${VARIABLE_LIBRARY_KEYS.ios27}\u0000${name}`,
    {
      fills: [
        solidPaint('rgba(61, 61, 61, 1)', primaryOpacity),
        solidPaint('rgba(127, 127, 127, 1)', secondaryOpacity),
      ],
      applicationStatus: 'ready',
      definitionStatus: 'live-view-dialog-exact',
    },
  ]),
  ...['light', 'dark'].flatMap((scheme) => (
    [0.05, 0.08, 0.11, 0.12, 0.14].map((overlayOpacity, index) => [
      `${VARIABLE_LIBRARY_KEYS.material3}\u0000M3/surfaces/${scheme}/surface${index + 1}`,
      {
        fills: scheme === 'light'
          ? [
            solidPaint('rgba(103, 80, 164, 1)', overlayOpacity),
            solidPaint('rgba(254, 247, 255, 1)', 1),
          ]
          : [
            solidPaint('rgba(208, 188, 255, 1)', overlayOpacity),
            solidPaint('rgba(20, 18, 24, 1)', 1),
          ],
        description: `Surface ${index + 1}`,
        applicationStatus: 'ready',
        definitionStatus: 'live-view-dialog-exact',
      },
    ])
  )),
  [
    `${VARIABLE_LIBRARY_KEYS.simple}\u0000Image Placeholder`,
    {
      fills: [
        { type: 'IMAGE', imageRef: '', opacity: 0.2, visible: true, blendMode: 'NORMAL' },
        {
          ...solidPaint('rgba(227, 227, 227, 1)', 1),
          providerVariableBindingUnresolved: true,
        },
      ],
      applicationStatus: 'preview-only',
      definitionStatus: 'missing-image-resource',
    },
  ],
]);

function stableHash(value) {
  let hash = 0x811c9dc5;
  for (const char of String(value || '')) {
    hash ^= char.codePointAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36);
}

function clonePaints(paints) {
  if (!Array.isArray(paints)) return [];
  return paints.map((paint) => ({
    ...paint,
    ...(Array.isArray(paint?.gradientStops)
      ? { gradientStops: paint.gradientStops.map((stop) => ({ ...stop })) }
      : {}),
  }));
}

function normalizeCatalogStyle(style, libraryKey, index) {
  const name = String(style?.name || style?.path || '').trim();
  if (!name) return null;
  const fallbackId = `catalog-fill-style:${stableHash(libraryKey)}:${stableHash(name)}`;
  const id = String(style?.id || fallbackId).trim();
  const key = String(style?.key || id).trim();
  const version = String(style?.version || CATALOG_VERSION).trim();
  const explicitPaints = clonePaints(style?.fills);
  const recoveredDefinition = RECOVERED_FILL_STYLE_DEFINITIONS.get(`${libraryKey}\u0000${name}`) || null;
  const color = String(style?.color || '').trim();
  const fills = explicitPaints.length
    ? explicitPaints
    : color
      ? [{ type: 'SOLID', color, opacity: 1, visible: true, blendMode: 'NORMAL' }]
      : clonePaints(recoveredDefinition?.fills);
  const thumbnailUrl = String(style?.thumbnailUrl || style?.image || '').trim();
  return {
    id,
    key,
    version,
    name,
    styleType: 'FILL',
    fills,
    sourceLibraryKey: libraryKey,
    remote: true,
    catalogOnly: true,
    isPublishable: true,
    catalogProviderId: String(style?.catalogProviderId || PROVIDER_ID),
    providerIdentity: String(style?.providerIdentity || 'stable-path'),
    sortPosition: String(style?.sortPosition || index).padStart(5, '0'),
    ...(thumbnailUrl ? { thumbnailUrl } : {}),
    ...(style?.outlined === true ? { outlined: true } : {}),
    ...((String(style?.description || recoveredDefinition?.description || '').trim())
      ? { description: String(style?.description || recoveredDefinition?.description).trim() }
      : {}),
    applicationStatus: String(
      style?.applicationStatus
      || (explicitPaints.length || color ? 'ready' : '')
      || recoveredDefinition?.applicationStatus
      || (fills.length ? 'ready' : 'preview-only'),
    ),
    ...(recoveredDefinition?.definitionStatus
      ? { definitionStatus: recoveredDefinition.definitionStatus }
      : {}),
  };
}

function normalizeCatalog(rawCatalog) {
  const rawLibrary = rawCatalog?.library || rawCatalog;
  const key = String(rawLibrary?.key || rawCatalog?.key || '').trim();
  const name = String(rawLibrary?.name || rawCatalog?.name || '').trim();
  if (!key || !name || !Array.isArray(rawCatalog?.styles)) return null;
  const styles = rawCatalog.styles
    .map((style, index) => normalizeCatalogStyle(style, key, index))
    .filter(Boolean);
  if (!styles.length) return null;
  return {
    schemaVersion: 1,
    provider: {
      id: String(rawCatalog?.provider?.id || PROVIDER_ID),
      kind: String(rawCatalog?.provider?.kind || 'live-evidence-snapshot'),
      observedAt: String(rawCatalog?.provider?.observedAt || OBSERVED_AT),
      identity: String(rawCatalog?.provider?.identity || 'stable-path'),
    },
    library: {
      key,
      name,
      catalogStatus: String(rawLibrary?.catalogStatus || 'complete-for-fill-styles'),
      completeStyleTypes: ['FILL'],
    },
    styles,
  };
}

export const BUILTIN_PROVIDER_FILL_STYLE_CATALOGS = Object.freeze(
  PROVIDER_FILL_STYLE_CATALOG_DATA.map((catalog) => normalizeCatalog(catalog)).filter(Boolean),
);

export function mergeProviderFillStyleCatalogs(
  data = {},
  builtins = BUILTIN_PROVIDER_FILL_STYLE_CATALOGS,
) {
  const byLibraryKey = new Map();
  for (const catalog of builtins || []) {
    const normalized = normalizeCatalog(catalog);
    if (normalized) byLibraryKey.set(normalized.library.key, normalized);
  }
  const manifestCatalogs = Array.isArray(data.providerFillStyleCatalogs)
    ? data.providerFillStyleCatalogs
    : [];
  for (const catalog of manifestCatalogs) {
    const normalized = normalizeCatalog(catalog);
    if (normalized) byLibraryKey.set(normalized.library.key, normalized);
  }
  const providerFillStyleCatalogs = Array.from(byLibraryKey.values());
  return {
    providerFillStyleCatalogs,
    providerFillStyles: providerFillStyleCatalogs.flatMap((catalog) => catalog.styles),
  };
}

export function providerFillStylesForFilter(styles = [], filter = 'all') {
  if (filter === 'local') return [];
  if (filter === 'all') return [...styles];
  return styles.filter((style) => String(style?.sourceLibraryKey || '').trim() === filter);
}
