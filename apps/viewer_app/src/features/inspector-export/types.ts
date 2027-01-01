export type ExportField = 'constraintValue' | 'suffix';
export interface ExportTarget { readonly index: number; readonly field: ExportField }
export type ExportMenuKind = 'constraint' | 'format' | 'advanced' | 'color-profile' | 'resampling';
export interface ExportMenu { readonly kind: ExportMenuKind; readonly index: number }
export interface ExportChoice { readonly value: string; readonly label: string }
export interface ExportSetting {
  readonly constraintMode: 'scale' | 'width' | 'height'; readonly constraintValue: number;
  readonly constraintLabel: string; readonly numberLabel: string; readonly scalable: boolean;
  readonly format: 'PNG' | 'JPG' | 'SVG' | 'PDF'; readonly suffix: string; readonly colorProfile: string;
  readonly imageResampling: 'Detailed' | 'Basic'; readonly ignoreOverlappingLayers: boolean; readonly includeBoundingBox: boolean;
}
export interface ExportPreview { readonly available: boolean; readonly width: number; readonly height: number;
  readonly renderWidth: number; readonly renderHeight: number; readonly version: string }
export interface ExportSnapshot {
  readonly visible: boolean; readonly editable: boolean; readonly page: boolean; readonly mixed: boolean;
  readonly name: string; readonly count: number; readonly boundingBoxAvailable: boolean;
  readonly settings: readonly ExportSetting[]; readonly preview: ExportPreview | null;
  readonly choices: Readonly<Record<Exclude<ExportMenuKind, 'advanced'>, readonly ExportChoice[]>>;
}
export type ExportCommand = Readonly<{ kind: 'add' }> | Readonly<{ kind: 'remove'; index: number }>
  | Readonly<{ kind: 'constraint' | 'format' | 'color-profile' | 'resampling'; index: number; value: string }>
  | Readonly<{ kind: 'field'; index: number; field: ExportField; value: string | number }>
  | Readonly<{ kind: 'checkbox'; index: number; field: 'ignoreOverlappingLayers' | 'includeBoundingBox'; value: boolean }>;
export interface ExportOperation { readonly sectionToken: string; readonly signal: AbortSignal; isCurrent(): boolean }
export interface ExportPlacement { readonly left: number; readonly top: number; readonly width: number }
export interface ExportEngine {
  capture(): string | null; isCurrent(token: string): boolean;
  read(token: string, ui: Readonly<{ previewOpen: boolean }>): ExportSnapshot | null;
  execute(token: string, command: ExportCommand, operation: ExportOperation): boolean;
  begin(token: string, target: ExportTarget, operation: ExportOperation): string | null;
  preview(token: string, gesture: string, value: string | number, operation: ExportOperation): boolean;
  finish(token: string, gesture: string, phase: 'commit' | 'cancel', operation: ExportOperation): boolean;
  parse(token: string, value: string, operation: ExportOperation): number | null;
  step(token: string, target: ExportTarget, value: number, direction: number, shift: boolean, operation: ExportOperation): number | null;
  scrub(token: string, target: ExportTarget, base: number, delta: number, modifiers: Readonly<{ shift: boolean; alt: boolean }>, operation: ExportOperation): number | null;
  run(token: string, operation: ExportOperation): Promise<boolean>;
  mountPreview(token: string, element: HTMLElement, operation: ExportOperation): (() => void) | null;
  placeMenu(token: string, menu: ExportMenu, rect: DOMRect, operation: ExportOperation): ExportPlacement | null;
  closeTransient(token: string, operation: ExportOperation): boolean;
  release(token: string): void;
}
