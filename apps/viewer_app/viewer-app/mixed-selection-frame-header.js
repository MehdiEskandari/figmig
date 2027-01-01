function escapeAttribute(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function sharedSelectionValue(state) {
  return state && state.kind === 'shared'
    ? { shared: true, value: state.value }
    : { shared: false, value: undefined };
}

function sharedBooleanAttributes(state) {
  const resolved = sharedSelectionValue(state);
  if (!resolved.shared || typeof resolved.value !== 'boolean') {
    return ' data-design-mixed-state="true"';
  }
  return ` aria-pressed="${resolved.value ? 'true' : 'false'}"`;
}

function iconButton({
  title,
  icon,
  iconMarkup,
  attributes = '',
}) {
  return `<button class="design-icon-button design-icon-button--ghost" type="button" title="${escapeAttribute(title)}" aria-label="${escapeAttribute(title)}"${attributes}>${iconMarkup(icon)}</button>`;
}

/**
 * Renders the Figma multi-selection Frame header without consulting a primary
 * node. Selection-dependent attributes are emitted only for shared values.
 */
export function mixedSelectionFrameHeaderMarkup(aggregate, context = {}) {
  const iconMarkup = context.figmaIconMarkup;
  if (typeof iconMarkup !== 'function') {
    throw new TypeError('mixedSelectionFrameHeaderMarkup requires figmaIconMarkup');
  }

  const values = aggregate?.__mixedSelectionValues || {};
  const readyState = values.devModeReady || values.readyForDevelopment;
  const maskState = values.mask;
  const booleanOperation = sharedSelectionValue(values.booleanOperation);
  const booleanMenuOpen = context.booleanOperationsMenuOpen === true;
  const booleanOperationsAvailable = context.booleanOperationsAvailable !== false;
  const booleanValue = booleanOperation.shared && typeof booleanOperation.value === 'string'
    ? ` data-design-value="${escapeAttribute(booleanOperation.value)}"`
    : ' data-design-mixed-state="true"';
  const selectionCount = Number.isInteger(context.selectionCount) && context.selectionCount > 1
    ? context.selectionCount
    : 0;
  const title = selectionCount ? `${selectionCount} selected` : 'Frame';
  const variantMultiEdit = context.variantMultiEdit === true;

  const stopMultiEditButton = iconButton({
    title: 'Stop multi-editing',
    icon: 'multiEditVariants',
    iconMarkup,
    attributes: ' role="checkbox" aria-checked="true" data-design-action="toggle-component-variant-multi-edit"',
  });

  const readyButton = iconButton({
    title: 'Ready for dev',
    icon: 'devMode',
    iconMarkup,
    attributes: `${sharedBooleanAttributes(readyState)} data-design-action="toggle-ready-for-dev"`,
  });
  const maskButton = iconButton({
    title: 'Use as mask',
    icon: 'maskSelection',
    iconMarkup,
    attributes: `${sharedBooleanAttributes(maskState)} data-design-action="toggle-mask-selection"`,
  });
  const booleanButton = iconButton({
    title: 'Boolean operations',
    icon: 'booleanUnion',
    iconMarkup,
    attributes: ` aria-haspopup="menu" aria-expanded="${booleanMenuOpen ? 'true' : 'false'}" data-design-menu-trigger="boolean-operations"${booleanValue}`,
  });
  const sectionButton = iconButton({
    title: 'Wrap in new section',
    icon: 'frame',
    iconMarkup,
    attributes: `${context.sectionWrapAvailable === false ? ' disabled aria-disabled="true"' : ''} data-design-action="convert-to-section"`,
  });

  return `
    <section class="design-section design-frame-header-section design-mixed-selection-header-section" data-design-section="frame" data-design-mixed-selection-header="true">
      <div class="design-text-header-row">
        <h1 class="design-section-heading">
          <span class="design-section-title">${title}</span>
        </h1>
        ${context.hideActions === true && !variantMultiEdit ? '' : `<div class="design-frame-header-actions">
          ${variantMultiEdit ? stopMultiEditButton : readyButton}
          ${maskButton}
          ${booleanOperationsAvailable ? booleanButton : ''}
          ${variantMultiEdit ? '' : sectionButton}
        </div>`}
      </div>
    </section>
  `;
}
