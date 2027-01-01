export type HelpMenuAction = 'contact-support' | 'report-abuse' | 'keyboard-shortcuts' | 'change-keyboard-layout' | 'change-language';
export type HelpMenuItem = Readonly<{
  label: string;
  shortcut?: string;
  ariaKeyshortcuts?: string;
} & ({ href: string; rel: string; action?: never } | { action: HelpMenuAction; href?: never; rel?: never })>;
export type HelpMenuFocus = 'first' | 'last';
export type HelpMenuNavigation = 'ArrowDown' | 'ArrowUp' | 'Home' | 'End';
export interface HelpMenuEngine {
  closeOtherMenus(): void;
  openKeyboardShortcuts(options: { tabId: 'essential' | 'layout'; focus: 'tab' | 'picker' }): void;
  showHint(message: string, duration: number): void;
}
