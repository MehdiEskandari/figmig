import type { MainMenuItem } from './types';
export const mainMenuGroups: readonly (readonly MainMenuItem[])[] = [
  [{ label: 'Back to files', action: 'back-to-files' }],
  [{ label: 'Actions…', action: 'quick-actions', shortcut: '⌘K' }],
  ['File', 'Edit', 'View', 'Object', 'Text', 'Arrange', 'Vector'].map(label => ({ label, action: label.toLowerCase() })),
  ['Plugins', 'Widgets', 'Preferences', 'Libraries'].map(label => ({ label, action: label.toLowerCase() })),
  [{ label: 'Open in desktop app', action: 'open-desktop' }, { label: 'Help and account', action: 'help-account' }],
];
export const mainMenuItems = mainMenuGroups.flat();
export const mainMenuTriggerId = (anchor: 'header' | 'left-rail') => anchor === 'left-rail' ? 'sidebar-left-rail-main-menu-trigger' : 'sidebar-menu-trigger';
