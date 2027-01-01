// Compare editable settings, not decoder bookkeeping or object key order.
const SETTING_FIELDS = [
  'constraintMode', 'constraintValue', 'format', 'suffix', 'colorProfile',
  'imageResampling', 'ignoreOverlappingLayers', 'includeBoundingBox',
];

export function buildExportSelectionModel(nodes, normalizeSetting) {
  const owners = Array.from(new Map((nodes || []).filter((node) => node?.id)
    .map((node) => [node.id, node])).values());
  if (owners.length < 2) return owners[0] || null;
  const lists = owners.map((node) => (Array.isArray(node.exportSettings) ? node.exportSettings : []).map(normalizeSetting));
  const signature = (settings) => JSON.stringify(settings.map((setting) =>
    SETTING_FIELDS.map((key) => setting[key])));
  const firstSignature = signature(lists[0]);
  const mixed = lists.some((list) => signature(list) !== firstSignature);
  return {
    id: `export-selection:${JSON.stringify(owners.map((node) => node.id))}`,
    name: `${owners.length} layers`,
    type: owners.every((node) => node.type === 'TEXT') ? 'TEXT' : 'SELECTION',
    exportSelectionCount: owners.length,
    exportSettingsMixed: mixed,
    exportSettings: mixed ? [] : lists[0],
  };
}

export function nextExportSettings(settings, normalizeSetting, { mixed = false } = {}) {
  if (mixed || !settings.length) return [normalizeSetting({})];
  // New scale presets appear before the authored list. Keep the old rows intact.
  const scales = new Set(settings.filter((setting) => setting.constraintMode === 'scale')
    .map((setting) => Number(setting.constraintValue)));
  let scale = 1;
  while (scales.has(scale)) scale += 1;
  return [normalizeSetting({ constraintMode: 'scale', constraintValue: scale,
    suffix: scale > 1 ? `@${scale}x` : '' }), ...settings];
}

export function buildSelectionExportPlan(nodes, normalizeSetting, maxEntries = 256) {
  const plan = [];
  for (const node of nodes || []) {
    // A mixed selection exports each layer's authored settings, including all
    // rows. Layers with no settings do not acquire a synthetic export preset.
    for (const setting of Array.isArray(node?.exportSettings) ? node.exportSettings : []) {
      if (plan.length >= maxEntries) throw new Error('Select fewer export settings (maximum 256 files).');
      plan.push({ node, setting: normalizeSetting(setting) });
    }
  }
  return plan;
}
