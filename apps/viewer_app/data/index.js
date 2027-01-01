/**
 * Data Layer - Index
 *
 * This module exports all data layer utilities for working with
 * Figma document data: nodes, components, styles, fonts, images, and variables.
 *
 * Usage:
 *   import * as Data from './data/index.js';
 *
 *   // Create helpers bound to your data
 *   const nodeQueries = Data.createNodeQueries(nodeById);
 *   const componentResolver = Data.createComponentResolver(nodeById, componentById);
 *   const styleResolver = Data.createStyleResolver(data);
 *   const fontManager = Data.createFontManager(data);
 *   const imageManager = Data.createImageManager(data);
 *   const variableResolver = Data.createVariableResolver(data);
 */

export { createNodeQueries, NodeTypes } from './node-queries.js';
export { createComponentResolver, ComponentProps } from './component-resolver.js';
export { createStyleResolver, StyleTypes, PaintHelpers, EffectHelpers } from './style-resolver.js';
export { createFontManager, FontWeights, TextDecoration } from './font-manager.js';
export { createImageManager, ImageScaleModes, ImageTransform, ImageCache } from './image-manager.js';
export { createVariableResolver, VariableTypes, VariableScopes, VariableHelpers } from './variable-resolver.js';
