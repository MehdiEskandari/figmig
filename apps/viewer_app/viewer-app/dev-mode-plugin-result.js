import { devModeCodeText, devModeSelectionColors } from './dev-mode-inspector.js';

/** Existing local generators, with captured native target/preferences supplied
 * explicitly. These are synchronous calculators, not third-party providers. */
export function calculateDevModePluginResult(pluginId, node, ui, childCount = 0) {
  if (!node) return null;
  const nodeId = node.sourceLocalObjectId || node.id || '';
  const colors = devModeSelectionColors(node);
  let title = 'Plugin result';let lines = [];let copyText = '';
  if (pluginId === 'figma-to-code') {
    title = 'Figmig to Code';
    copyText = devModeCodeText(node, ui.language || 'css', ui.unit || 'px');
    lines = [`${String(ui.language || 'css').toUpperCase()} generated from the selected layer.`,
      `${copyText.split('\n').length} lines are ready to copy.`];
  } else if (pluginId === 'variables-to-css') {
    title = 'Variables to CSS';
    const tokenBase = String(node.name || 'layer').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'layer';
    copyText = `:root {\n${colors.map((color, index) => `  --${tokenBase}-${index + 1}: ${color.css};`).join('\n')}\n}`;
    lines = colors.length ? [`${colors.length} color token${colors.length === 1 ? '' : 's'} generated.`, 'Tokens preserve effective paint opacity.']
      : ['No solid or gradient colors were found on this layer.'];
  } else if (pluginId === 'design-lint') {
    title = 'Design Lint';const issues = [];
    const genericName = /^(frame|group|rectangle|ellipse|vector|text)(\s+\d+)?$/i.test(String(node.name || ''));
    if (!node.name || genericName) issues.push('Rename the layer to express its role.');
    if ((Number(node.width) || 0) < 44 || (Number(node.height) || 0) < 44) issues.push('Review the 44 px interactive target recommendation.');
    if (childCount && !['HORIZONTAL', 'VERTICAL'].includes(String(node.layoutMode || '').toUpperCase())) issues.push('Consider Auto Layout for this container.');
    if (colors.length > 3) issues.push('Review whether repeated colors should use shared variables.');
    const padding = [node.paddingTop, node.paddingRight, node.paddingBottom, node.paddingLeft].map(value => Number(value) || 0);
    if (Math.abs(padding[0] - padding[2]) > 0.5 || Math.abs(padding[1] - padding[3]) > 0.5) issues.push('Padding is asymmetric; confirm that it is intentional.');
    lines = issues.length ? issues : ['No common handoff issues found.'];
    copyText = `${node.name || 'Layer'} — Design Lint\n${lines.map(line => `- ${line}`).join('\n')}`;
  } else if (pluginId === 'anima') {
    title = 'Anima';const css = devModeCodeText(node, 'css');
    copyText = `${css}\n\n@media (max-width: 768px) {\n  ${String(node.name || 'layer').toLowerCase().replace(/[^a-z0-9_-]+/g, '-')} {\n    max-width: 100%;\n  }\n}`;
    lines = ['Responsive CSS generated from the selected layer.', 'The output keeps the current dimensions and adds a narrow-screen constraint.'];
  } else return null;
  return Object.freeze({ pluginId, nodeId, title, lines: Object.freeze(lines), copyText });
}
