const MAPPING_KEYS = Object.freeze([
  'codeConnect',
  'devModeCodeConnect',
  'code_connect',
  'codeComponent',
]);

function firstObject(...values) {
  return values.find((value) => value && typeof value === 'object' && !Array.isArray(value)) || null;
}

function firstText(...values) {
  for (const value of values) {
    const text = String(value ?? '').trim();
    if (text) return text;
  }
  return '';
}

function mappingSource(node) {
  for (const owner of [node, node?.mainComponent, node?.component]) {
    for (const key of MAPPING_KEYS) {
      const value = owner?.[key];
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        return value;
      }
    }
  }
  return null;
}

function languageId(value) {
  const language = String(value || '').trim().toLowerCase();
  if (['swift', 'swiftui', 'ios'].includes(language)) return 'swiftui';
  if (['kotlin', 'compose', 'jetpack-compose', 'android'].includes(language)) return 'compose';
  return 'react';
}

function codeIdentifier(value, fallback = 'Component') {
  const words = String(value || '')
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^a-zA-Z0-9_$]+/)
    .filter(Boolean);
  const joined = words.map((word) => word.slice(0, 1).toUpperCase() + word.slice(1)).join('');
  const identifier = joined.replace(/^[^a-zA-Z_$]+/, '');
  return identifier || fallback;
}

function propertyValue(node, designName) {
  const properties = firstObject(
    node?.componentProperties,
    node?.variantProperties,
    node?.variantProps,
    node?.properties,
  );
  const candidate = properties?.[designName];
  if (candidate && typeof candidate === 'object') {
    return candidate.value ?? candidate.defaultValue ?? candidate.text ?? '';
  }
  return candidate ?? '';
}

function normalizedProps(node, rawProps) {
  const entries = Array.isArray(rawProps)
    ? rawProps.map((entry) => [entry?.designName || entry?.name || entry?.property, entry])
    : Object.entries(firstObject(rawProps) || {});
  return entries
    .map(([designName, raw]) => {
      if (!designName) return null;
      const definition = raw && typeof raw === 'object' ? raw : { codeName: raw };
      const codeName = firstText(
        definition.codeName,
        definition.code,
        definition.prop,
        definition.parameter,
        designName,
      );
      const value = propertyValue(node, designName);
      const fallback = definition.defaultValue ?? definition.value ?? '';
      return {
        designName: String(designName),
        codeName,
        value: value === '' || value === undefined || value === null ? fallback : value,
      };
    })
    .filter((entry) => entry?.codeName);
}

function quoted(value) {
  if (typeof value === 'boolean' || typeof value === 'number') return String(value);
  return JSON.stringify(String(value ?? ''));
}

function reactSnippet(mapping) {
  const props = mapping.props
    .map(({ codeName, value }) => `${codeName}=${typeof value === 'string' ? quoted(value) : `{${quoted(value)}}`}`)
    .join(' ');
  const usage = props ? `<${mapping.componentName} ${props} />` : `<${mapping.componentName} />`;
  return mapping.importPath
    ? `import { ${mapping.componentName} } from ${quoted(mapping.importPath)};\n\n${usage}`
    : usage;
}

function nativeSnippet(mapping, separator) {
  const props = mapping.props
    .map(({ codeName, value }) => `${codeName}${separator}${quoted(value)}`)
    .join(', ');
  return `${mapping.componentName}(${props})`;
}

export function normalizeDevModeCodeConnect(node) {
  const source = mappingSource(node);
  if (!source) return null;
  const componentName = codeIdentifier(firstText(
    source.componentName,
    source.component,
    source.name,
    node?.mainComponent?.name,
    node?.name,
  ));
  const importPath = firstText(source.importPath, source.import_path, source.module, source.package);
  const sourceUrl = firstText(source.sourceUrl, source.source_url, source.url, source.repositoryUrl);
  const filePath = firstText(source.filePath, source.file_path, source.path);
  const language = languageId(firstText(source.language, source.framework, source.platform));
  const props = normalizedProps(node, source.props || source.propMappings || source.properties);
  return {
    componentName,
    importPath,
    sourceUrl,
    filePath,
    language,
    props,
  };
}

export function devModeCodeConnectSnippet(node) {
  const mapping = normalizeDevModeCodeConnect(node);
  if (!mapping) return '';
  if (mapping.language === 'swiftui') return nativeSnippet(mapping, ': ');
  if (mapping.language === 'compose') return nativeSnippet(mapping, ' = ');
  return reactSnippet(mapping);
}
