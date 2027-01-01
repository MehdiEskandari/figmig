// Font availability, decoded font resolution and document edits remain native.
// This projection contains only the data needed to paint the two React surfaces.
export function createMissingFontsSnapshot({
  scopeKey, sidebarActive, query, fontCatalog, selectedText,
  primaryFontFamily, normalizeFontFamily, fontAvailability, nodeForId,
  fontFamilyCssValue, fontWeightValue, textFontStyle,
  missingFontEntries, missingFontStyleEntries, missingFontReplacementKey,
  availableReplacementFonts, defaultReplacementFontStyle,
}) {
  const selectedPrimary = selectedText?.fontFamily ? primaryFontFamily(selectedText.fontFamily) : null;
  const catalog = [...fontCatalog].sort((left, right) => {
    const leftMissing = fontAvailability(left.family).installed === false ? 1 : 0;
    const rightMissing = fontAvailability(right.family).installed === false ? 1 : 0;
    return rightMissing - leftMissing || (right.count || 0) - (left.count || 0) || primaryFontFamily(left.family).localeCompare(primaryFontFamily(right.family));
  }).map(entry => {
    const family = primaryFontFamily(entry.family), availability = fontAvailability(entry.family), selected = selectedPrimary === family;
    const sampleNodeId = entry.sampleNodeIds[0] || '', node = sampleNodeId ? nodeForId(sampleNodeId) : null;
    const style = node?.fontStyle || [...entry.styles].sort()[0] || 'Regular';
    const statusMessage = selected ? 'Selected text uses this font.' : availability.installed === false && availability.bundled ? 'Bundled in this export, but not installed on this machine.' : availability.installed === false && availability.replacement ? `${family} is missing locally; viewer falls back to ${availability.replacement}.` : availability.installed === false ? `Install ${family} to match the original text.` : availability.label === 'Likely installed' ? 'Browser resolves this name, but macOS exposes it through a different family alias.' : 'Font is available on this machine.';
    // Search retains the native source-family stack and original style order;
    // presentation abbreviates the family and formats the styles separately.
    return {id:entry.family,family,searchText:`${entry.family} ${[...entry.styles].join(' ')}`,count:entry.count || 0,styles:[...entry.styles].sort().join(', ') || 'Regular',sampleNodeId,installed:availability.installed,statusLabel:availability.label,statusMessage,selected,preview:{family:fontFamilyCssValue(node?.fontFamily || entry.family),weight:fontWeightValue(style),style:textFontStyle(style)}};
  });
  const missing = missingFontEntries().map(entry => {
    const styles = missingFontStyleEntries(entry.family);
    return {id:entry.id,family:entry.family,count:entry.count,sampleNodeId:entry.sampleNodeIds[0] || '',styles:(styles.length ? styles : [{style:'Regular',count:entry.count,sampleNodeIds:entry.sampleNodeIds}]).map(style=>({id:missingFontReplacementKey(entry.family,style.style),name:style.style,count:style.count,sampleNodeId:style.sampleNodeIds?.[0] || entry.sampleNodeIds[0] || ''}))};
  });
  const replacements = availableReplacementFonts().map(family=>({id:normalizeFontFamily(family),family,previewFamily:fontFamilyCssValue(family),defaultStyle:defaultReplacementFontStyle(family)}));
  return {scopeKey,sidebarActive,query,catalog,missing,replacements};
}
export function createMissingFontsReactAdapter({getContext,getSnapshot,enterSidebarContext,leaveSidebarContext,applyReplacements,navigateSelection,flashToolHint,editorUi=globalThis.window?.FigmigEditorUI}) {
  if(!editorUi || typeof editorUi.connectMissingFonts!=='function') throw new Error('Editor interface could not load. Refresh the page.');
  editorUi.connectMissingFonts({context:getContext,snapshot:getSnapshot,enterSidebarContext,leaveSidebarContext,applyReplacements,navigateSample:navigateSelection,showHint:flashToolHint});
  return {
    openMissingFontsModal:()=>editorUi.openMissingFonts(),
    closeMissingFontsModal:options=>editorUi.closeMissingFonts(options),
    renderMissingFontsModal:()=>editorUi.publishMissingFonts(),
    isMissingFontsOpen:()=>editorUi.isMissingFontsOpen(),
  };
}
