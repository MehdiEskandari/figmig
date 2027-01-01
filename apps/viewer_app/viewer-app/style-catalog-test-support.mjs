import { createTypographySectionRenderer } from '../inspector/typography-section.js';
import {
  buildPageStyleCatalogTree,
  pageStyleCatalogEntries,
  pageStyleCatalogFolderKey,
  textStyleCatalogMetric,
} from './page-style-catalog-utils.js';
import { viewerFactoryPortSource, viewerFunctionSource } from './viewer-function-test-support.mjs';

// Exercise the same native definitions and command adapter that feed the Page inspector.
export function readStyleCatalog(viewer, nodes) {
  const declarations = ['localStyleNodes', 'documentStyleRows', 'readPageStyleCatalogSource',
    'styleRefLookupKey', 'resolveStyleNode', 'escapeHtml'];
  const styleNodeByRef = new Map();
  for (const style of nodes) {
    styleNodeByRef.set(style.id, style);
    if (style.key && style.version) styleNodeByRef.set(`${style.key}@${style.version}`, style);
  }
  const ports = {
    nodes, styleNodeByRef, buildPageStyleCatalogTree, pageStyleCatalogEntries,
    pageStyleCatalogFolderKey, textStyleCatalogMetric,
    paintDisplayColor: (paint, fallback) => paint?.color || fallback,
    contextMenuIdentity: record => nodes.indexOf(record),
  };
  return new Function(...Object.keys(ports), `
    ${declarations.map(name => viewerFunctionSource(viewer, name)).join('\n')}
    return { localStyleNodes, documentStyleRows, readPageStyleCatalogSource, styleRefLookupKey, resolveStyleNode, escapeHtml };
  `)(...Object.values(ports));
}

export function createPageStyle(viewer, styleKind, { editable = true, current = true } = {}) {
  const calls = [];
  const source = viewerFactoryPortSource(viewer, 'createInspectorPageReactAdapter', 'catalogCommand');
  const dispatch = new Function(
    'viewerSessionAllowsMutation', 'nativePagePaintEditor', 'createDocumentStyleFromSelection',
    `return (${source});`,
  )(() => editable, null, (...args) => calls.push(args));
  const accepted = dispatch({}, { kind: 'style-create', styleKind }, { isCurrent: () => current });
  return { accepted, calls };
}

export function typographyPicker(catalog, query = '') {
  return createTypographySectionRenderer({
    state: { designTextStyleSearch: query },
    utils: { formatMetric: String },
    isTextDesignSelection: node => node?.type === 'TEXT',
    primaryFontFamily: family => family,
    fontAvailability: () => ({ installed: true }),
    escapeHtml: catalog.escapeHtml,
    figmaIconMarkup: name => `<i data-icon="${catalog.escapeHtml(name)}"></i>`,
    designInspectorSidePopoverPosition: () => ({ left: 12, top: 24 }),
    styleRefLookupKey: catalog.styleRefLookupKey,
    styleNameForRef: ref => catalog.resolveStyleNode(ref)?.name,
    resolveStyleNode: catalog.resolveStyleNode,
    localStyleNodes: catalog.localStyleNodes,
    TEXT_STYLE_PRESETS: [],
  });
}
