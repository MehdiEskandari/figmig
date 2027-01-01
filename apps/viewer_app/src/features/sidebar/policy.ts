import type { SidebarSnapshot, SidebarUi } from './types';
// Ordinary shell controls preserve the editor's native command accelerators.
// Text editors and popup menus retain their own key ownership; unmodified
// Delete/arrows/Space must never also operate on the selected canvas object.
export function sidebarPassesGlobalShortcut(event: { metaKey: boolean; ctrlKey: boolean; isComposing?: boolean }, editable = false) {
  return !editable && !event.isComposing && (event.metaKey || event.ctrlKey);
}
export function sidebarVisibility(ui: SidebarUi, snapshot: SidebarSnapshot) {
  const assets = ui.mode === 'assets', agents = ui.mode === 'agents';
  const layers = ui.mode === 'file' && ui.tab === 'layers';
  const missingFonts = snapshot.missingFontsOpen && ui.mode === 'file' && ui.tab === 'fonts';
  return {
    modeStrip: !missingFonts && !agents && !snapshot.devMode,
    pages: !assets && !agents && !missingFonts && !snapshot.findVisible && !snapshot.devMode,
    panelHeader: !assets && !agents && !snapshot.findVisible,
    utilities: !assets && !agents && !layers && !snapshot.devMode,
    utilitiesActive: !assets && !agents && !layers && ui.utilitiesOpen,
    utilityToggle: !assets && !agents && !layers,
    layers: !agents && !snapshot.findVisible,
  };
}
export function sidebarMetricValue(value: number, metric: { min: number; max: number }) {
  return Math.round(Math.max(metric.min, Math.min(metric.max, value)));
}
export const PAGE_MENU_ACTIONS = ['copy-page-link', 'rename-page', 'duplicate-page', 'delete-page'] as const;
export type PageMenuAction = typeof PAGE_MENU_ACTIONS[number];
