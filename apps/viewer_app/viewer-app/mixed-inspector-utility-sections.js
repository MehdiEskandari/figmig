export function createMixedInspectorUtilitySectionsRenderer(context) {
  const {
    figmaIconMarkup,
    designSectionMarkup,
    designMenuIsOpen,
  } = context;

  function unavailableButtonAttrs() {
    return 'disabled aria-disabled="true"';
  }

  function designMixedEffectsHeaderActionsMarkup(options = {}) {
    const stylesEnabled = options.stylesEnabled !== false;
    const stylesOpen = stylesEnabled && designMenuIsOpen?.('effects-apply-styles') === true;
    return `
      <span class="design-section-actions">
        <span class="design-fill-header-icons">
          <button class="design-fill-header-action${stylesOpen ? ' is-open' : ''}" type="button" title="Apply styles" aria-label="Effects, Apply styles" ${stylesEnabled ? `data-design-menu-trigger="effects-apply-styles" aria-haspopup="dialog" aria-expanded="${stylesOpen ? 'true' : 'false'}"` : unavailableButtonAttrs()}>
            ${figmaIconMarkup('fillStylesVariables')}
          </button>
          <button class="design-fill-header-action" type="button" title="Add effect" aria-label="Add effect" data-design-add="effects">
            ${figmaIconMarkup('plus')}
          </button>
        </span>
      </span>
    `;
  }

  function designMixedEffectsSectionMarkup(options = {}) {
    return designSectionMarkup(
      'effects',
      'Effects',
      '',
      '<!-- mixed selection: no primary effect settings -->',
      designMixedEffectsHeaderActionsMarkup(options),
      { defaultOpen: false, semanticHeading: true },
    );
  }

  return {
    designMixedEffectsHeaderActionsMarkup,
    designMixedEffectsSectionMarkup,
  };
}
