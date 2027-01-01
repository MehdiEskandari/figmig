export function fillInspectorPresentationEntries(paints = []) {
  return (Array.isArray(paints) ? paints : [])
    .map((paint, index) => ({ paint, index }))
    .reverse();
}

export function fillReorderDestinationSourceIndex(
  displaySourceIndices = [],
  fromIndex,
  targetIndex,
  placement = 'before',
) {
  const display = (Array.isArray(displaySourceIndices) ? displaySourceIndices : [])
    .filter((index) => Number.isInteger(index));
  if (
    !Number.isInteger(fromIndex)
    || !Number.isInteger(targetIndex)
    || fromIndex === targetIndex
    || !display.includes(fromIndex)
    || !display.includes(targetIndex)
  ) {
    return null;
  }
  const nextDisplay = display.filter((index) => index !== fromIndex);
  const targetDisplayIndex = nextDisplay.indexOf(targetIndex);
  if (targetDisplayIndex < 0) {
    return null;
  }
  nextDisplay.splice(
    targetDisplayIndex + (placement === 'after' ? 1 : 0),
    0,
    fromIndex,
  );
  const nextSourceIndex = nextDisplay.reverse().indexOf(fromIndex);
  return nextSourceIndex === fromIndex ? null : nextSourceIndex;
}

export function frameSupportsBackgroundVisibleInExports(node) {
  return !!(
    node
    && node.__mixedSelection !== true
    && String(node.type || '').toUpperCase() === 'FRAME'
    && Array.isArray(node.fills)
    && node.fills.length
    && Array.isArray(node.exportSettings)
    && node.exportSettings.length
  );
}

export function createFillSectionRenderer(context) {
  const {
    state,
    utils,
    escapeHtml,
    figmaIconMarkup,
    designMenuIsOpen,
    paintDisplayColor,
    paintPreviewBackground,
    assetPreviewUrlForPaint,
    designVariableNameForPaint,
    paintColorVariableId = (paint) => String(paint?.colorVariableId || ''),
    designVariableInspectorLabel,
    colorHexToken,
    paintKindLabel,
    selectedId,
  } = context;

  function currentSelectedId() {
    return typeof selectedId === 'function' ? selectedId() : selectedId;
  }

  function designFillHeaderActionsMarkup(collection = 'fills', label = 'fill', options = {}) {
    const menuId = `paint-apply-styles-${collection}`;
    const applyStylesOpen = designMenuIsOpen?.(menuId) === true;
    const sectionLabel = String(label || 'fill').replace(/^./, (char) => char.toUpperCase());
    const addLabel = String(options.addLabel || label || 'fill');
    return `
      <span class="design-section-actions">
        <span class="design-fill-header-icons">
          <button class="design-fill-header-action${applyStylesOpen ? ' is-open' : ''}" type="button" title="Apply styles and variables" aria-label="${escapeHtml(sectionLabel)}, Apply styles and variables" data-design-menu-trigger="${escapeHtml(menuId)}" aria-haspopup="dialog" aria-expanded="${applyStylesOpen ? 'true' : 'false'}">
            ${figmaIconMarkup('fillStylesVariables')}
          </button>
          <button class="design-fill-header-action" type="button" title="Add ${escapeHtml(addLabel)}" aria-label="Add ${escapeHtml(addLabel)}" data-design-add="${escapeHtml(collection)}">
            ${figmaIconMarkup('plus')}
          </button>
        </span>
      </span>
    `;
  }

  function isActiveFillEditor(collection, index) {
    return !!(
      state.activeColorEditor &&
      state.activeColorEditor.nodeId === currentSelectedId() &&
      state.activeColorEditor.collection === collection &&
      state.activeColorEditor.index === index
    );
  }

  function isActiveFillHexAutocomplete(collection, index) {
    return !!(
      state.fillHexAutocomplete &&
      state.fillHexAutocomplete.nodeId === currentSelectedId() &&
      state.fillHexAutocomplete.collection === collection &&
      state.fillHexAutocomplete.index === index
    );
  }

  function designFillRowMarkup(paint, index, collection = 'fills', options = {}) {
    const paintLabel = collection === 'strokes' ? 'stroke' : 'fill';
    const multiSelection = options.node?.__mixedSelection === true || options.multiSelection === true;
    const color = paintDisplayColor(paint, 'rgba(255,255,255,1)');
    const opacityValue = Math.round(utils.clamp(paint?.opacity ?? 1, 0, 1) * 100);
    const opacityCurrentValue = utils.clamp(paint?.opacity ?? 1, 0, 1);
    const background = paintPreviewBackground(paint, color);
    const paintType = String(paint?.type || '').toUpperCase();
    const isVideoPaint = paintType === 'VIDEO';
    const isImagePaint = paintType === 'IMAGE' || isVideoPaint;
    const imagePreviewUrl = isImagePaint ? assetPreviewUrlForPaint(paint) : '';
    const isGradientPaint = String(paint?.type || '').toUpperCase().startsWith('GRADIENT');
    const gradientLabel = isGradientPaint
      ? (paintKindLabel?.(paint) || 'Gradient')
      : '';
    const gradientTypeLabel = gradientLabel.replace(/\s+gradient$/i, '');
    const active = isActiveFillEditor(collection, index);
    const hexAutocompleteOpen = isActiveFillHexAutocomplete(collection, index);
    const boundVariableLabel = paintColorVariableId(paint)
      ? designVariableNameForPaint?.(paint, color) || ''
      : '';
    // A matching resolved color is not evidence of a variable binding. Figma
    // shows the variable carrier only when the paint owns an explicit binding.
    const variableLabel = options.suppressVariableLabel !== true ? boundVariableLabel : '';
    const isVariablePaint = !!variableLabel && !isImagePaint;
    const isPlainSolidPaint = !isImagePaint && !isGradientPaint && !isVariablePaint;
    const valueButtonTag = isImagePaint || isGradientPaint || isVariablePaint ? 'button' : 'div';
    const colorHex = colorHexToken(color);
    const compactColorHex = colorHex.length === 6
      && colorHex[0] === colorHex[1]
      && colorHex[2] === colorHex[3]
      && colorHex[4] === colorHex[5]
      ? `${colorHex[0]}${colorHex[2]}${colorHex[4]}`
      : colorHex;
    const fillValueButtonClass = [
      'design-fill-value-button',
      isImagePaint ? 'is-image-fill' : '',
      isGradientPaint ? 'is-gradient-fill' : '',
      !isImagePaint && !isGradientPaint ? 'is-color-fill' : '',
      variableLabel && !isImagePaint && !isGradientPaint ? 'has-variable' : '',
      active ? 'is-active' : '',
    ].filter(Boolean).join(' ');
    const opacityControlMarkup = multiSelection
      ? `<button
          class="design-fill-opacity-scrub"
          type="button"
          title="Edit ${escapeHtml(paintLabel)} opacity for every selected layer"
          aria-label="${escapeHtml(`${paintLabel} opacity ${opacityValue}%`)}"
          data-design-paint-editor-open="true"
          aria-haspopup="dialog"
          aria-expanded="${active ? 'true' : 'false'}"
          data-design-collection="${escapeHtml(collection)}"
          data-design-index="${escapeHtml(index)}"
        >
          <span class="design-fill-opacity-value" data-design-fill-opacity-value="true">${escapeHtml(String(opacityValue))}</span>
          <span class="design-fill-opacity-percent" aria-hidden="true">%</span>
        </button>`
      : `<label
          class="design-fill-opacity-scrub is-scrubbable"
          title="Opacity"
          aria-label="Opacity"
          data-design-action="paint-opacity"
          data-design-step="0.004"
          data-design-min="0"
          data-design-max="1"
          data-design-current-value="${escapeHtml(opacityCurrentValue)}"
          data-design-collection="${escapeHtml(collection)}"
          data-design-index="${escapeHtml(index)}"
        >
          <input
            class="design-fill-opacity-input"
            type="text"
            autocomplete="off"
            spellcheck="false"
            value="${escapeHtml(String(opacityValue))}"
            data-design-fill-opacity-input="true"
            data-design-fill-opacity-value="true"
            data-design-collection="${escapeHtml(collection)}"
            data-design-index="${escapeHtml(index)}"
            data-last-committed-value="${escapeHtml(String(opacityValue))}"
          >
          <span class="design-fill-opacity-handle" aria-hidden="true">
            <span class="design-fill-opacity-percent">%</span>
          </span>
        </label>`;
    const rowReorderable = collection === 'fills';
    return `
      <div
        class="design-fill-row${paint?.visible === false ? ' is-hidden' : ''}${active ? ' is-active' : ''}${rowReorderable ? ' is-reorderable' : ''}${isVariablePaint ? ' is-variable-paint' : ''}"
        data-layer-collection="${escapeHtml(collection)}"
        data-layer-index="${escapeHtml(index)}"
      >
        ${rowReorderable ? `
        <div
          class="design-fill-row-grabber"
          data-design-fill-row-grabber="true"
          data-layer-collection="${escapeHtml(collection)}"
          data-layer-index="${escapeHtml(index)}"
          aria-label="Drag to reorder fill"
          role="button"
          tabindex="0"
        >
          <span class="design-fill-row-grabber-icon" aria-hidden="true">
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="32" viewBox="0 0 16 32" focusable="false">
              <path fill="currentColor" fill-opacity="1" fill-rule="evenodd" stroke="none" d="M5 12.5h6v1H5zm0 3h6v1H5zm0 3h6v1H5z"></path>
            </svg>
          </span>
        </div>
        ` : ''}
        <${valueButtonTag}
          class="${fillValueButtonClass}"
          ${isImagePaint || isGradientPaint || isVariablePaint ? `type="button"
            data-design-paint-editor-open="true"
            data-design-collection="${escapeHtml(collection)}"
            data-design-index="${escapeHtml(index)}"
            aria-haspopup="dialog"
            aria-expanded="${active ? 'true' : 'false'}"
            aria-label="${escapeHtml(isVariablePaint ? `Color Variable ${variableLabel} with value #${compactColorHex} · ${opacityValue}%` : isGradientPaint ? gradientLabel : `Edit ${paintLabel}`)}"
            title="Edit ${escapeHtml(paintLabel)}"` : ''}
        >
          ${isImagePaint
            ? `<span class="design-fill-image-chit${imagePreviewUrl ? ' has-preview' : ' is-media-placeholder'}" aria-hidden="true">${imagePreviewUrl ? `<img src="${escapeHtml(imagePreviewUrl)}" alt="" draggable="false">` : figmaIconMarkup(isVideoPaint ? 'paintVideo' : 'paintImage')}</span><span class="design-fill-value-type">${isVideoPaint ? 'Video' : 'Image'}</span>`
            : isGradientPaint
            ? `<span class="design-fill-swatch" style="background:${escapeHtml(background)}" aria-hidden="true"></span><span class="design-fill-value-type">${escapeHtml(gradientTypeLabel)}</span>`
            : isVariablePaint
            ? `<span class="design-fill-swatch" style="background:${escapeHtml(background)}" aria-hidden="true"></span><span class="design-fill-value-variable" title="${escapeHtml(variableLabel)}">${escapeHtml(designVariableInspectorLabel(variableLabel))}</span>`
            : `<button
              class="design-fill-swatch-button"
              type="button"
              style="background:${escapeHtml(background)}"
              data-design-paint-editor-open="true"
                data-design-collection="${escapeHtml(collection)}"
                data-design-index="${escapeHtml(index)}"
                aria-haspopup="dialog"
                aria-expanded="${active ? 'true' : 'false'}"
                aria-label="Solid color hex: ${escapeHtml(colorHex)}"
                title="Edit ${escapeHtml(paintLabel)}"
              >
                <span class="design-fill-swatch" style="background:${escapeHtml(background)}"></span>
              </button>
          <input
            class="design-fill-value-hex"
            type="text"
            role="combobox"
            aria-label="Color"
            aria-autocomplete="list"
            aria-haspopup="listbox"
            aria-expanded="${hexAutocompleteOpen ? 'true' : 'false'}"
            aria-controls="design-fill-hex-autocomplete-listbox"
            autocomplete="off"
            spellcheck="false"
            value="${escapeHtml(colorHex)}"
            data-design-fill-hex-input="true"
            data-design-collection="${escapeHtml(collection)}"
            data-design-index="${escapeHtml(index)}"
            data-last-committed-value="${escapeHtml(colorHex)}"
          >`}
          ${isPlainSolidPaint && !multiSelection ? opacityControlMarkup : ''}
        </${valueButtonTag}>
        ${isVariablePaint ? `<button
          class="design-fill-variable-detach"
          type="button"
          title="Detach variable"
          aria-label="Detach variable"
          data-design-fill-variable-detach="true"
          data-design-collection="${escapeHtml(collection)}"
          data-design-index="${escapeHtml(index)}"
        >
          <svg width="24" height="24" fill="none" viewBox="0 0 24 24" aria-hidden="true">
            <path fill="currentColor" d="M8.111 11.648a.5.5 0 0 1 .708.707l-1.232 1.232a2 2 0 0 0 2.828 2.828l1.232-1.232a.5.5 0 0 1 .707.707l-1.232 1.232A3 3 0 0 1 6.88 12.88zM6.147 6.147a.5.5 0 0 1 .629-.065l.078.065 11 11 .064.078a.5.5 0 0 1-.693.693l-.078-.064-11-11-.065-.078a.5.5 0 0 1 .065-.63m6.844.627a3 3 0 0 1 4.238 4.237l-.107.111-1.232 1.233a.5.5 0 0 1-.707-.707l1.232-1.233.138-.151a2.002 2.002 0 0 0-2.815-2.815l-.15.138-1.233 1.232a.5.5 0 0 1-.707-.707L12.88 6.88z"></path>
          </svg>
        </button>` : ''}
        ${isVariablePaint || (isPlainSolidPaint && !multiSelection) ? '' : opacityControlMarkup}
        <button
          class="design-fill-action${paint?.visible === false ? ' is-off' : ''}"
          type="button"
          title="Toggle visibility"
          aria-label="Toggle visibility"
          role="checkbox"
          aria-checked="${paint?.visible === false ? 'false' : 'true'}"
          data-design-paint-visibility="true"
          data-design-collection="${escapeHtml(collection)}"
          data-design-index="${escapeHtml(index)}"
        >
          ${figmaIconMarkup(paint?.visible === false ? 'paintEyeDisabled' : 'paintEye')}
        </button>
        <button
          class="design-fill-action"
          type="button"
          title="Remove"
          aria-label="Remove"
          data-design-paint-remove="true"
          data-design-collection="${escapeHtml(collection)}"
          data-design-index="${escapeHtml(index)}"
        >
          ${figmaIconMarkup('minus')}
        </button>
      </div>
    `;
  }

  return {
    designFillHeaderActionsMarkup,
    designFillRowMarkup,
    isActiveFillEditor,
  };
}
