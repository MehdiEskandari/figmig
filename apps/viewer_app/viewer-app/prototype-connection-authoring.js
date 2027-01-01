export const PROTOTYPE_CONNECTION_DRAG_THRESHOLD_PX = 4;

export function prototypeCanvasCreateHandleEligible(context = {}) {
  return !!(
    context.hasSource
    && !context.sourceIsPage
    && context.sourceOnCurrentPage
    && context.sourceVisible
    && !context.sourceLocked
    && context.prototypeMode
    && !context.playbackActive
    && !context.hasLocalSelection
    && context.moveToolActive
    && !context.handToolActive
    && !context.hasVisibleCanvasConnection
  );
}

export function createPrototypeCanvasNavigateInteraction(
  interactionId,
  destinationId,
) {
  const normalizedInteractionId = String(interactionId || '');
  const normalizedDestinationId = String(destinationId || '');
  if (!normalizedInteractionId || !normalizedDestinationId) {
    return null;
  }
  return {
    id: normalizedInteractionId,
    stateManagementVersion: 1,
    event: { interactionType: 'ON_CLICK' },
    actions: [{
      navigationType: 'NAVIGATE',
      connectionType: 'INTERNAL_NODE',
      destinationId: normalizedDestinationId,
      transitionType: 'INSTANT_TRANSITION',
      transitionDuration: 0,
    }],
  };
}

export function createPrototypeConnectionDraft({
  kind = 'create',
  pointerId,
  sourceId,
  pageId,
  interactionId = '',
  actionIndex = 0,
  originalDestinationId = '',
  clientX,
  clientY,
  worldX,
  worldY,
} = {}) {
  const normalizedSourceId = String(sourceId || '');
  if (!normalizedSourceId) return null;
  const normalizedKind = ['reconnect-destination', 'reconnect-source'].includes(kind)
    ? kind
    : 'create';
  return {
    kind: normalizedKind,
    pointerId,
    sourceId: normalizedSourceId,
    pageId: String(pageId || ''),
    interactionId: String(interactionId || ''),
    actionIndex: Math.max(Number(actionIndex) || 0, 0),
    originalDestinationId: String(originalDestinationId || ''),
    startClientX: Number(clientX) || 0,
    startClientY: Number(clientY) || 0,
    worldX: Number(worldX) || 0,
    worldY: Number(worldY) || 0,
    targetId: '',
    active: false,
  };
}

export function updatePrototypeConnectionDraft(
  draft,
  {
    clientX,
    clientY,
    worldX,
    worldY,
    targetId,
  } = {},
) {
  if (!draft?.sourceId) return null;
  const nextClientX = Number(clientX) || 0;
  const nextClientY = Number(clientY) || 0;
  const active = !!(
    draft.active
    || Math.hypot(
      nextClientX - (Number(draft.startClientX) || 0),
      nextClientY - (Number(draft.startClientY) || 0),
    ) >= PROTOTYPE_CONNECTION_DRAG_THRESHOLD_PX
  );
  return {
    ...draft,
    worldX: Number(worldX) || 0,
    worldY: Number(worldY) || 0,
    targetId: active ? String(targetId || '') : '',
    active,
  };
}

export function prototypeConnectionTransferredInteractionLists(
  sourceInteractions,
  destinationInteractions,
  interactionId,
) {
  const normalizedInteractionId = String(interactionId || '');
  const source = Array.isArray(sourceInteractions) ? sourceInteractions : [];
  const destination = Array.isArray(destinationInteractions) ? destinationInteractions : [];
  const interaction = source.find(
    (item) => String(item?.id || '') === normalizedInteractionId,
  ) || null;
  if (
    !normalizedInteractionId
    || !interaction
    || destination.some((item) => String(item?.id || '') === normalizedInteractionId)
  ) {
    return null;
  }
  return {
    interaction,
    source: source.filter(
      (item) => String(item?.id || '') !== normalizedInteractionId,
    ),
    destination: [...destination, interaction],
  };
}

export function prototypeInteractionsAfterConnectionDelete(
  interactions,
  interactionId,
  actionIndex,
) {
  const items = Array.isArray(interactions) ? interactions : [];
  const normalizedInteractionId = String(interactionId || '');
  const normalizedActionIndex = Number(actionIndex);
  const targetIndex = items.findIndex(
    (item) => String(item?.id || '') === normalizedInteractionId,
  );
  const target = targetIndex >= 0 ? items[targetIndex] : null;
  const actions = Array.isArray(target?.actions) ? target.actions : [];
  if (
    !target
    || !Number.isInteger(normalizedActionIndex)
    || normalizedActionIndex < 0
    || normalizedActionIndex >= actions.length
  ) {
    return null;
  }
  if (actions.length === 1) {
    return items.filter((_, index) => index !== targetIndex);
  }
  return items.map((item, index) => (
    index === targetIndex
      ? {
          ...item,
          actions: actions.filter((_, candidateIndex) => (
            candidateIndex !== normalizedActionIndex
          )),
        }
      : item
  ));
}
