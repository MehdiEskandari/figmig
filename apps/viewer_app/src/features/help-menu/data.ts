import type { HelpMenuAction, HelpMenuItem } from './types';

const guide = '/design/assets/help.html';
const rel = 'noopener noreferrer';
const items: readonly (HelpMenuItem | 'separator')[] = [
  { label: 'Figmig editor guide', href: guide, rel },
  { label: 'Opening files', href: guide + '#open', rel },
  { label: 'Missing fonts', href: guide + '#fonts', rel },
  { label: 'Component properties', href: guide + '#components', rel },
  { label: 'Agent setup', href: guide + '#agents', rel },
  'separator',
  { label: 'Sharing and access', href: guide + '#sharing', rel },
  { label: 'Workspace settings', href: guide + '#workspace', rel },
  { label: 'Contact support', action: 'contact-support' },
  { label: 'Report abuse', action: 'report-abuse' },
  'separator',
  { label: 'Keyboard shortcuts', action: 'keyboard-shortcuts', shortcut: '⌃⇧?', ariaKeyshortcuts: 'Control+Shift+?' },
  'separator',
  { label: 'Change keyboard layout…', action: 'change-keyboard-layout' },
  { label: 'Change language…', action: 'change-language' },
];
export const helpMenuItems = Object.freeze(items.map(item => typeof item === 'string' ? item : Object.freeze(item)));

export const helpMenuSelectableItems = Object.freeze(helpMenuItems.filter((item): item is HelpMenuItem => item !== 'separator'));
export const helpMenuHints: Readonly<Partial<Record<HelpMenuAction, string>>> = Object.freeze({
  'contact-support': 'For support, contact the administrator of this Figmig server.',
  'report-abuse': 'Report abuse to your workspace administrator.',
  'change-language': 'The Figmig editor currently uses English.',
});
