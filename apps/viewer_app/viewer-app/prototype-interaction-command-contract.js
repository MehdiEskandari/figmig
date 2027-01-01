const freeze = Object.freeze;
const nonWrites = new Set(['action-select', 'action-add', 'matching-select',
  'interaction-close', 'interaction-shift']);
const enabled = control => control?.visible === true && control.enabled === true;
const availableOption = (options, value) => Array.isArray(options)
  && options.some(option => option?.kind === 'option' && option.value === value
    && option.disabled !== true && option.visible !== false);

function captureAddress(value) {
  if (!value || !Number.isSafeInteger(value.actionIndex) || value.actionIndex < 0) return null;
  if (value.scope === 'root' && value.branchIndex === null && value.branchActionIndex === null)
    return freeze({ scope: 'root', actionIndex: value.actionIndex,
      branchIndex: null, branchActionIndex: null });
  if (value.scope === 'branch' && [0, 1].includes(value.branchIndex)
    && Number.isSafeInteger(value.branchActionIndex) && value.branchActionIndex >= 0)
    return freeze({ scope: 'branch', actionIndex: value.actionIndex,
      branchIndex: value.branchIndex, branchActionIndex: value.branchActionIndex });
  return null;
}
function sameAddress(a, b) {
  return !!a && !!b && a.scope === b.scope && a.actionIndex === b.actionIndex
    && a.branchIndex === b.branchIndex && a.branchActionIndex === b.branchActionIndex;
}
function resolveAddress(snapshot, address) {
  const root = snapshot.rootActions?.[address.actionIndex];
  if (address.scope === 'root') {
    const action = sameAddress(root?.address, address) ? root
      : sameAddress(snapshot.appendAction?.address, address) ? snapshot.appendAction : null;
    return action && { action, root: action, branch: null };
  }
  if (!root || root.condition?.visible !== true) return null;
  const branch = root.condition.branches?.[address.branchIndex];
  if (!branch || branch.branchIndex !== address.branchIndex) return null;
  const existing = branch.actions?.[address.branchActionIndex];
  const action = sameAddress(existing?.address, address) ? existing
    : sameAddress(branch.appendAction?.address, address) ? branch.appendAction : null;
  return action && { action, root, branch };
}
function textFieldCapability(action, field, value) {
  switch (field) {
    case 'link': return enabled(action.link);
    case 'variable-target': return enabled(action.variable) && availableOption(action.variable.options, value);
    case 'variable-collection': return enabled(action.variableMode?.collection)
      && availableOption(action.variableMode.collectionOptions, value);
    case 'variable-mode': return enabled(action.variableMode?.mode)
      && availableOption(action.variableMode.modeOptions, value);
    case 'animation-target': return enabled(action.animation?.target) && availableOption(action.animation.targets, value);
    case 'animation-behavior': return enabled(action.animation?.behaviorControl)
      && availableOption(action.animation.behaviors, value);
    case 'playhead-time': return enabled(action.animation?.playhead);
    case 'media-target': return enabled(action.media?.target) && availableOption(action.media.targets, value);
    case 'media-behavior': return enabled(action.media?.behaviorControl) && availableOption(action.media.behaviors, value)
      || enabled(action.media?.directionControl) && availableOption(action.media.directions, value);
    case 'media-time': return enabled(action.media?.timestamp);
    case 'media-skip-amount': return enabled(action.media?.offset);
    case 'destination': return enabled(action.destination) && availableOption(action.destination.options, value);
    case 'transition': return enabled(action.transition?.control) && availableOption(action.transition.options, value);
    case 'transition-direction': return enabled(action.transition?.directionControl)
      && availableOption(action.transition.directions, value);
    case 'easing': return enabled(action.transition?.easingControl) && availableOption(action.transition.easings, value);
    case 'duration': return enabled(action.transition?.duration);
    case 'easing-function': return enabled(action.transition?.bezierInput);
    case 'overlay-position': return enabled(action.overlay?.positionControl)
      && availableOption(action.overlay.positions, value);
    case 'overlay-background-color': return enabled(action.overlay?.color);
    case 'overlay-background-opacity': return enabled(action.overlay?.opacity);
    default: return false;
  }
}
function booleanFieldCapability(action, field) {
  switch (field) {
    case 'open-in-new-tab': return enabled(action.link?.newTabControl);
    case 'transition-smart-animate': return enabled(action.transition?.matchingControl);
    case 'overlay-close-outside': return enabled(action.overlay?.closeOutsideControl);
    case 'overlay-background-enabled': return enabled(action.overlay?.backgroundControl);
    case 'reset-scroll-position': return enabled(action.resetState?.scrollControl);
    case 'reset-video-state': return enabled(action.resetState?.videoControl);
    default: return false;
  }
}
function typedValueCapability(control, value) {
  if (!enabled(control)) return false;
  switch (control.resolvedType) {
    case 'BOOLEAN': return typeof value === 'boolean';
    // Native literal/color parsers retain their complete grammar, clamping and
    // expression ownership. React sends only the field's scalar draft.
    case 'FLOAT': return typeof value === 'string' || typeof value === 'number' && Number.isFinite(value);
    case 'STRING': case 'COLOR': return typeof value === 'string';
    default: return false;
  }
}

export function prototypeInteractionCommandWrites(command) {
  return !!command && !nonWrites.has(command.kind);
}

/** Capture only declared intent scalars against a freshly projected opening.
 * This is a UI capability check, not a document mutation/permission receipt.
 * Native opening authority, exact full-record capture, matching-cohort planning
 * and prepare/install/ACK still fence the actual operation. Addresses never
 * fall back to the active action, menu or a similarly named conditional row. */
export function capturePrototypeInteractionCommand(command, snapshot, context) {
  if (!command || !snapshot || context?.available !== true || typeof command.kind !== 'string'
    || typeof snapshot.authorityKey !== 'string' || !snapshot.authorityKey
    || command.authorityKey !== snapshot.authorityKey) return null;
  const kind = command.kind;
  if (prototypeInteractionCommandWrites(command)
    && (context?.editable !== true || snapshot.editable !== true)) return null;
  const base = { kind, authorityKey: snapshot.authorityKey };
  const stringValue = typeof command.value === 'string';
  switch (kind) {
    case 'interaction-trigger':
      return stringValue && availableOption(snapshot.trigger?.menu?.entries, command.value)
        ? freeze({ ...base, value: command.value }) : null;
    case 'interaction-delay': case 'interaction-media-hit': {
      const control = kind === 'interaction-delay' ? snapshot.trigger?.delay : snapshot.trigger?.mediaHit;
      return stringValue && enabled(control) ? freeze({ ...base, value: command.value }) : null;
    }
    case 'interaction-keyboard': {
      const codes = command.keyCodes;
      if (!enabled(snapshot.trigger?.keyboard) || !['KEYBOARD', 'GAMEPAD'].includes(command.triggerDevice)
        || !Array.isArray(codes) || !codes.length || codes.length > 16
        || !codes.every(code => Number.isSafeInteger(code) && code > 0)) return null;
      return freeze({ ...base, keyCodes: freeze([...codes]), triggerDevice: command.triggerDevice });
    }
    case 'matching-select': return snapshot.matching?.canSelect === true ? freeze(base) : null;
    case 'interaction-close': return ['close-button', 'escape', 'outside'].includes(command.reason)
      ? freeze({ ...base, reason: command.reason }) : null;
    case 'interaction-shift': return typeof command.hidden === 'boolean'
      ? freeze({ ...base, hidden: command.hidden }) : null;
  }
  const address = captureAddress(command.address);
  const resolved = address && resolveAddress(snapshot, address);
  if (!resolved) return null;
  const { action, branch } = resolved;
  const result = { ...base, address };
  switch (kind) {
    case 'action-select': return action.canSelect === true ? freeze(result) : null;
    case 'action-add': return action.draft === true
      && (branch ? branch.canAdd === true : snapshot.canAdd === true) ? freeze(result) : null;
    case 'action-type': return stringValue && enabled(action.actionControl)
      && availableOption(action.actionOptions, command.value) ? freeze({ ...result, value: command.value }) : null;
    case 'action-remove': return action.canRemove === true ? freeze(result) : null;
    case 'action-move': return (command.direction === -1 && action.canMoveUp === true
      || command.direction === 1 && action.canMoveDown === true)
      ? freeze({ ...result, direction: command.direction }) : null;
    case 'action-reorder': {
      const destination = snapshot.rootActions?.[command.targetIndex];
      return address.scope === 'root' && action.canDrag === true
        && Number.isSafeInteger(command.targetIndex) && command.targetIndex >= 0
        && command.targetIndex !== address.actionIndex && destination?.draft === false
        && destination.canDrag === true && destination.address?.actionIndex === command.targetIndex
        ? freeze({ ...result, targetIndex: command.targetIndex }) : null;
    }
    case 'action-field': return stringValue && textFieldCapability(action, command.field, command.value)
      ? freeze({ ...result, field: command.field, value: command.value }) : null;
    case 'action-boolean': return typeof command.value === 'boolean' && booleanFieldCapability(action, command.field)
      ? freeze({ ...result, field: command.field, value: command.value }) : null;
    case 'action-value': return command.field === 'variable-value' && typedValueCapability(action.variable?.value, command.value)
      ? freeze({ ...result, field: command.field, value: command.value }) : null;
    case 'condition-field': {
      const condition = address.scope === 'root' && action.condition;
      return condition?.visible === true && stringValue
        && (command.field === 'variable' && enabled(condition.variable) && availableOption(condition.variableOptions, command.value)
          || command.field === 'operator' && enabled(condition.operatorControl) && availableOption(condition.operatorOptions, command.value))
        ? freeze({ ...result, field: command.field, value: command.value }) : null;
    }
    case 'condition-value': return address.scope === 'root' && action.condition?.visible === true
      && typedValueCapability(action.condition.value, command.value) ? freeze({ ...result, value: command.value }) : null;
    case 'easing-flip': return address.scope === 'root' && enabled(action.transition?.flipControl) ? freeze(result) : null;
    case 'state-update': return address.scope === 'root' && action.resetState?.visible === true
      && action.resetState.canUpdate === true ? freeze(result) : null;
    default: return null;
  }
}
