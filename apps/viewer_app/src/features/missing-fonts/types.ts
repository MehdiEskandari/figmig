export interface FontPreview { family: string; weight: number; style: string }
export interface FontCatalogRow { readonly id: string; readonly family: string; readonly searchText: string; readonly count: number; readonly styles: string; readonly sampleNodeId: string; readonly installed: boolean | null; readonly statusLabel: string; readonly statusMessage: string; readonly selected: boolean; readonly preview: FontPreview }
export interface MissingFontStyle { readonly id: string; readonly name: string; readonly count: number; readonly sampleNodeId: string }
export interface MissingFontGroup { readonly id: string; readonly family: string; readonly count: number; readonly sampleNodeId: string; readonly styles: readonly MissingFontStyle[] }
export interface ReplacementFont { readonly id: string; readonly family: string; readonly previewFamily: string; readonly defaultStyle: string }
export interface MissingFontsContext { readonly scopeKey: string; readonly sidebarActive: boolean; readonly query: string }
export interface MissingFontsSnapshot extends MissingFontsContext { readonly catalog: readonly FontCatalogRow[]; readonly missing: readonly MissingFontGroup[]; readonly replacements: readonly ReplacementFont[] }
export interface FontReplacement { readonly missingFamily: string; readonly missingStyle: string; readonly replacementFamily: string; readonly replacementStyle: string }
export interface MissingFontsEngine {
  context(): MissingFontsContext;
  snapshot(): MissingFontsSnapshot;
  enterSidebarContext(): void;
  leaveSidebarContext(): void;
  applyReplacements(replacements: readonly FontReplacement[]): number;
  navigateSample(nodeId: string): void;
  showHint(message: string, duration: number): void;
}
export interface FontPickerPosition { left: number; top: number }
