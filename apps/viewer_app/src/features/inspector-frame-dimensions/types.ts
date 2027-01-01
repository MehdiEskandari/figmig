export interface DimensionPreset { readonly key: string; readonly label: string; readonly width: number; readonly height: number }
export interface FrameDimensionsSnapshot {
  readonly identity: string; readonly layout: string; readonly editable: boolean;
  readonly groups: readonly { readonly id: string; readonly heading: string; readonly items: readonly DimensionPreset[] }[];
  readonly layouts: readonly { readonly value: string; readonly label: string }[];
}
export interface FrameDimensionsEngine {
  capture(): string | null; isCurrent(token: string): boolean; read(token: string): FrameDimensionsSnapshot | null;
  position(anchor: HTMLElement): { left: number; top: number };
  execute(token: string, key: string, operation: { anchor: HTMLElement; isCurrent(): boolean }): boolean;
  release(token: string): void;
}
export interface FrameDimensionsMenu { readonly left: number; readonly top: number; readonly anchor: HTMLElement }
