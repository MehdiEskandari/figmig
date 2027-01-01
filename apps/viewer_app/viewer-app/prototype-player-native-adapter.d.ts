import type { PlayerHrefIntent } from '../src/features/prototype-player/types';

/** Closed scalar normalization only; exact native href authority is checked separately. */
export function capturePlayerHrefIntent(value: unknown): PlayerHrefIntent | null;
