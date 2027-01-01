const freeze = Object.freeze;
const viewOnly = new Set(['action-select', 'matching-select', 'interaction-close', 'interaction-shift']);
const rootFields = freeze({
  link: 'setPrototypeInteractionLink',
  'variable-target': 'setPrototypeInteractionVariableTarget',
  'variable-collection': 'setPrototypeInteractionVariableCollection',
  'variable-mode': 'setPrototypeInteractionVariableMode',
  'animation-target': 'setPrototypeInteractionAnimationTarget',
  'animation-behavior': 'setPrototypeInteractionAnimationBehavior',
  'playhead-time': 'setPrototypeInteractionPlayheadTime',
  'media-target': 'setPrototypeInteractionMediaTarget',
  'media-behavior': 'setPrototypeInteractionMediaBehavior',
  'media-time': 'setPrototypeInteractionMediaTime',
  'media-skip-amount': 'setPrototypeInteractionMediaSkipAmount',
  transition: 'setPrototypeInteractionTransition',
  'transition-direction': 'setPrototypeInteractionTransitionDirection',
  easing: 'setPrototypeInteractionEasing',
  duration: 'setPrototypeInteractionDuration',
  'easing-function': 'setPrototypeInteractionEasingFunction',
});
const branchFields = freeze({
  link: 'setPrototypeConditionalBranchLink',
  'variable-target': 'setPrototypeConditionalBranchVariable',
  'variable-collection': 'setPrototypeConditionalBranchCollection',
  'variable-mode': 'setPrototypeConditionalBranchMode',
  'animation-target': 'setPrototypeConditionalBranchAnimationTarget',
  'animation-behavior': 'setPrototypeConditionalBranchAnimationBehavior',
  'playhead-time': 'setPrototypeConditionalBranchPlayheadTime',
  'media-target': 'setPrototypeConditionalBranchMediaTarget',
  'media-behavior': 'setPrototypeConditionalBranchMediaBehavior',
  'media-time': 'setPrototypeConditionalBranchMediaTime',
  'media-skip-amount': 'setPrototypeConditionalBranchMediaSkipAmount',
});
const rootBooleans = freeze({
  'open-in-new-tab': 'setPrototypeInteractionOpenInNewTab',
  'transition-smart-animate': 'setPrototypeInteractionSmartAnimate',
  'reset-scroll-position': 'setPrototypeInteractionResetScrollPosition',
  'reset-video-state': 'setPrototypeInteractionResetVideoState',
});
const scalar = value => value === null || ['string', 'boolean'].includes(typeof value)
  || typeof value === 'number' && Number.isFinite(value);
const index = value => Number.isSafeInteger(value) && value >= 0;

function addressOf(value) {
  if (!value || !index(value.actionIndex)) return null;
  if (value.scope === 'root' && value.branchIndex === null && value.branchActionIndex === null)
    return freeze({ scope: 'root', actionIndex: value.actionIndex,
      branchIndex: null, branchActionIndex: null });
  if (value.scope === 'branch' && [0, 1].includes(value.branchIndex) && index(value.branchActionIndex))
    return freeze({ scope: 'branch', actionIndex: value.actionIndex,
      branchIndex: value.branchIndex, branchActionIndex: value.branchActionIndex });
  return null;
}

/** Private routing only. The adapter captures the fresh scalar capability and
 * holds prepare/install/ACK authority; these ports retain native parsers,
 * complete-record/cohort transforms, history and deferred UI ownership. No
 * record is installed, cloned or normalized here. Missing ports fail closed. */
export function createInspectorPrototypeInteractionNativeCommands(native) {
  for (const name of ['getInteractionEditor', 'currentAuthority', 'getNodeById',
    'prototypeInteractionById', 'prototypeInteractionActionType', 'nodeEffectivelyLocked',
    'viewerSessionAllowsMutation']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Prototype Interaction router requires ${name}`);
  }
  let running = false;

  function execute(source, command, metadata) {
    if (running) return false;
    running = true;
    try {
      if (!metadata || typeof metadata.isCurrent !== 'function' || metadata.isCurrent() !== true
        || !source || !Array.isArray(source.records) || !command) return false;
      const kind = command.kind, authorityKey = command.authorityKey;
      if (typeof kind !== 'string' || typeof authorityKey !== 'string' || !authorityKey
        || source.interactionCatalog?.authorityKey !== authorityKey) return false;
      const editor = native.getInteractionEditor();
      if (!editor || typeof editor.nodeId !== 'string' || !editor.nodeId
        || typeof editor.interactionId !== 'string' || !editor.interactionId
        || native.currentAuthority(authorityKey, editor) !== true) return false;
      const nodeId = editor.nodeId, interactionId = editor.interactionId;
      const receipt = id => {
        const matches = source.records.filter(entry => entry?.owner === 'document' && entry.id === id);
        if (matches.length !== 1) return null;
        const entry = matches[0];
        return entry.record?.id === id && typeof entry.version === 'string' && entry.version
          && typeof entry.fingerprint === 'string' && entry.fingerprint
          && native.getNodeById(id) === entry.record ? entry : null;
      };
      const captured = receipt(nodeId), node = captured?.record;
      if (!node || node.pageId !== source.page?.id) return false;
      const interaction = native.prototypeInteractionById(node, interactionId);
      if (!interaction || interaction.id !== interactionId) return false;
      const mutating = !viewOnly.has(kind);
      function current() {
        if (metadata.isCurrent() !== true || native.getInteractionEditor() !== editor
          || editor.nodeId !== nodeId || editor.interactionId !== interactionId
          || native.currentAuthority(authorityKey, editor) !== true
          || native.getNodeById(nodeId) !== node) return false;
        if (mutating && (native.viewerSessionAllowsMutation() !== true || native.nodeEffectivelyLocked(node))) return false;
        // Native readers and permission/lock checks can synchronously publish.
        return native.getInteractionEditor() === editor && native.currentAuthority(authorityKey, editor) === true
          && native.getNodeById(nodeId) === node && metadata.isCurrent() === true;
      }
      function call(name, args, extraCurrent = null) {
        const port = native[name];
        if (typeof port !== 'function' || !current() || extraCurrent && !extraCurrent() || !current()) return false;
        return Reflect.apply(port, native, args) === true;
      }
      const value = command.value;
      switch (kind) {
        case 'interaction-trigger': return typeof value === 'string'
          && call('setPrototypeInteractionTrigger', [nodeId, interactionId, value, metadata]);
        case 'interaction-delay': return typeof value === 'string'
          && call('setPrototypeInteractionAfterDelay', [nodeId, interactionId, value, metadata]);
        case 'interaction-media-hit': return typeof value === 'string'
          && call('setPrototypeInteractionMediaHitTime', [nodeId, interactionId, value, metadata]);
        case 'interaction-keyboard': {
          const codes = command.keyCodes, device = command.triggerDevice;
          if (!Array.isArray(codes) || !codes.length || codes.length > 16
            || !codes.every(code => Number.isSafeInteger(code) && code > 0)
            || !['KEYBOARD', 'GAMEPAD'].includes(device)) return false;
          return call('setPrototypeInteractionKeyboardTrigger',
            [nodeId, interactionId, freeze([...codes]), device, metadata]);
        }
        case 'matching-select': return call('selectPrototypeMatchingInteractions', [metadata]);
        case 'interaction-close': return ['close-button', 'escape', 'outside'].includes(command.reason)
          && call('closePrototypeInteractionEditorFromControl', [metadata]);
        case 'interaction-shift': {
          const hidden = command.hidden;
          return typeof hidden === 'boolean' && call('shiftInteractionUi', [hidden, metadata]);
        }
      }
      const address = addressOf(command.address);
      if (!address) return false;
      const roots = Array.isArray(interaction.actions) ? interaction.actions : [];
      const root = roots[address.actionIndex], isRoot = address.scope === 'root';
      if (address.actionIndex > roots.length) return false;
      let actions = roots, action = root, at = address.actionIndex;
      if (!isRoot) {
        if (!root || native.prototypeInteractionActionType({ actions: [root] }) !== 'CONDITIONAL') return false;
        const blocks = Array.isArray(root.conditionalBlocks) ? root.conditionalBlocks : [];
        actions = Array.isArray(blocks[address.branchIndex]?.actions) ? blocks[address.branchIndex].actions : [];
        at = address.branchActionIndex;
        if (at > actions.length) return false;
        action = actions[at];
      }
      const rootValue = name => call(name, [nodeId, interactionId, value, address.actionIndex, metadata]);
      const branchValue = name => call(name, [nodeId, interactionId, address.branchIndex,
        address.branchActionIndex, value, metadata, address.actionIndex]);
      switch (kind) {
        case 'action-select': return isRoot && call('selectPrototypeInteractionAction',
          [nodeId, interactionId, address.actionIndex, metadata]);
        case 'action-add':
          if (at !== actions.length) return false;
          return isRoot ? call('beginPrototypeInteractionAction', [nodeId, interactionId, metadata])
            : call('beginPrototypeConditionalBranchAction',
              [nodeId, interactionId, address.branchIndex, address.actionIndex, metadata]);
        case 'action-type': return typeof value === 'string'
          && (isRoot ? rootValue('setPrototypeInteractionAction') : branchValue('setPrototypeConditionalBranchAction'));
        case 'action-remove':
          if (!action) return false;
          return isRoot ? call('removePrototypeInteractionAction', [nodeId, interactionId, at, metadata])
            : call('removePrototypeConditionalBranchAction',
              [nodeId, interactionId, address.branchIndex, at, metadata, address.actionIndex]);
        case 'action-move': {
          const direction = command.direction;
          if (!action || ![-1, 1].includes(direction) || at + direction < 0 || at + direction >= actions.length) return false;
          return isRoot ? call('movePrototypeInteractionAction', [nodeId, interactionId, at, direction, metadata])
            : call('movePrototypeConditionalBranchAction',
              [nodeId, interactionId, address.branchIndex, at, direction, metadata, address.actionIndex]);
        }
        case 'action-reorder': {
          const target = command.targetIndex;
          return isRoot && !!action && index(target) && target !== at && !!roots[target]
            && call('reorderPrototypeInteractionAction', [nodeId, interactionId, at, target, metadata]);
        }
        case 'action-value': return !!action && command.field === 'variable-value' && scalar(value)
          && (isRoot ? rootValue('setPrototypeInteractionVariableValue') : branchValue('setPrototypeConditionalBranchVariableValue'));
        case 'condition-field':
          if (!isRoot || !root || native.prototypeInteractionActionType({ actions: [root] }) !== 'CONDITIONAL'
            || typeof value !== 'string') return false;
          return command.field === 'variable' ? rootValue('setPrototypeConditionalVariable')
            : command.field === 'operator' && rootValue('setPrototypeConditionalOperator');
        case 'condition-value': return isRoot && !!root && scalar(value)
          && native.prototypeInteractionActionType({ actions: [root] }) === 'CONDITIONAL'
          && rootValue('setPrototypeConditionalValue');
        case 'easing-flip': return isRoot && !!action && call('flipPrototypeInteractionEasingFunction',
          [nodeId, interactionId, address.actionIndex, metadata]);
        case 'state-update': return isRoot && !!action
          && call('updatePrototypeInteractionStateManagement', [nodeId, interactionId, metadata]);
        case 'action-field': case 'action-boolean': {
          const field = command.field;
          if (!action || (kind === 'action-field' ? typeof value !== 'string' : typeof value !== 'boolean')) return false;
          if (kind === 'action-field' && field === 'destination') {
            const destination = receipt(value);
            if (!destination || destination.record.pageId !== source.page.id) return false;
            return call('setCapturedDestination', [source, freeze({ nodeId, interactionId, address, destinationId: value }), metadata],
              () => native.getNodeById(value) === destination.record);
          }
          const fields = kind === 'action-boolean' ? isRoot && rootBooleans : isRoot ? rootFields : branchFields;
          const name = fields && Object.hasOwn(fields, field) ? fields[field] : null;
          if (name) return isRoot ? rootValue(name) : branchValue(name);
          const overlayText = ['overlay-position', 'overlay-background-color', 'overlay-background-opacity'];
          const overlayBoolean = ['overlay-close-outside', 'overlay-background-enabled'];
          if (!isRoot || !(kind === 'action-field' ? overlayText : overlayBoolean).includes(field)
            || native.prototypeInteractionActionType({ actions: [action] }) !== 'OVERLAY') return false;
          const target = receipt(action.destinationId)?.record;
          if (!target || target.pageId !== source.page.id) return false;
          const targetCurrent = () => native.getNodeById(target.id) === target
            && !native.nodeEffectivelyLocked(target) && metadata.isCurrent() === true;
          if (field === 'overlay-position') return call('setPrototypeOverlayPositionType', [target.id, value, metadata], targetCurrent);
          if (field === 'overlay-close-outside') return call('setPrototypeOverlayCloseOnOutside', [target.id, value, metadata], targetCurrent);
          if (field === 'overlay-background-enabled') return call('setPrototypeOverlayBackgroundEnabled', [target.id, value, metadata], targetCurrent);
          if (field === 'overlay-background-color') return call('setPrototypeOverlayBackgroundColor', [target.id, value, null, metadata], targetCurrent);
          if (typeof native.prototypeOverlaySettings !== 'function' || !current() || !targetCurrent()) return false;
          const color = native.prototypeOverlaySettings(target)?.backgroundColor;
          return typeof color === 'string' && call('setPrototypeOverlayBackgroundColor', [target.id, color, value, metadata], targetCurrent);
        }
        default: return false;
      }
    } catch { return false; }
    finally { running = false; }
  }
  return freeze({ execute });
}
