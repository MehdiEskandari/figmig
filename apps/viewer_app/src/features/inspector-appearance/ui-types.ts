import type { AppearanceCommandContext, AppearanceMenu, AppearanceMenuSnapshot, AppearanceNumericTarget } from './types';
export interface AppearanceAnchor { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number }
export interface AppearanceOpenMenu {
  readonly descriptor: AppearanceMenu;
  readonly anchor: AppearanceAnchor;
  readonly snapshot: AppearanceMenuSnapshot;
  readonly index: number;
}
export interface AppearanceEdit {
  readonly target: AppearanceNumericTarget;
  readonly kind: 'input' | 'scrub' | 'range';
  readonly draft: string;
  readonly composing: boolean;
  readonly valid: boolean;
}
export interface AppearanceScrub {
  readonly target: AppearanceNumericTarget;
  readonly sequence: number;
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  readonly x: number;
  readonly y: number;
  readonly cursorX: number;
  readonly speedMultiplier: number;
  readonly value: number;
  /** Pointer-only baseline and movement; source corner tuples stay native. */
  readonly initialValue: number;
  readonly step: number;
  readonly kind: 'value' | 'delta';
  readonly accumulatedDelta: number;
  readonly weightedDelta: number;
  readonly active: boolean;
}
export interface AppearanceFocus { readonly sequence: number; readonly key: string; readonly select: boolean }
export interface AppearanceFocusLease { readonly context: AppearanceCommandContext; readonly origin: Element | null }

export type AppearancePickerOrigin = 'search' | 'list' | 'source-option' | 'source-trigger' | 'other';
