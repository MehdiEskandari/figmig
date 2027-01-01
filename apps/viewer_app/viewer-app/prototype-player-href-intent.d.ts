import type { PlayerHrefIntent } from '../src/features/prototype-player/types';

export function playerSafeHref(value: unknown, options?: Readonly<{ hash?: boolean; tel?: boolean }>): string;
export function capturePlayerHrefIntent(value: unknown): PlayerHrefIntent | null;
