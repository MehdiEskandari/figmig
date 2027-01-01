export type PrototypeViewMode = 'present' | 'preview';
// Playback mode remains authoritative in the engine. This boundary only
// launches the established presentation/inline-preview workflow synchronously.
export interface PrototypeLaunchEngine {
  snapshot(): PrototypeViewMode;
  closeOtherMenus(): void;
  launch(mode: PrototypeViewMode, returnFocus: HTMLElement | null): boolean;
}
