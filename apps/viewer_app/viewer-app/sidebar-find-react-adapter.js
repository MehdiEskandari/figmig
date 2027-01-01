// Matching, page membership and canvas navigation stay with the native document.
// React receives copied result metadata, never source nodes or rendered HTML.
export function createSidebarFindSearch({userVisiblePages,currentPage,buildLayerTreeForPage,filterNode,nodeKind,layerIconKey}) {
  return query=>{
    const needle=String(query||'').trim().toLowerCase();if(!needle)return [];
    const pages=userVisiblePages().filter(page=>String(page?.name||'').toLowerCase().includes(needle));
    const tree=buildLayerTreeForPage(currentPage());
    // The panel renders a window of matches. Truncating the search here
    // would make later rows unreachable by keyboard and pagination.
    const results = pages.map(page => ({kind:'page',id:page.id,label:page.name||'Page',detail:'Page',iconKey:'frame'}));
    for (const node of tree.byId.values()) {
      if (!filterNode(node, needle)) continue;
      const kind = nodeKind(node);
      results.push({kind:'layer',id:node.id,label:node.name||kind||'Layer',detail:kind||'Layer',iconKey:layerIconKey(node)});
    }
    return results;
  };
}
export function createSidebarFindReactAdapter({getContext,search,enterContext,syncChrome,userVisiblePages,currentPage,buildLayerTreeForPage,switchToPage,navigateLayerTreeSelection,flashToolHint,editorUi=globalThis.window?.FigmigEditorUI}) {
  if(!editorUi||typeof editorUi.connectSidebarFind!=='function')throw new Error('Editor interface could not load. Refresh the page.');
  editorUi.connectSidebarFind({
    context:getContext,search,enterContext,syncChrome,
    activate(result,expected){
      const context=getContext();
      if(context.scopeKey!==expected.scopeKey||context.pageId!==expected.pageId||!context.available||context.suppressed)return false;
      if(result.kind==='page'){
        if(!userVisiblePages().some(page=>page.id===result.id))return false;
        switchToPage(result.id);return true;
      }
      if(result.kind==='layer'){
        const tree=buildLayerTreeForPage(currentPage());if(!tree.byId.has(result.id))return false;
        navigateLayerTreeSelection(result.id,tree,{center:true});return true;
      }
      return false;
    },
    showSettingsHint:()=>flashToolHint('Search settings are shown for Figmig parity; local find searches pages and layers.',1400),
  });
  return {
    openSidebarFind:options=>editorUi.openSidebarFind(options),
    closeSidebarFind:options=>editorUi.closeSidebarFind(options),
    renderSidebarSearchResults:()=>editorUi.publishSidebarFind(),
    isSidebarFindOpen:()=>editorUi.isSidebarFindOpen(),
    isSidebarFindVisible:()=>editorUi.isSidebarFindVisible(),
  };
}
