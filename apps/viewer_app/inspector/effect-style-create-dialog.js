// The draft owns metadata only. Property controls edit the current selection
// through the shared Effects commands, including their normal history/realtime path.
export function effectStyleCreateSelectionKey(pageId, entries = []) {
  if (!entries.length || entries.some((entry) => entry.movable !== true)) return '';
  return JSON.stringify([String(pageId || ''), entries.map((entry) => String(entry.id || entry.inspectorNode?.id || '')).sort()]);
}

export function effectStyleDefaultName(effects = []) {
  const names = {
    DROP_SHADOW: 'Drop Shadow', INNER_SHADOW: 'Inner Shadow',
    LAYER_BLUR: 'Layer Blur', BACKGROUND_BLUR: 'Background Blur',
    NOISE: 'Noise', GRAIN: 'Texture', GLASS: 'Glass', SHADER: 'Shader',
  };
  return effects.length === 1 ? names[effects[0]?.type] || 'Effect' : 'Effect';
}

export function effectStyleCreateGeometry(draft, effectCount, viewportWidth, viewportHeight) {
  const height = 320 + (draft.expanded ? 52 + effectCount * 32 : 0);
  const width = 304;
  return {
    width,
    height,
    left: Math.max(8, Math.min(Number(draft.left) || 8, viewportWidth - width - 8)),
    top: Math.max(8, viewportHeight - height - 16),
  };
}

export function effectStyleCreateDialogMarkup(draft, source, context) {
  if (!draft) return '';
  const { escapeHtml: esc, figmaIconMarkup: icon, effectIconMarkup, effectKindLabel,
    effectMenuId, effectMenuIsOpen = () => false, effectOptions, previewMarkup, viewportWidth, viewportHeight } = context;
  const effects = source?.effects || [];
  const { left, top, height } = effectStyleCreateGeometry(draft, effects.length, viewportWidth, viewportHeight);
  const rows = effects.map((effect, index) => ({ effect, index })).reverse().map(({ effect, index }) => `
    <div class="design-effect-style-create-row${effect.visible === false ? ' is-hidden' : ''}" role="row">
      <button class="design-effect-button" type="button" aria-label="${esc(effectKindLabel(effect))}" aria-haspopup="dialog" aria-expanded="${['settings', 'settings-type', 'settings-blend'].some((kind) => effectMenuIsOpen(kind, index)) ? 'true' : 'false'}" data-design-menu-trigger="${esc(effectMenuId('settings', index))}">
        <span class="design-effect-button-icon" aria-hidden="true">${effectIconMarkup(effect.type)}</span>
        <span class="design-effect-button-label">${esc(effectKindLabel(effect))}</span>
      </button>
      <button type="button" role="checkbox" aria-checked="${effect.visible === false ? 'false' : 'true'}" aria-label="Toggle visibility" data-effect-style-create-action="toggle" data-effect-style-create-index="${index}">${icon(effect.visible === false ? 'eyeDisabled' : 'eye')}</button>
      <button type="button" aria-label="Remove" data-effect-style-create-action="remove" data-effect-style-create-index="${index}">${icon('minus')}</button>
    </div>`).join('');
  return `<div class="design-text-style-editor design-effect-style-create" role="dialog" aria-label="Create new effect style" data-effect-style-create-dialog tabindex="-1" style="left:${left}px;top:${top}px;height:${height}px;max-height:calc(100vh - 24px)">
    <header class="design-text-style-editor-head"><h2>Create new effect style</h2><div class="design-text-style-editor-head-actions"><button type="button" aria-label="Close" data-effect-style-create-action="close">${icon('close')}</button></div></header>
    <div class="design-effect-style-create-preview" role="img" aria-label="Effect preview"><svg xmlns="http://www.w3.org/2000/svg" width="304" height="152" viewBox="0 0 304 152">${previewMarkup}</svg></div>
    <div class="design-effect-style-create-content">
      <div class="design-text-style-editor-meta">
        <label><span>Name</span><input aria-label="Name" placeholder="New effect style" value="${esc(draft.name)}" data-effect-style-create-field="name" autocomplete="off"></label>
        <label><span>Description</span><textarea aria-label="Description" placeholder="What's it for?" rows="1" data-effect-style-create-field="description">${esc(draft.description)}</textarea></label>
      </div>
      ${draft.expanded ? `<section class="design-effect-style-create-properties"><div class="design-effect-style-create-properties-head"><h2>Properties</h2><button type="button" aria-label="Add effect" aria-haspopup="menu" aria-expanded="${draft.addMenuOpen ? 'true' : 'false'}" data-effect-style-create-action="add">${icon('plus')}</button></div><div role="grid" aria-label="Effect properties">${rows}</div></section>` : ''}
    </div>
    <footer><button type="button" class="design-effect-style-create-options" data-effect-style-create-action="options">${draft.expanded ? 'Hide options' : 'Show more options'}</button><button type="button" class="design-effect-style-create-submit" data-effect-style-create-action="create" ${source ? '' : 'disabled'}>Create style</button></footer>
    ${draft.addMenuOpen && draft.expanded ? `<div class="design-effect-style-create-add-menu" role="menu" aria-label="Effect type">${effectOptions.map((option, index) => `<button type="button" role="menuitem" tabindex="${index ? '-1' : '0'}" data-effect-style-create-add-type="${esc(option.value)}"><span aria-hidden="true">${effectIconMarkup(option.value)}</span>${esc(option.label)}</button>`).join('')}</div>` : ''}
  </div>`;
}
