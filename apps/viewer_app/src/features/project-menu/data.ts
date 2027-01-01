import type { ProjectMenuItem, ProjectMenuSnapshot, ProjectSubmenu } from './types';
export function projectMenuGroups(snapshot: ProjectMenuSnapshot): readonly (readonly ProjectMenuItem[])[] {
  const branch = !!snapshot.activeBranchId;
  return [
    [{ id: 'show-version-history', action: 'show-version-history', label: snapshot.historyOpen ? 'Hide version history' : 'Show version history' }],
    [
      { id: 'publish-library', label: 'Publish library...', disabled: true },
      { id: 'export-file-png-1x', action: 'export-file-png-1x', label: 'Export PNG @1x', shortcut: '⇧⌘E', exportScale: 1 },
      { id: 'export-file-png-2x', action: 'export-file-png-2x', label: 'Export PNG @2x', exportScale: 2 },
      { id: 'export-file-png-3x', action: 'export-file-png-3x', label: 'Export PNG @3x', exportScale: 3 },
      { id: 'export-file-svg', action: 'export-file-svg', label: 'Export SVG' },
      { id: 'export-file-pdf', action: 'export-file-pdf', label: 'Export PDF' },
      { id: 'copy-page-to-slides', action: 'copy-page-to-slides', label: 'Copy current page to Figmig Slides...' },
    ],
    [{ id: 'add-to-sidebar', submenu: 'add-to-sidebar', label: 'Add to sidebar' }],
    [
      { id: 'see-all-branches', action: 'see-all-branches', label: 'See all branches', hidden: !snapshot.hasBranches && !branch },
      { id: 'create-branch', action: 'create-branch', label: 'Create branch...', hidden: branch },
      { id: 'return-to-main', action: 'return-to-main', label: 'Open main file', hidden: !branch },
      { id: 'update-from-main', action: 'update-from-main', label: 'Update from main...', hidden: !branch || !snapshot.activeBranchServerOwned },
      { id: 'review-merge-branch', action: 'review-merge-branch', label: 'Review and merge changes...', hidden: !branch },
    ],
    [{ id: 'file-color-profile', submenu: 'file-color-profile', label: 'File color profile' }],
    [
      { id: 'duplicate-file', action: 'duplicate-file', label: 'Duplicate' },
      { id: 'rename-file', action: 'rename-file', label: branch ? 'Rename branch' : 'Rename' },
      { id: 'move-file', action: 'move-file', label: 'Move file...', hidden: snapshot.fileActionsRestricted },
      { id: 'move-to-trash', action: 'move-to-trash', label: branch ? 'Archive branch' : 'Move to trash', hidden: snapshot.fileActionsRestricted },
    ],
  ];
}
export function projectSubmenuItems(snapshot: ProjectMenuSnapshot, submenu: ProjectSubmenu | ''): readonly ProjectMenuItem[] {
  return submenu === 'add-to-sidebar' ? [{ id: 'add-starred', action: 'add-starred', label: 'Starred', checked: snapshot.starred }]
    : submenu === 'file-color-profile' ? [
      { id: 'color-profile-srgb', action: 'color-profile-srgb', label: 'Assign to sRGB', checked: snapshot.colorProfile === 'srgb' },
      { id: 'color-profile-display-p3', action: 'color-profile-display-p3', label: 'Assign to Display P3', checked: snapshot.colorProfile === 'display-p3' },
    ] : [];
}
