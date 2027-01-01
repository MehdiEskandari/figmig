/** Captured record commands and existing product messages. Presets are copied
 * once from the native immutable catalog, never accepted from the UI payload.
 * Mutation uses the same full-record planner/installer as color gestures. */
export function createPaintEditorRecordActions(native) {
  const presets = new Map(native.shaderPresets.map(preset => [preset.id, Object.freeze({
    id: preset.id, name: preset.name, preview: preset.preview,
  })]));
  function current(snapshot, protocol) {
    return snapshot.context.available && snapshot.context.editable && protocol.isCurrent();
  }
  return Object.freeze({
    'shader-preset'(snapshot, _target, command, protocol) {
      const preset = presets.get(command.id);
      if (!preset || !current(snapshot, protocol)) return false;
      const plan = native.planRecords(snapshot, paint => ({ valid: true, nextPaint: {
        ...native.defaultPaintForType('CUSTOM', paint), shaderPreset: preset.id,
        shaderName: preset.name, shaderPreview: preset.preview,
      } }), { isCurrent: protocol.isCurrent });
      if (!plan || !current(snapshot, protocol)) return false;
      const accepted = plan.changed ? native.install(snapshot, plan, protocol, { kind: 'command', command })
        : protocol.acceptUnchanged();
      return { accepted: accepted === true, ui: { shaderOpen: false, shaderSearch: '' } };
    },
    'shader-action'(snapshot, _target, command, protocol) {
      if (!['create', 'agents', 'upgrade'].includes(command.action) || !current(snapshot, protocol)) return false;
      if (!protocol.acceptUnchanged()) return false;
      if (command.action === 'create') return { accepted: true, ui: { shaderOpen: false, shaderUpgradeOpen: true } };
      native.hint(command.action === 'agents' ? 'Create with agents is available from Figmig Shader fills.'
        : 'Close this dialog and select a preset in the shader gallery.', 1800);
      return true;
    },
    'make-image'(snapshot, _target, _command, protocol) {
      if (!current(snapshot, protocol) || !protocol.acceptUnchanged()) return false;
      native.hint('Figmig Make image generation is not available in this local viewer yet.', 1800);
      return true;
    },
  });
}
