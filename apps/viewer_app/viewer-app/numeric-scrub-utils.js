export const NUMERIC_SCRUB_VALUE_PX_PER_UNIT = 2;

export const NUMERIC_SCRUB_SPEED_TIERS = [
  { threshold: 16, multiplier: 16 },
  { threshold: 8, multiplier: 8 },
  { threshold: 4, multiplier: 4 },
  { threshold: 2, multiplier: 2 },
];

export function scrubStep(event, baseStep = 1) {
  if (event.shiftKey) {
    return baseStep * 10;
  }
  if (event.altKey) {
    return baseStep * 0.1;
  }
  return baseStep;
}

export function numericScrubSpeedMultiplier(movementDelta) {
  const speed = Math.abs(Number(movementDelta) || 0);
  const tier = NUMERIC_SCRUB_SPEED_TIERS.find((entry) => speed >= entry.threshold);
  return tier?.multiplier || 1;
}

export function numericScrubValueFromDelta(scrub, event, delta) {
  const property = scrub?.target?.dataset?.designProperty || '';
  const nativeTransformScrub = property === 'x' || property === 'y' || property === 'width' || property === 'height';
  const frameStep = nativeTransformScrub
    ? (scrub?.step || 1)
    : scrubStep(event, scrub?.step || 1);
  const numericDelta = Number(delta) || 0;
  const effectiveDelta = property === 'width' || property === 'height'
    ? Math.sign(numericDelta) * Math.max(Math.abs(numericDelta) - 4, 0)
    : numericDelta;
  if (scrub?.target?.dataset?.designAction === 'paint-opacity') {
    return scrub.initialValue + (effectiveDelta * frameStep);
  }
  return scrub.initialValue + (effectiveDelta * frameStep) / NUMERIC_SCRUB_VALUE_PX_PER_UNIT;
}
