// React/Zustand owns file tag writes and their request lifetimes.
function promptAddTagForCard(cardId) { return window.FigmigFilesReact.runFileMetadata('tag-add', cardId); }
function removeTagFromCard(cardId, tag) { return window.FigmigFilesReact.runFileMetadata('tag-remove', cardId, tag); }

// The typed owner fences catalog requests by account, workspace, and revision.
function invalidateWorkspaceTagsCache() { window.FigmigFilesReact.invalidateCollectionTags(); }
function loadAndRenderWorkspaceTags() { return window.FigmigFilesReact.loadCollectionTags(); }
function syncTagFilterLabel() {
  window.FigmigFilesReact.updateCollectionControls({ tagLabel: activeTagFilter ? `Tag: ${activeTagFilter}` : 'All tags' });
}
function selectTagFilter(tag) { window.FigmigFilesReact.selectCollectionTag(tag || ''); }

function restoreCard(cardId, options = {}) { return window.FigmigFilesReact.runFileCommand('restore', [cardId], { opener: options.returnFocus }); }

// Compatibility entry points; Zustand owns the selection and its lifetime.
function toggleCardSelection(id, selected) { window.FigmigFilesReact.toggleFileSelection(id, selected); }
function selectRange(id) { window.FigmigFilesReact.rangeFileSelection(id); }
function clearCardSelection() { window.FigmigFilesReact.clearFileSelection(); }
function selectAllVisibleCards() { window.FigmigFilesReact.selectAllFiles(); }
