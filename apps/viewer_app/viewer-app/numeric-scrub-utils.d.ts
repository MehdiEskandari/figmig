/** Types for the existing native pure pointer policy; no new runtime owner. */
export const NUMERIC_SCRUB_VALUE_PX_PER_UNIT: number;
export const NUMERIC_SCRUB_SPEED_TIERS: readonly Readonly<{ threshold: number; multiplier: number }>[];
export function scrubStep(event: { shiftKey?: boolean; altKey?: boolean }, baseStep?: number): number;
export function numericScrubSpeedMultiplier(movementDelta: number): number;
export function numericScrubValueFromDelta(
  scrub: { initialValue: number; step?: number; target?: { dataset?: { designProperty?: string; designAction?: string } } },
  event: { shiftKey?: boolean; altKey?: boolean },
  delta: number,
): number;
