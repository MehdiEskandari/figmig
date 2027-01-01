import { parseTypographyMetricInput, stepTypographyMetricInput } from './inspector-typography-values.js';
import { TYPOGRAPHY_SETTINGS_PROPERTIES, parseTypographySettingsInput, stepTypographySettingsInput } from './inspector-typography-settings.js';

/** Typed native commands; no synthetic events or serialized native HTML. */
export function createInspectorTypographyReactAdapter({ editorUi, getContext, read, begin, preview, finish, execute, step, fonts, settings, variables, styles }) {
  editorUi?.connectInspectorTypography?.(Object.freeze({ context: getContext, read,
    parse: (property, raw) => TYPOGRAPHY_SETTINGS_PROPERTIES.includes(property) ? parseTypographySettingsInput(property, raw) : parseTypographyMetricInput(property, raw),
    step: (property, raw, delta) => TYPOGRAPHY_SETTINGS_PROPERTIES.includes(property) ? stepTypographySettingsInput(property, raw, delta)
      : (step || stepTypographyMetricInput)(property, raw, delta), begin, preview, finish, execute, fonts, settings, variables, styles }));
  return Object.freeze({
    publish: () => editorUi?.publishInspectorTypography?.(),
    cancelInteractions: () => editorUi?.cancelInspectorTypographyInteractions?.(),
    dispose: () => editorUi?.disconnectInspectorTypography?.(),
  });
}
