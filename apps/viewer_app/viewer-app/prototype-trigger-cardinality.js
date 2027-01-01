const PROTOTYPE_UNLIMITED_TRIGGER_TYPES = new Set([
  'DRAG',
  'ON_KEY_DOWN',
  'ON_MEDIA_HIT',
]);

const PROTOTYPE_VIDEO_TRIGGER_TYPES = new Set([
  'ON_MEDIA_HIT',
  'ON_MEDIA_END',
]);

function normalizedPrototypeTriggerType(value) {
  return String(value || '').trim().toUpperCase();
}

function authoredPrototypeInteractions(interactions, editingInteractionId = '') {
  const activeId = String(editingInteractionId || '');
  return (Array.isArray(interactions) ? interactions : []).filter((interaction) => (
    !activeId || String(interaction?.id || '') !== activeId
  ));
}

export function prototypeTriggerCanAssign(
  interactions,
  triggerType,
  {
    editingInteractionId = '',
    sourceIsVideo = false,
  } = {},
) {
  const candidate = normalizedPrototypeTriggerType(triggerType);
  if (!candidate) return false;
  if (candidate === 'NONE') return true;
  if (PROTOTYPE_VIDEO_TRIGGER_TYPES.has(candidate) && sourceIsVideo !== true) {
    return false;
  }
  if (PROTOTYPE_UNLIMITED_TRIGGER_TYPES.has(candidate)) {
    return true;
  }
  const used = new Set(
    authoredPrototypeInteractions(interactions, editingInteractionId)
      .map((interaction) => normalizedPrototypeTriggerType(
        interaction?.event?.interactionType,
      ))
      .filter(Boolean),
  );
  if (candidate === 'ON_CLICK' && used.has('ON_HOVER')) return false;
  if (candidate === 'ON_HOVER' && used.has('ON_CLICK')) return false;
  return !used.has(candidate);
}

export function prototypeDefaultNewInteractionTrigger(
  interactions,
  options = {},
) {
  return prototypeTriggerCanAssign(interactions, 'ON_CLICK', options)
    ? 'ON_CLICK'
    : 'NONE';
}
