import { exportSettingWithFormat } from './export-utils.js';
import { nextExportSettings } from './export-selection-utils.js';

const FIELDS = Object.freeze(['constraintMode', 'constraintValue', 'format', 'suffix', 'colorProfile',
  'imageResampling', 'ignoreOverlappingLayers', 'includeBoundingBox']);
const FORMATS = ['PNG', 'JPG', 'SVG', 'PDF'];
const PROFILES = ['sRGB (same as file)', 'sRGB', 'Display P3'];
const CONSTRAINTS = new Map([['0.5x', ['scale', .5]], ['0.75x', ['scale', .75]], ['1x', ['scale', 1]],
  ['1.5x', ['scale', 1.5]], ['2x', ['scale', 2]], ['3x', ['scale', 3]], ['4x', ['scale', 4]],
  ['512w', ['width', 512]], ['512h', ['height', 512]]]);

export function inspectorExportSettingSignature(settings, normalize) {
  return JSON.stringify((Array.isArray(settings) ? settings : []).map(setting => {
    const normalized = normalize(setting);return FIELDS.map(field => normalized[field]);
  }));
}

/** Plan against captured native records. Only the edited preset is normalized;
 * untouched rows and unknown decoder/provider metadata retain their identity. */
export function planInspectorExportCommand(source, command, normalize) {
  if (!source?.targets?.length || typeof normalize !== 'function' || !command) return null;
  if (source.mixed && command.kind !== 'add') return null;
  if (!['add', 'remove', 'constraint', 'format', 'color-profile', 'resampling', 'field', 'checkbox'].includes(command.kind)) return null;
  const indexed = command.kind !== 'add';
  if (indexed && (!Number.isInteger(command.index) || command.index < 0)) return null;
  const result = [];
  for (const target of source.targets) {
    const previous = target.record?.exportSettings;
    const authored = Array.isArray(previous) ? previous : [];
    if (indexed && !authored[command.index]) return null;
    let settings;
    if (command.kind === 'add') {
      const next = nextExportSettings(authored.map(normalize), normalize, { mixed: source.mixed });
      settings = source.mixed || !authored.length ? next : [next[0], ...authored];
    }
    else if (command.kind === 'remove') settings = authored.filter((_, index) => index !== command.index);
    else {
      const setting = normalize(authored[command.index]);let next = { ...setting };
      if (command.kind === 'constraint') {
        const constraint = CONSTRAINTS.get(command.value);
        if (!constraint || FORMATS.slice(2).includes(setting.format)) return null;
        next = { ...next, constraint: undefined, constraintMode: constraint[0], constraintValue: constraint[1] };
      } else if (command.kind === 'format') {
        if (!FORMATS.includes(command.value)) return null;
        // Repeated activation must not rewrite decoded constraint aliases.
        if (setting.format !== command.value) next = exportSettingWithFormat(next, command.value);
      } else if (command.kind === 'color-profile') {
        if (!PROFILES.includes(command.value)) return null;next.colorProfile = command.value;
      } else if (command.kind === 'resampling') {
        if (!['Detailed', 'Basic'].includes(command.value)) return null;next.imageResampling = command.value;
      } else if (command.kind === 'field') {
        if (command.field === 'suffix' && typeof command.value === 'string') next.suffix = command.value;
        else if (command.field === 'constraintValue' && Number.isFinite(command.value) && !FORMATS.slice(2).includes(setting.format)) {
          next.constraint = undefined;next.constraintValue = Math.max(.01, command.value);
        } else return null;
      } else if (command.kind === 'checkbox') {
        if (typeof command.value !== 'boolean' || !['ignoreOverlappingLayers', 'includeBoundingBox'].includes(command.field)
          || command.field === 'includeBoundingBox' && !source.boundingBoxAvailable) return null;
        next[command.field] = command.value;
      }
      next = normalize(next);
      settings = authored.slice();
      if (inspectorExportSettingSignature([setting], normalize) !== inspectorExportSettingSignature([next], normalize)) settings[command.index] = next;
    }
    const changed = inspectorExportSettingSignature(authored, normalize) !== inspectorExportSettingSignature(settings, normalize);
    result.push({ ...target, record: changed ? { ...target.record, exportSettings: settings } : target.record });
  }
  return result;
}

/** Cancellation restores only this gesture's metadata on the acknowledged
 * current record. Other authored fields are never replaced with an old record. */
export function restoreInspectorExportSettings(current, original) {
  if (!current?.targets || current.targets.length !== original?.targets?.length) return null;
  return current.targets.map((target, index) => {
    const before = original.targets[index];
    if (target.owner !== before.owner || target.id !== before.id) throw new Error('Export restore target changed');
    const record = { ...target.record };
    if (Object.hasOwn(before.record, 'exportSettings')) record.exportSettings = before.record.exportSettings;
    else delete record.exportSettings;
    return { ...target, record };
  });
}
