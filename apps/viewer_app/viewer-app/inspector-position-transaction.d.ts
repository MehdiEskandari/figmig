import type { PositionCommandContext, PositionContext, PositionProperty } from '../src/features/inspector-position/types';
export interface NativePositionTarget {
  readonly owner: 'document' | 'local'; readonly id: string;
  readonly record: object; readonly version?: string | number;
}
export interface NativePositionWrite extends NativePositionTarget { readonly previousRecord: object }
export interface NativePositionCapture {
  readonly property: PositionProperty; readonly targets: readonly NativePositionTarget[];
  readonly value?: number | null;
}
export interface NativePositionWriteGuard {
  readonly interactionId: string; readonly property: PositionProperty; readonly kind: 'input' | 'scrub';
  isCurrent(): boolean;
  willWrite(changes: readonly NativePositionWrite[]): boolean;
  acknowledge(changes: readonly NativePositionWrite[]): boolean;
}
export interface NativePositionPreview extends NativePositionWriteGuard { readonly phase: 'begin' | 'update'; readonly interactive: true }
export interface NativePositionTerminal extends NativePositionWriteGuard { readonly phase: 'commit' | 'cancel'; readonly rollback: boolean }
export function createInspectorPositionTransaction<T extends NativePositionCapture>(ports: {
  getContext(): PositionContext;
  capture(property: PositionProperty, kind: 'input' | 'scrub'): T | null;
  readTarget(owner: NativePositionTarget['owner'], id: string): { readonly record: object; readonly version?: string | number } | null;
  canEdit(captured: T, property: PositionProperty): boolean;
  prepare(captured: T, metadata: NativePositionPreview): void | boolean;
  apply(captured: T, value: number, metadata: NativePositionPreview): boolean;
  terminal(captured: T, metadata: NativePositionTerminal): boolean;
  report?(error: unknown): void;
}): Readonly<{
  begin(property: PositionProperty, kind: 'input' | 'scrub', context: PositionCommandContext): string | null;
  preview(token: string, value: number, context: PositionCommandContext): boolean;
  finish(token: string, phase: 'commit' | 'cancel', context: PositionCommandContext): boolean;
  cancel(): boolean;
  dispose(): void;
}>;
