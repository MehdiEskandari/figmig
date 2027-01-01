const IMAGE_TAG_PATTERN = /<image\b[^>]*>/gi;
const SOURCE_HREF_PATTERN = /\s(?:href|xlink:href)=["']([^"']*)["']/i;
const HREF_ATTRIBUTE_PATTERN = /\shref=["'][^"']*["']/i;
const XLINK_HREF_ATTRIBUTE_PATTERN = /\sxlink:href=["'][^"']*["']/i;
const EMBEDDED_HREF_MARKER = '\u0000figmig-scene-document-embedded-href\u0000';
const DEFAULT_ENCODED_HREF_CACHE_MAX_BYTES = 64 * 1024 * 1024;
const DEFAULT_ENCODED_HREF_CACHE_MAX_ENTRIES = 512;

function imageMarkupWithEmbeddedHrefMarker(imageMarkup) {
  let rewritten = imageMarkup;
  if (HREF_ATTRIBUTE_PATTERN.test(rewritten)) {
    rewritten = rewritten.replace(HREF_ATTRIBUTE_PATTERN, ` href="${EMBEDDED_HREF_MARKER}"`);
  } else {
    rewritten = rewritten.replace(/^<image\b/i, `<image href="${EMBEDDED_HREF_MARKER}"`);
  }
  if (XLINK_HREF_ATTRIBUTE_PATTERN.test(rewritten)) {
    rewritten = rewritten.replace(
      XLINK_HREF_ATTRIBUTE_PATTERN,
      ` xlink:href="${EMBEDDED_HREF_MARKER}"`,
    );
  }
  return rewritten;
}

function escapeMarkupAttribute(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function cachedSceneDocumentAssetMarkupHref(record, fallbackHref = '') {
  const fallback = String(fallbackHref || '');
  const sourceHref = record?.embeddedHref
    ? String(record.embeddedHref)
    : fallback;
  if (!record?.embeddedHref) {
    return fallback;
  }
  if (
    record.embeddedMarkupHref &&
    record.embeddedMarkupHrefSource === sourceHref
  ) {
    return record.embeddedMarkupHref;
  }
  record.embeddedMarkupHrefSource = sourceHref;
  record.embeddedMarkupHref = /[&<>"']/.test(sourceHref)
    ? escapeMarkupAttribute(sourceHref)
    : sourceHref;
  return record.embeddedMarkupHref;
}

export function createSceneDocumentEmbeddedHrefByteCache(options = {}) {
  const requestedMaxBytes = Number(options.maxBytes);
  const requestedMaxEntries = Number(options.maxEntries);
  const maxBytes = Number.isFinite(requestedMaxBytes)
    ? Math.max(requestedMaxBytes, 0)
    : DEFAULT_ENCODED_HREF_CACHE_MAX_BYTES;
  const maxEntries = Number.isFinite(requestedMaxEntries)
    ? Math.max(Math.floor(requestedMaxEntries), 0)
    : DEFAULT_ENCODED_HREF_CACHE_MAX_ENTRIES;
  const entries = new Map();
  let byteLength = 0;

  const trim = () => {
    while (entries.size > maxEntries || byteLength > maxBytes) {
      const oldestKey = entries.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      const oldest = entries.get(oldestKey);
      byteLength -= oldest?.byteLength || 0;
      entries.delete(oldestKey);
    }
  };

  return {
    get(value) {
      const entry = entries.get(value);
      if (!entry) {
        return null;
      }
      entries.delete(value);
      entries.set(value, entry);
      return entry.bytes;
    },
    set(value, bytes) {
      if (!value || !(bytes instanceof Uint8Array) || !maxEntries || bytes.byteLength > maxBytes) {
        return false;
      }
      const previous = entries.get(value);
      if (previous) {
        byteLength -= previous.byteLength;
        entries.delete(value);
      }
      entries.set(value, {
        bytes,
        byteLength: bytes.byteLength,
      });
      byteLength += bytes.byteLength;
      trim();
      return entries.has(value);
    },
    clear() {
      entries.clear();
      byteLength = 0;
    },
    stats() {
      return {
        entries: entries.size,
        byteLength,
        maxEntries,
        maxBytes,
      };
    },
  };
}

export function createSceneDocumentEmbeddedBlobTemplate(markup) {
  const value = String(markup || '');
  const imageEntries = [];
  if (!value || !/<image[\s>]/i.test(value)) {
    return {
      markupLength: value.length,
      imageEntries,
    };
  }

  // This is a scan, not a rewrite. String.replace constructs another complete
  // SVG even when every callback returns its input, which can exhaust V8's
  // address space on dense documents before Blob construction even starts.
  for (const match of value.matchAll(IMAGE_TAG_PATTERN)) {
    const imageMarkup = match[0];
    const offset = match.index;
    const hrefMatch = imageMarkup.match(SOURCE_HREF_PATTERN);
    imageEntries.push({
      offset,
      length: imageMarkup.length,
      sourceHref: hrefMatch?.[1] || '',
      markedParts: imageMarkup.includes(EMBEDDED_HREF_MARKER)
        ? null
        : imageMarkupWithEmbeddedHrefMarker(imageMarkup).split(EMBEDDED_HREF_MARKER),
    });
  }

  return {
    markupLength: value.length,
    imageEntries,
  };
}

export function buildSceneDocumentEmbeddedBlobPartsFromTemplate(
  markup,
  template,
  resolveEmbeddedHref,
  encodedHrefByteCache = null,
) {
  const value = String(markup || '');
  const activeTemplate = template?.markupLength === value.length
    && Array.isArray(template?.imageEntries)
    ? template
    : createSceneDocumentEmbeddedBlobTemplate(value);
  if (
    !value
    || typeof resolveEmbeddedHref !== 'function'
    || !activeTemplate.imageEntries.length
  ) {
    return {
      parts: [value],
      replacementCount: 0,
      uniqueEncodedByteLength: 0,
      encodedCacheHitByteLength: 0,
      encodedCacheMissByteLength: 0,
      sourceHrefResolveCount: 0,
      sourceHrefReuseCount: 0,
      expandedMarkupLength: value.length,
    };
  }

  const encoder = new TextEncoder();
  const encodedHrefByValue = new Map();
  const parts = [];
  let cursor = 0;
  let replacementCount = 0;
  let uniqueEncodedByteLength = 0;
  let encodedCacheHitByteLength = 0;
  let encodedCacheMissByteLength = 0;
  let sourceHrefResolveCount = 0;
  let sourceHrefReuseCount = 0;
  let expandedMarkupLength = 0;
  const embeddedHrefBySource = new Map();

  const pushStringPart = (part) => {
    parts.push(part);
    expandedMarkupLength += part.length;
  };

  activeTemplate.imageEntries.forEach((entry) => {
    let embeddedHref = null;
    if (entry.sourceHref) {
      if (embeddedHrefBySource.has(entry.sourceHref)) {
        embeddedHref = embeddedHrefBySource.get(entry.sourceHref);
        sourceHrefReuseCount += 1;
      } else {
        embeddedHref = resolveEmbeddedHref(entry.sourceHref);
        embeddedHrefBySource.set(entry.sourceHref, embeddedHref);
        sourceHrefResolveCount += 1;
      }
    }
    if (
      typeof embeddedHref !== 'string'
      || !embeddedHref
      || !entry.markedParts
    ) {
      return;
    }

    pushStringPart(value.slice(cursor, entry.offset));
    let encodedHref = encodedHrefByValue.get(embeddedHref);
    if (!encodedHref) {
      encodedHref = encodedHrefByteCache?.get?.(embeddedHref) || null;
      if (encodedHref instanceof Uint8Array) {
        encodedCacheHitByteLength += encodedHref.byteLength;
      } else {
        encodedHref = encoder.encode(embeddedHref);
        encodedHrefByteCache?.set?.(embeddedHref, encodedHref);
        encodedCacheMissByteLength += encodedHref.byteLength;
      }
      encodedHrefByValue.set(embeddedHref, encodedHref);
      uniqueEncodedByteLength += encodedHref.byteLength;
    }
    entry.markedParts.forEach((part, index) => {
      pushStringPart(part);
      if (index < entry.markedParts.length - 1) {
        parts.push(encodedHref);
        replacementCount += 1;
        expandedMarkupLength += embeddedHref.length;
      }
    });
    cursor = entry.offset + entry.length;
  });

  pushStringPart(value.slice(cursor));
  return {
    parts,
    replacementCount,
    uniqueEncodedByteLength,
    encodedCacheHitByteLength,
    encodedCacheMissByteLength,
    sourceHrefResolveCount,
    sourceHrefReuseCount,
    expandedMarkupLength,
  };
}

export function buildSceneDocumentEmbeddedBlobParts(
  markup,
  resolveEmbeddedHref,
  encodedHrefByteCache = null,
) {
  const template = createSceneDocumentEmbeddedBlobTemplate(markup);
  return buildSceneDocumentEmbeddedBlobPartsFromTemplate(
    markup,
    template,
    resolveEmbeddedHref,
    encodedHrefByteCache,
  );
}
