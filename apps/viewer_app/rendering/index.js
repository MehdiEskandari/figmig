/**
 * Rendering Layer - Central Export
 *
 * Provides factory functions for rendering subsystems:
 * - Scene document renderer (tiling, caching, rasterization)
 * - Scene GPU builder (command generation)
 * - Text atlas manager (glyph rasterization)
 * - Render host manager (WebGL integration)
 * - Snapshot builder (scene snapshots)
 * - Render utilities (shared helpers)
 */

export { createSceneDocumentRenderer } from './scene-document.js';
export { createSceneGpuBuilder } from './scene-gpu.js';
export { createTextAtlasManager } from './text-atlas.js';
export { createRenderHostManager } from './render-host.js';
export { createSnapshotBuilder } from './snapshot-builder.js';
