import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const viewerCss = await readFile(new URL('../viewer.css', import.meta.url), 'utf8');
const iconSource = await readFile(new URL('./figma-icon-markup.js', import.meta.url), 'utf8');
const stateSource = await readFile(new URL('../state/create-state.js', import.meta.url), 'utf8');

function cssRule(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return viewerCss.match(new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`))?.[1] || '';
}

test('solid Fill picker keeps the measured Figma shell and viewport placement', () => {
  assert.match(viewerSource, /state\.colorPickerContrastOpen \? 569 : 537/);
  assert.match(viewerSource, /const viewportBottomGap = 16;/);
  assert.match(viewerSource, /anchorRect\.left - width - \(isLayoutGuideEditor \? 72 : 22\)/);
});

test('solid Fill picker uses Figma spectrum, slider, format, and swatch rhythm', () => {
  assert.match(cssRule('.design-color-picker-body'), /padding:\s*16px 0 0;/);
  assert.match(cssRule('.design-color-picker-controls'), /height:\s*52px;/);
  assert.match(cssRule('.design-color-picker-sliders'), /gap:\s*4px;/);
  assert.match(cssRule('.design-color-slider'), /height:\s*24px;/);
  assert.match(cssRule('.design-color-picker-popover:not(.design-color-picker-popover--draw-color):has(.design-color-spectrum) .design-color-picker-format-row'), /height:\s*40px;/);
  assert.match(cssRule('.design-fill-picker-input,\n    .design-fill-picker-opacity'), /height:\s*24px;/);
  assert.match(cssRule('.design-fill-picker-inputs'), /gap:\s*1px;/);
  assert.match(cssRule('.design-fill-picker-input'), /padding:\s*0 8px;/);
  assert.match(cssRule('.design-fill-picker-select'), /font-weight:\s*450;/);
  assert.match(cssRule('.design-color-picker-popover'), /--figma-panel-surface:\s*#383838;/);
  assert.match(cssRule('.design-color-picker-swatch-grid'), /gap:\s*8px;/);
  assert.match(cssRule('.design-color-picker-popover:not(.design-color-picker-popover--draw-color):has(.design-color-spectrum) .design-color-picker-swatches'), /gap:\s*4px;[\s\S]*padding-top:\s*11px;/);
  assert.match(cssRule('.design-color-picker-popover:not(.design-color-picker-popover--draw-color):has(.design-color-spectrum) .design-color-picker-swatch-grid'), /padding:\s*4px 16px 10px;/);
  assert.match(cssRule('.design-color-picker-swatch'), /border-radius:\s*20%;/);
});

test('Fill picker exposes the recovered Figma Shader slot and exact icon path', () => {
  assert.match(viewerSource, /\['CUSTOM', 'paintShader', 'Shader'\]/);
  assert.match(iconSource, /paintShader:[\s\S]*M16 6a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H8/);
  assert.match(iconSource, /m6\.585 6\.723a\.5\.5 0 0 1 \.831\.554/);
  assert.match(viewerSource, /colorPickerPaintType === 'CUSTOM'[\s\S]*?return;/);
});

test('Fill picker labels its close and swatch controls like live Figma', () => {
  assert.match(viewerSource, /title="Close" aria-label="Close" data-design-color-picker-close/);
  assert.match(viewerSource, /aria-label="Solid color hex: \$\{escapeHtml\(swatch\.hex\)\}"/);
  assert.match(stateSource, /colorPickerColorModel:\s*'hex'/);
});

test('contrast checker owns category thresholds, pass semantics, and autocorrect mutation', () => {
  assert.match(viewerSource, /contrastThresholdForCategory\(contrastCategory, contrastContext, contrastLevel\)/);
  assert.match(viewerSource, /contrastCategoryLabel\('auto', contrastContext\)/);
  assert.match(viewerSource, /\$\{contrastLevel\} Contrast standard met\./);
  assert.match(viewerSource, /aria-disabled="true"/);
  assert.match(viewerSource, /data-color-picker-contrast-autocorrect="true"/);
  assert.match(viewerSource, /event\.target\.closest\('\[data-color-picker-contrast-autocorrect\]'\)/);
  assert.match(viewerSource, /autocorrectColorForContrast\(currentColor, background, threshold\)/);
  assert.match(viewerSource, /paintWithPickerColor\(paint, rgbaFromParts\(\{/);
  assert.match(viewerSource, /contrastLevelLabel\('AAA', contrastCategory, contrastContext\)/);
  assert.match(viewerSource, /contrastLevelAvailable\('AAA', contrastCategory, contrastContext\)/);
  assert.match(viewerSource, /if \(!contrastLevelAvailable\(contrastLevel, contrastCategory, contrastContext\)\)[\s\S]*?state\.colorPickerContrastLevel = 'AA'/);
  assert.match(viewerSource, /function contrastBackgroundColorForNode\(node\)/);
  assert.match(viewerSource, /nodeById\.get\(node\?\.parentId\)/);
  assert.match(viewerSource, /readPaintCollection\(entry, 'fills'\)\.slice\(\)\.reverse\(\)/);
  assert.match(viewerSource, /contrastBackgroundColorForNode\(contrastSelectionNode\)/);
});

test('Gradient conversion and stop rows follow the live Figma ownership model', () => {
  assert.match(viewerSource, /defaultGradientEndColor = defaultGradientCompanionColor\(currentColor\)/);
  assert.match(viewerSource, /function figmaColorChannelByte\([\s\S]*?Math\.abs\(fraction - 0\.5\)[\s\S]*?lower % 2 === 0/);
  assert.match(viewerSource, /function gradientStopColorAtPosition\([\s\S]*?return rgbaFromPreciseParts\(\{/);
  assert.match(viewerSource, /safeStops\.length === 1 && !Number\.isFinite\(position\)[\s\S]*?Number\(anchor\.position\) >= 0\.5 \? 0 : 1[\s\S]*?defaultGradientCompanionColor\(anchor\.color\)/);
  assert.match(viewerSource, /role="listbox" aria-label="Paint type" aria-haspopup="listbox"/);
  assert.match(viewerSource, /aria-controls="\$\{escapeHtml\(gradientTypeMenuId\)\}" aria-owns="\$\{escapeHtml\(gradientTypeMenuId\)\}" aria-activedescendant="\$\{escapeHtml\(activeGradientTypeOptionId\)\}"/);
  assert.match(viewerSource, /id="\$\{escapeHtml\(gradientTypeMenuId\)\}" role="listbox"/);
  assert.match(viewerSource, /role="option" aria-selected="\$\{rawTypeName === value \? 'true' : 'false'\}" aria-label="\$\{escapeHtml\(label\)\}"/);
  assert.match(viewerSource, /figmaIconMarkup\('checkMenu'\)/);
  assert.match(iconSource, /checkMenu:[\s\S]*?M15\.584 7\.722[\s\S]*?2\.568 2\.569z/);
  assert.match(viewerSource, /<div class="design-color-picker-gradient-stop[\s\S]*?aria-hidden="true"[\s\S]*?data-color-picker-gradient-stop=/);
  assert.doesNotMatch(viewerSource, /design-color-picker-stop-row[^>]*role="button"/);
  assert.match(viewerSource, /aria-label="Gradient stop position"/);
  assert.match(viewerSource, /role="combobox" aria-autocomplete="list" aria-expanded="false"[\s\S]*?aria-label="Gradient Stop Color"/);
  assert.match(viewerSource, /aria-label="Opacity" data-color-picker-gradient-field="opacity"/);
  assert.match(viewerSource, /aria-label="Delete gradient stop"/);
  assert.equal((viewerSource.match(/if \(stops\.length <= 1\)/g) || []).length, 1);
  assert.match(viewerSource, /\$\{stops\.length > 1 \? `<button class="design-fill-picker-head-action"[\s\S]*?aria-label="Delete gradient stop"/);
  assert.match(viewerSource, /if \(stopCount <= 1\)/);
  assert.match(viewerSource, /const height = isGradientStopColorPicker\s*\? 496/);
  assert.equal((viewerSource.match(/window\.innerHeight - 496 - 16/g) || []).length, 4);
  assert.match(viewerSource, /function syncVisibleGradientStopDom\([\s\S]*?data-color-picker-gradient-stop-row[\s\S]*?data-color-picker-gradient-strip[\s\S]*?Solid color hex: \$\{stopHex\}[\s\S]*?cachedDesignFlyoutHtml = el\.designFlyoutRoot\.innerHTML/);
  assert.match(viewerSource, /function updatePaintGradientStop\([\s\S]*?syncVisibleGradientStopDom\(collection, index, stopIndex\)/);
  assert.match(viewerSource, /function persistCommittedPaintMutation\([\s\S]*?normalizedCollection === 'drawColor'[\s\S]*?persistLocalScene\(\)/);
  assert.match(viewerSource, /function endPaintMutationPreview\(\)[\s\S]*?persistCommittedPaintMutation\(state\.paintMutationPreview\.collection\)/);
  assert.equal((viewerSource.match(/persistCommittedPaintMutation\((?:drag|scrub)\.collection\)/g) || []).length, 3);
  assert.match(viewerSource, /commitGradientPickerFieldPreview\(gradientField\)[\s\S]*?persistCommittedPaintMutation\(gradientField\.dataset\.designCollection \|\| 'fills'\)/);
  assert.match(viewerSource, /persistCommittedPaintMutation\(dragCollection\)[\s\S]*?schedulePaintMutationRefresh/);
  assert.match(viewerSource, /querySelectorAll\('\[data-design-paint-editor-open="true"\]'\)[\s\S]*?setAttribute\('aria-expanded', 'false'\)/);
});
