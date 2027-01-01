import { createInspectorPaintSectionReactAdapter } from './inspector-paint-section-react-adapter.js';

// Keep the mounted Fill API and every capture/history/resource boundary intact.
export function createInspectorFillReactAdapter(native) {
  return createInspectorPaintSectionReactAdapter(native, { collection: 'fills' });
}
