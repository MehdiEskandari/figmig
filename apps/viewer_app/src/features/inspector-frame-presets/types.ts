export interface FramePreset {
  readonly key: string; readonly label: string; readonly width: number; readonly height: number;
}
export interface FramePresetGroup {
  readonly id: string; readonly title: string; readonly items: readonly FramePreset[];
  readonly banner?: { readonly icon: 'sites' | 'slides' | 'buzz'; readonly title: string;
    readonly message: string; readonly cta: string };
}
export interface FramePresetSnapshot {
  readonly scopeKey: string; readonly editable: boolean; readonly defaultGroup: string;
  readonly groups: readonly FramePresetGroup[];
}
export type FramePresetCommand = { readonly kind: 'insert'; readonly key: string }
  | { readonly kind: 'companion'; readonly groupId: string };
export interface FramePresetOperation { readonly anchor: HTMLElement; isCurrent(): boolean }
export interface FramePresetEngine {
  capture(): string | null; isCurrent(token: string): boolean;
  read(token: string): FramePresetSnapshot | null;
  execute(token: string, command: FramePresetCommand, operation: FramePresetOperation): boolean;
  release(token: string): void;
}
