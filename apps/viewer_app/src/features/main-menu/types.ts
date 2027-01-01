export type MainMenuAnchor = 'header' | 'left-rail';
export type MainMenuLevel = 'main' | 'submenu' | 'nested';
export interface MainMenuItem {
  label: string;
  action?: string;
  childMenu?: string;
  shortcut?: string;
  checked?: boolean;
  disabled?: boolean;
}
export type MainMenuEntry = MainMenuItem | 'separator';
export interface MainMenuDefinition { label: string; width: number; items: readonly MainMenuEntry[] }
export interface MainMenuSnapshot {
  submenus: Readonly<Record<string, MainMenuDefinition>>;
  nestedSubmenus: Readonly<Record<string, MainMenuDefinition>>;
}
export interface MainMenuCommand { scope: 'main' | 'item'; action: string; label: string }
// Document selection, view preferences and command execution stay in the editor
// engine. The store owns only the application menu's ephemeral interface state.
export interface MainMenuEngine {
  snapshot(): MainMenuSnapshot;
  resolveAnchor(preferred: MainMenuAnchor): MainMenuAnchor | null;
  closeOtherMenus(): void;
  dispatch(command: MainMenuCommand): void;
}
