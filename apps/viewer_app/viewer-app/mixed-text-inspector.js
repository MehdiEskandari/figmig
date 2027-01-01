function escapeAttribute(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function mixedTextSelectionNodes(selection, isTextSelection) {
  if (typeof isTextSelection !== 'function') {
    return [];
  }
  const entries = Array.isArray(selection?.entries) ? selection.entries : [];
  const nodes = entries.map((entry) => entry?.inspectorNode).filter(Boolean);
  return nodes.length > 1 && nodes.every((node) => isTextSelection(node)) ? nodes : [];
}

export function mixedTextSelectionHeaderMarkup(selection, context = {}) {
  const iconMarkup = context.figmaIconMarkup;
  if (typeof iconMarkup !== 'function') {
    throw new TypeError('mixedTextSelectionHeaderMarkup requires figmaIconMarkup');
  }
  const count = Math.max(Number(selection?.entries?.length) || 0, 2);
  const variableMenuOpen = context.variableMenuOpen === true;
  const editing = context.editing === true;
  const variantMultiEdit = context.variantMultiEdit === true;
  const booleanMenuOpen = context.booleanOperationsMenuOpen === true;
  const booleanOperationsAvailable = context.booleanOperationsAvailable !== false;
  return `
    <section class="design-section design-text-header-section design-mixed-text-header-section" data-design-section="text" data-design-mixed-text-header="true">
      <div class="design-text-header-row">
        <h1 class="design-section-heading">
          <span class="design-section-title">${escapeAttribute(`${count} selected`)}</span>
        </h1>
        <div class="design-text-header-actions">
          ${variantMultiEdit ? `<button class="design-icon-button design-icon-button--ghost" type="button" role="checkbox" title="Stop multi-editing" aria-label="Stop multi-editing" aria-checked="true" data-design-action="toggle-component-variant-multi-edit">${iconMarkup('multiEditVariants')}</button>` : ''}
          <button class="design-icon-button design-icon-button--ghost" type="button" title="Multi-edit text" aria-label="Multi-edit text" data-design-action="focus-mixed-text-content">${iconMarkup('multiEditText')}</button>
          ${editing || variantMultiEdit ? '' : `<button class="design-icon-button design-icon-button--ghost" type="button" title="Select matching layers" aria-label="Select matching layers" data-design-action="select-matching-layers">${iconMarkup('selectMatching')}</button>`}
          ${variantMultiEdit ? `<button class="design-icon-button design-icon-button--ghost" type="button" role="checkbox" title="Use as mask" aria-label="Use as mask" data-design-mixed-state="true" data-design-action="toggle-mask-selection">${iconMarkup('maskSelection')}</button>
          ${booleanOperationsAvailable ? `<button class="design-icon-button design-icon-button--ghost${booleanMenuOpen ? ' is-open' : ''}" type="button" title="Boolean operations" aria-label="Boolean operations" aria-haspopup="menu" aria-expanded="${booleanMenuOpen ? 'true' : 'false'}" data-design-menu-trigger="boolean-operations" data-design-mixed-state="true">${iconMarkup('booleanUnion')}</button>` : ''}` : `<button class="design-icon-button design-icon-button--ghost${variableMenuOpen ? ' is-open' : ''}" type="button" title="Apply variable" aria-label="Apply variable" aria-haspopup="dialog" aria-expanded="${variableMenuOpen ? 'true' : 'false'}" data-design-menu-trigger="text-variable">${iconMarkup('applyVariable')}</button>
          ${editing ? `<span class="design-text-header-create-component-group" role="group" aria-label="Create component options">
            <button class="design-icon-button design-icon-button--ghost" type="button" title="Create component" aria-label="Create component" data-design-action="create-component">${iconMarkup('createSymbol')}</button>
            <button class="design-icon-button design-icon-button--ghost" type="button" title="Create component options" aria-label="Create component options">${iconMarkup('caretDown')}</button>
          </span>` : `<button class="design-icon-button design-icon-button--ghost" type="button" title="More actions" aria-label="More actions" aria-haspopup="menu" aria-expanded="false" data-design-action="open-selection-actions">${iconMarkup('more')}</button>`}`}
        </div>
      </div>
    </section>
  `;
}
