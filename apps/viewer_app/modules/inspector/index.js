/**
 * Inspector Module Index
 *
 * Central export point for all inspector-related modules.
 *
 * Modules:
 * - inspector-core: Framework, lifecycle, tab management, section state
 * - prototype-panel: Prototype tab, interactions, flows, device frames
 * - code-panel: Code generation (CSS, HTML, React, Swift, Android)
 *
 * Usage:
 * ```javascript
 * import {
 *   createInspectorCore,
 *   createPrototypePanel,
 *   createCodePanel,
 * } from './modules/inspector/index.js';
 *
 * // Initialize with context
 * const inspectorCore = createInspectorCore(context);
 * const prototypePanel = createPrototypePanel(context);
 * const codePanel = createCodePanel(context);
 * ```
 */

export { createInspectorCore } from './inspector-core.js';
export { createPrototypePanel } from './prototype-panel.js';
export { createCodePanel } from './code-panel.js';
