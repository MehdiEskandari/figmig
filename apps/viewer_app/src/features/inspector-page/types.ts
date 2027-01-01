export interface PageModeCollection {
  readonly id: string;
  readonly name: string;
  readonly defaultLabel: string;
  readonly modes: readonly Readonly<{ id: string; name: string }>[];
  readonly modeId: string;
}
export interface PageModeRow { readonly collectionId: string; readonly name: string; readonly label: string }
export interface PageSnapshot {
  readonly visible: boolean;
  readonly editable: boolean;
  readonly background: string;
  readonly hex: string;
  readonly opacity: number;
  readonly backgroundVisible: boolean;
  readonly backgroundOpen: boolean;
  readonly collections: readonly PageModeCollection[];
  readonly availableCollectionIds: readonly string[];
  readonly rows: readonly PageModeRow[];
  readonly catalogScope: string;
  readonly styleGroups: readonly PageStyleGroup[];
  readonly renamingStyleId: string;
}
export type PageMenu = Readonly<{ kind: 'collections' }> | Readonly<{ kind: 'modes'; collectionId: string; fromMain: boolean }>;
export type PageCommand = Readonly<{ kind: 'visibility' }> | Readonly<{ kind: 'mode'; collectionId: string; modeId: string }> | PageCatalogCommand;
export interface PageOperation { readonly sectionToken: string; readonly signal: AbortSignal; readonly anchor?: HTMLElement; isCurrent(): boolean }
export interface PageEngine {
  capture(): string | null;
  isCurrent(token: string): boolean;
  read(token: string): PageSnapshot | null;
  execute(token: string, command: PageCommand, operation: PageOperation): boolean;
  openBackground(token: string, operation: PageOperation): boolean;
  closeTransient(token: string, operation: PageOperation): boolean;
  release(token: string): void;
}
import type { PageCatalogCommand, PageStyleGroup } from './catalog-types';
