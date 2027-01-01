const freeze = Object.freeze;
const text = (value) => ['string', 'number', 'boolean'].includes(typeof value) ? String(value) : '';
const number = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const literal = (value) => typeof value === 'number' && Number.isFinite(value)
  ? value : typeof value === 'string' || typeof value === 'boolean' ? value : null;
const list = (value) => Array.isArray(value) ? value : [];
const rootAddress = (actionIndex) => freeze({ scope: 'root', actionIndex, branchIndex: null, branchActionIndex: null });
const branchAddress = (actionIndex, branchIndex, branchActionIndex) =>
  freeze({ scope: 'branch', actionIndex, branchIndex, branchActionIndex });
const sameAddress = (left, right) => left?.scope === right?.scope
  && left?.actionIndex === right?.actionIndex && left?.branchIndex === right?.branchIndex
  && left?.branchActionIndex === right?.branchActionIndex;
const optionLabel = (entries, value, fallback) => {
  const found = list(entries).find(entry => text(Array.isArray(entry) ? entry[0] : entry?.value) === value);
  return found ? text(Array.isArray(found) ? found[1] : found.label) : fallback;
};
const optionItems = (entries) => freeze(entries.filter(entry => entry.kind === 'option'));
const menuLabels = freeze({ trigger: 'Trigger', action: 'Action', destination: 'Destination',
  transition: 'Animation', easing: 'Curve', 'overlay-position': 'Position', variable: 'Target',
  'variable-collection': 'Collection', 'variable-mode': 'Mode', 'animation-target': 'Animation',
  'animation-behavior': 'Behavior', 'media-target': 'Video', 'media-playback-behavior': 'Behavior',
  'media-audio-behavior': 'Behavior', 'media-jump-direction': 'Direction' });

/** Native readers are injected from the current editor closure. They alone
 * resolve records, capabilities, catalogs, expression labels and formatting.
 * Projection copies only explicitly named scalar values and freezes every
 * nested object/array; it never caches records or owns document mutations. */
export function createInspectorPrototypeInteractionPresentation(native) {
  const required = [
    'getNodeById', 'getVariableById', 'getVariableCollectionById', 'nodeEffectivelyLocked',
    'prototypeInteractionActionType', 'prototypeInteractionActionLabel',
    'prototypeTriggerEditorLabelForType', 'prototypeTriggerOptionsForSource',
    'prototypeActionOptionsForSource', 'prototypeConditionalBranchActionOptions',
    'prototypeDestinationOptions', 'prototypeTransitionOptions', 'prototypeTransitionMenuValue',
    'prototypeTransitionLabel', 'prototypeTransitionDirectionOptions',
    'prototypeTransitionShouldSmartAnimate', 'prototypeTransitionCanAnimateMatchingLayers',
    'prototypeAnimatedTransition', 'prototypeOverlayAnimatedTransition',
    'prototypeVariableOptions', 'prototypeVariableCollectionOptions', 'prototypeVariableModeOptions',
    'variableResolvedType', 'prototypeVariableRecordValue', 'prototypeVariableExpressionLabel',
    'prototypeAnimationTargetOptions', 'prototypeAnimationBehaviorOptions',
    'prototypeMediaTargetNode', 'prototypeVideoTargetOptions', 'prototypeMediaActionTypes',
    'prototypeMediaPlaybackBehaviorOptions', 'prototypeMediaAudioBehaviorOptions',
    'prototypeMediaJumpDirectionOptions', 'prototypeConditionalConditionParts',
    'prototypeConditionalOperatorOptions', 'prototypeVariantPropertyParts',
    'prototypeOverlaySettings', 'normalizedPrototypeOverlayPositionType', 'rgbaToHex', 'rgbaParts',
    'prototypeInteractionUsesLegacyStateManagement', 'prototypeResetScrollPositionAuthoringAvailable',
    'prototypeResetVideoStateAvailable', 'prototypeActionResetsScrollPosition',
    'prototypeEasingFunction', 'prototypeEasingFunctionInputValue', 'prototypeSpringEasingLabel',
    'prototypeSpringParameters',
    'prototypeAfterDelayInputValue', 'prototypeKeyboardTriggerValueLabel',
    'formatPrototypeMediaTimestamp', 'formatMotionPrototypeTimestamp',
    'prototypeMatchingInteractionTargetsForEditor', 'prototypeInteractionActionEditorHeight',
    'prototypeInteractionUsesActiveDescendant', 'prototypeInteractionOptionMenuId', 'prototypeInteractionOptionId',
  ];
  for (const name of required) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Prototype Interaction projection requires native ${name}`);
  }
  for (const name of ['PROTOTYPE_TRIGGER_OPTIONS', 'PROTOTYPE_ACTION_OPTIONS',
    'PROTOTYPE_EASING_OPTIONS', 'PROTOTYPE_OVERLAY_POSITION_OPTIONS']) {
    if (!Array.isArray(native[name])) throw new TypeError(`Prototype Interaction projection requires native ${name}`);
  }
  for (const name of ['PROTOTYPE_TRIGGER_ICON_NAMES', 'PROTOTYPE_ACTION_ICON_NAMES']) {
    if (typeof native[name]?.get !== 'function') throw new TypeError(`Prototype Interaction projection requires native ${name}`);
  }

  function options(entries, activeValue = '', kind = null, visibleValues = null) {
    return freeze(list(entries).map(entry => {
      if (entry?.divider === true) return freeze({ kind: 'divider' });
      const value = text(Array.isArray(entry) ? entry[0] : entry?.value);
      const label = text(Array.isArray(entry) ? entry[1] : entry?.label);
      return freeze({ kind: 'option', value, label,
        menuLabel: text(entry?.menuLabel) || label, icon: text(entry?.icon),
        disabled: entry?.disabled === true, selected: value === activeValue,
        visible: visibleValues === null || visibleValues.has(value),
        id: kind ? text(native.prototypeInteractionOptionId(kind, value)) : '' });
    }));
  }
  function menu(kind, entries, activeValue) {
    const projected = options(entries, activeValue, kind);
    const groups = [];
    let group = [];
    for (const entry of projected) {
      if (entry.kind === 'divider') {
        if (group.length) groups.push(freeze({ index: groups.length, options: freeze(group) }));
        group = [];
      } else group.push(entry);
    }
    if (group.length) groups.push(freeze({ index: groups.length, options: freeze(group) }));
    return freeze({ kind, label: menuLabels[kind], value: activeValue,
      focusModel: native.prototypeInteractionUsesActiveDescendant(kind) ? 'active-descendant' : 'roving',
      id: text(native.prototypeInteractionOptionMenuId(kind)),
      activeOptionId: text(native.prototypeInteractionOptionId(kind, activeValue)),
      entries: projected, groups: freeze(groups), scrollArrows: kind === 'action',
      selector: 'data-prototype-interaction-menu' });
  }
  function control(visible, editable, label, selector, inputMode = 'text') {
    return freeze({ visible: visible === true, enabled: visible === true && editable === true,
      label, selector, inputMode });
  }
  function valueControl(visible, editable, variable, value, expressionLabel, label, selector) {
    const type = text(native.variableResolvedType(variable)).toUpperCase();
    const resolvedType = ['BOOLEAN', 'FLOAT', 'STRING', 'COLOR'].includes(type) ? type : 'UNKNOWN';
    const scalarValue = literal(value);
    return freeze({ ...control(visible, editable && resolvedType !== 'UNKNOWN', label, selector, type === 'FLOAT' ? 'decimal' : 'text'),
      resolvedType, value: scalarValue, text: text(scalarValue ?? expressionLabel),
      expressionLabel: text(expressionLabel), checked: scalarValue === true,
      hex: text(native.rgbaToHex(type === 'COLOR' ? text(scalarValue) || '#000000' : '#000000')),
      booleanLabel: scalarValue === true ? 'True' : 'False' });
  }
  function graph(values) {
    // Presentation geometry formerly emitted by prototypeEasingPreviewMarkup.
    // The four canonical curve values still come from prototypeEasingFunction.
    const point = (x, y) => freeze([
      Math.round((46 + Math.min(Math.max(x, 0), 1) * 120) * 100) / 100,
      Math.round((32 + (1 - Math.min(Math.max(y, -0.15), 1.15)) * 120) * 100) / 100,
    ]);
    return freeze({ viewBox: '0 0 212 184', start: point(0, 0), end: point(1, 1),
      control1: point(values[0], values[1]), control2: point(values[2], values[3]) });
  }

  function project({ node, interaction, editor = null, authorityKey, editable = false,
    anchor = null, viewportHeight = 576, activeAddress: requestedAddress = null }) {
    const sourceId = text(node?.id);
    const interactionId = text(interaction?.id);
    if (!sourceId || !interactionId || !text(authorityKey)) return null;
    if (editor && (text(editor.nodeId) !== sourceId || text(editor.interactionId) !== interactionId)) return null;
    const canEdit = editable === true && native.getNodeById(sourceId) === node
      && !native.nodeEffectivelyLocked(node);
    const rootRecords = list(interaction.actions);
    const requestedIndex = Number(requestedAddress?.actionIndex ?? editor?.actionIndex ?? 0);
    const activeIndex = Number.isInteger(requestedIndex)
      ? Math.min(Math.max(requestedIndex, 0), rootRecords.length) : 0;
    const requestedBranch = requestedAddress?.branchIndex;
    const branchIndex = requestedBranch === 0 || requestedBranch === 1 ? requestedBranch : null;
    const childIndex = Number(requestedAddress?.branchActionIndex);
    const activeRoot = rootRecords[activeIndex];
    const branchCount = list(activeRoot?.conditionalBlocks?.[branchIndex]?.actions).length;
    const activeAddress = branchIndex !== null && Number.isInteger(childIndex) && childIndex >= 0
      && childIndex <= branchCount
      && native.prototypeInteractionActionType({ actions: activeRoot ? [activeRoot] : [] }) === 'CONDITIONAL'
      ? branchAddress(activeIndex, branchIndex, childIndex) : rootAddress(activeIndex);
    const event = interaction.event || {};
    const triggerType = text(event.interactionType || 'ON_CLICK').toUpperCase();
    const nativeTriggers = native.prototypeTriggerOptionsForSource(node);
    const nativeActions = native.prototypeActionOptionsForSource(node);
    const nativeBranchActions = native.prototypeConditionalBranchActionOptions(node);
    const variableChoices = native.prototypeVariableOptions();
    const collectionChoices = native.prototypeVariableCollectionOptions();
    const animationBehaviors = native.prototypeAnimationBehaviorOptions();
    const playbackBehaviors = native.prototypeMediaPlaybackBehaviorOptions();
    const audioBehaviors = native.prototypeMediaAudioBehaviorOptions();
    const jumpDirections = native.prototypeMediaJumpDirectionOptions();
    const mediaTypes = native.prototypeMediaActionTypes();
    // One coherent native read per catalog scope in this projection. Caches
    // die with project(); no record/catalog authority survives a reread.
    const destinationCatalogs = new Map();
    const modeCatalogs = new Map();
    const animationCatalogs = new Map();
    const videoCatalogs = new Map();
    const readCatalog = (cache, key, read) => {
      if (!cache.has(key)) cache.set(key, read());
      return cache.get(key);
    };
    const destinationChoices = type => readCatalog(destinationCatalogs, type, () => {
      const entries = native.prototypeDestinationOptions(node, type);
      if (!['OVERLAY', 'SWAP_OVERLAY'].includes(type)) return entries;
      return list(entries).map(entry => {
        if (entry?.divider === true) return entry;
        const candidate = native.getNodeById(text(Array.isArray(entry) ? entry[0] : entry?.value));
        if (!candidate || candidate.destinationIsOverlay === true || !native.nodeEffectivelyLocked(candidate)) return entry;
        // This choice needs an incidental destination initialization write.
        // A locked, already-initialized destination can still be referenced.
        return Array.isArray(entry)
          ? { value: entry[0], label: entry[1], disabled: true }
          : { ...entry, disabled: true };
      });
    });
    const modeChoicesFor = id => readCatalog(modeCatalogs, id,
      () => native.prototypeVariableModeOptions(id));
    const animationChoices = id => readCatalog(animationCatalogs, id,
      () => native.prototypeAnimationTargetOptions(node, id));
    const videoChoices = id => readCatalog(videoCatalogs, id,
      () => native.prototypeVideoTargetOptions(node, id));
    const triggerMenu = menu('trigger', nativeTriggers, triggerType);
    const variableLabel = id => text(native.getVariableById(text(id))?.name) || text(id);
    const branchName = address => address.scope === 'branch' ? (address.branchIndex === 0 ? 'Then' : 'Else') : '';
    const fieldSelector = (address, root, branch) => address.scope === 'branch' ? branch : root;
    const noneOptions = (entries, value, emptyLabel = 'None') => optionItems(options([
      { value: '', label: emptyLabel, disabled: true }, ...list(entries).filter(entry =>
        text(Array.isArray(entry) ? entry[0] : entry?.value) !== '' && entry?.divider !== true),
    ], value));

    function actionDto(action, address, count) {
      const isRoot = address.scope === 'root';
      const index = isRoot ? address.actionIndex : address.branchActionIndex;
      const branch = branchName(address);
      const type = text(native.prototypeInteractionActionType({ actions: action ? [action] : [] }));
      const typeLabel = optionLabel(native.PROTOTYPE_ACTION_OPTIONS, type, 'None');
      const target = action?.destinationId ? native.getNodeById(text(action.destinationId)) : null;
      const destinationId = text(target?.id);
      const variant = native.prototypeVariantPropertyParts(target);
      const variable = native.getVariableById(text(action?.variableId)) || null;
      const variableId = text(variable?.id);
      const variableValue = native.prototypeVariableRecordValue(action?.variableValue);
      const variableExpressionLabel = native.prototypeVariableExpressionLabel(action?.variableValue,
        { resolveVariableName: variableLabel });
      const collection = native.getVariableCollectionById(text(action?.variableCollectionId)) || null;
      const collectionId = text(collection?.id);
      const mode = list(collection?.modes).find(entry =>
        text(entry?.id || entry?.modeId) === text(action?.variableModeId)) || null;
      const modeId = text(mode?.id || mode?.modeId);
      const modeChoices = modeChoicesFor(collectionId);
      const animationTargetId = text(action?.animationTimelineDefId);
      const animationTarget = native.getNodeById(animationTargetId);
      const animationTargets = animationChoices(animationTargetId);
      const animationBehavior = text(action?.animationTimelineAction || 'TOGGLE_PLAY_PAUSE').toUpperCase();
      const animationSeconds = number(action?.animationSkipToTime);
      const mediaTarget = native.prototypeMediaTargetNode(action, node);
      const mediaTargetId = text(mediaTarget?.id);
      const videoTargets = videoChoices(mediaTargetId);
      const mediaBehavior = text(action?.mediaAction).toUpperCase();
      const mediaBehaviors = type === 'PLAY_PAUSE_MEDIA' ? playbackBehaviors : audioBehaviors;
      const mediaBehaviorMenu = type === 'PLAY_PAUSE_MEDIA' ? 'media-playback-behavior' : 'media-audio-behavior';
      const mediaSeconds = number(action?.mediaSkipToTime);
      const offsetSeconds = Math.max(number(action?.mediaSkipByAmount), 0);
      const transitionType = text(action?.transitionType || 'INSTANT_TRANSITION').toUpperCase();
      const transitionValue = text(native.prototypeTransitionMenuValue(transitionType));
      const transitionOptions = native.prototypeTransitionOptions(type);
      const directions = native.prototypeTransitionDirectionOptions(transitionType);
      const easing = text(action?.easingType || 'OUT_CUBIC').toUpperCase();
      const easingLabel = optionLabel(native.PROTOTYPE_EASING_OPTIONS, easing,
        text(native.prototypeSpringEasingLabel(easing)) || 'Ease out');
      const springLabel = text(native.prototypeSpringEasingLabel(easing));
      const springParameters = native.prototypeSpringParameters(action);
      const spring = springLabel ? freeze({ label: springLabel, parameters: springParameters ? freeze({
        mass: number(springParameters.mass), stiffness: number(springParameters.stiffness),
        damping: number(springParameters.damping), initialVelocity: number(springParameters.initialVelocity),
      }) : null }) : null;
      const durationMs = Math.min(Math.max(Math.round((number(action?.transitionDuration) || 0.3) * 1000), 1), 10000);
      const curveValues = native.prototypeEasingFunction(action);
      const bezier = freeze([number(curveValues[0]), number(curveValues[1]), number(curveValues[2]), number(curveValues[3])]);
      const overlaySettings = target ? native.prototypeOverlaySettings(target) : null;
      const position = text(native.normalizedPrototypeOverlayPositionType(target));
      const backgroundHex = text(native.rgbaToHex(overlaySettings?.backgroundColor || 'rgba(0,0,0,.25)'));
      const colorParts = native.rgbaParts(overlaySettings?.backgroundColor || 'rgba(0,0,0,.25)');
      const backgroundOpacity = text(Math.round(Math.min(Math.max(number(colorParts?.a), 0), 1) * 100));
      const backgroundEnabled = overlaySettings?.backgroundType === 'SOLID_COLOR';
      const hasDestination = ['NAVIGATE', 'SWAP_STATE', 'SCROLL_TO', 'OVERLAY', 'SWAP_OVERLAY'].includes(type);
      const usesState = ['NAVIGATE', 'OVERLAY', 'SWAP_OVERLAY', 'SWAP_STATE'].includes(type);
      const legacy = usesState && native.prototypeInteractionUsesLegacyStateManagement(interaction) === true;
      const resetScrollAvailable = usesState && native.prototypeResetScrollPositionAuthoringAvailable(action,
        { legacyStateManagement: legacy }) === true;
      const resetVideoAvailable = usesState && (native.prototypeResetVideoStateAvailable(action) === true
        || (legacy && ['NAVIGATE', 'SWAP_STATE'].includes(text(action?.navigationType).toUpperCase())
          && videoChoices('').length > 0));
      const overlayAnimated = ['OVERLAY', 'SWAP_OVERLAY'].includes(type)
        && native.prototypeOverlayAnimatedTransition(action) === true;
      const animated = overlayAnimated || (['NAVIGATE', 'SWAP_STATE'].includes(type)
        && native.prototypeAnimatedTransition(action) === true);
      const scrollAnimated = type === 'SCROLL_TO' && transitionType === 'SCROLL_ANIMATE';
      const advancedVisible = isRoot && hasDestination && !!target;
      const overlayEditable = canEdit && !!target && !native.nodeEffectivelyLocked(target);
      const animationVisible = ['PLAY_PAUSE_ANIMATION', 'SET_PLAYHEAD'].includes(type);
      const mediaVisible = mediaTypes.has(type);
      const customBezier = animated && easing === 'CUSTOM_CUBIC';
      const conditionVisible = isRoot && type === 'CONDITIONAL';
      const actionOptions = isRoot ? optionItems(options(nativeActions, type, 'action'))
        : noneOptions(nativeBranchActions, type);
      const menus = freeze({
        trigger: triggerMenu,
        action: menu('action', isRoot ? nativeActions : nativeBranchActions, type),
        destination: menu('destination', destinationChoices(type), destinationId),
        transition: menu('transition', transitionOptions, transitionValue),
        easing: menu('easing', native.PROTOTYPE_EASING_OPTIONS, easing),
        'overlay-position': menu('overlay-position', native.PROTOTYPE_OVERLAY_POSITION_OPTIONS, position),
        variable: menu('variable', variableChoices, variableId),
        'variable-collection': menu('variable-collection', collectionChoices, collectionId),
        'variable-mode': menu('variable-mode', modeChoices, modeId),
        'animation-target': menu('animation-target', animationTargets, animationTargetId),
        'animation-behavior': menu('animation-behavior', animationBehaviors, animationBehavior),
        'media-target': menu('media-target', videoTargets, mediaTargetId),
        'media-playback-behavior': menu('media-playback-behavior', playbackBehaviors, mediaBehavior),
        'media-audio-behavior': menu('media-audio-behavior', audioBehaviors, mediaBehavior),
        'media-jump-direction': menu('media-jump-direction', jumpDirections, mediaBehavior),
      });
      const field = (root, child) => fieldSelector(address, root, child);
      const label = (root, child) => isRoot ? root : `${branch} ${child}`;
      let condition = null;
      if (conditionVisible) {
        const parts = native.prototypeConditionalConditionParts(action);
        const conditionVariable = parts.variable || null;
        const conditionVariableId = text(conditionVariable?.id);
        const conditionOperator = text(parts.operator);
        const branches = freeze([0, 1].map(branchIndex => {
          const childRecords = list(action?.conditionalBlocks?.[branchIndex]?.actions);
          const children = freeze(childRecords.map((child, childIndex) => actionDto(child,
            branchAddress(address.actionIndex, branchIndex, childIndex), childRecords.length)));
          const appendAddress = branchAddress(address.actionIndex, branchIndex, childRecords.length);
          return freeze({ branchIndex, label: branchIndex === 0 ? 'Then' : 'Else', rootAddress: address,
            appendAddress, actions: children, appendAction: actionDto(null, appendAddress, childRecords.length),
            canAdd: canEdit && text(action?.connectionType).toUpperCase() === 'CONDITIONAL',
            emptyLabel: 'No actions', selector: 'data-prototype-conditional-branch',
            addSelector: 'data-prototype-conditional-branch-add' });
        }));
        condition = freeze({ visible: true, address,
          variableId: conditionVariableId, variableLabel: text(conditionVariable?.name) || 'None',
          variable: control(true, canEdit, 'Condition variable', 'data-prototype-conditional-variable'),
          variableOptions: noneOptions(variableChoices.filter(entry =>
            native.variableResolvedType(native.getVariableById(text(entry.value))) !== 'COLOR'), conditionVariableId),
          operator: conditionOperator,
          operatorControl: control(!!conditionVariable, canEdit, 'Condition operator', 'data-prototype-conditional-operator'),
          operatorOptions: noneOptions(native.prototypeConditionalOperatorOptions(conditionVariable), conditionOperator, 'Operator'),
          value: valueControl(!!conditionVariable, canEdit, conditionVariable, parts.value, '',
            'Condition value', 'data-prototype-conditional-value'), branches });
      }
      const detailHeight = condition ? 85 + condition.branches.reduce((sum, branch) =>
        sum + 36 + (branch.actions.length
          ? branch.actions.reduce((height, child) => height + child.detailHeight + 32, 0) : 32), 0)
        : Math.max(number(native.prototypeInteractionActionEditorHeight(action, { includeActionRow: false })), 0);
      return freeze({ address, type, label: typeLabel,
        summary: text(native.prototypeInteractionActionLabel({ actions: action ? [action] : [] })),
        icon: text(native.PROTOTYPE_ACTION_ICON_NAMES.get(type)) || 'prototypeTriggerNone',
        draft: !action, active: isRoot ? address.actionIndex === activeAddress.actionIndex : sameAddress(address, activeAddress), count,
        canSelect: isRoot, canRemove: canEdit && !!action,
        canMoveUp: canEdit && !!action && index > 0,
        canMoveDown: canEdit && !!action && index < count - 1,
        canDrag: canEdit && isRoot && !!action,
        actionControl: control(true, canEdit, isRoot ? 'Action' : `${branch} action ${index + 1}`,
          isRoot ? 'data-prototype-interaction-menu' : 'data-prototype-conditional-branch-action'),
        actionOptions,
        selectors: freeze({
          card: isRoot ? 'data-prototype-interaction-action-index' : 'data-prototype-conditional-branch-action-card',
          select: isRoot ? 'data-prototype-interaction-action-select' : 'data-prototype-conditional-branch-action',
          drag: isRoot ? 'data-prototype-interaction-action-drag' : '',
          drop: isRoot ? 'data-prototype-interaction-action-drop-index' : '',
          move: isRoot ? 'data-prototype-interaction-action-move' : 'data-prototype-conditional-branch-action-move',
          remove: isRoot ? 'data-prototype-interaction-action-remove' : 'data-prototype-conditional-branch-action-remove',
          actionIndex: isRoot ? 'data-prototype-interaction-action-index' : 'data-prototype-conditional-branch-action-index',
        }), menus,
        link: freeze({ ...control(type === 'URL', canEdit, 'Link',
          field('data-prototype-interaction-link', 'data-prototype-conditional-branch-link')),
          value: text(action?.url), placeholder: 'example.com', openInNewTab: action?.openInNewTab !== false,
          newTabControl: control(isRoot && type === 'URL', canEdit, 'Open in new tab', 'data-prototype-interaction-open-in-new-tab') }),
        variable: freeze({ ...control(type === 'SET_VARIABLE', canEdit, label('Target', 'variable'),
          field('data-prototype-interaction-menu', 'data-prototype-conditional-branch-variable')),
          id: variableId, name: text(variable?.name) || 'None',
          options: isRoot ? optionItems(menus.variable.entries) : noneOptions(variableChoices, variableId),
          value: valueControl(type === 'SET_VARIABLE' && !!variable, canEdit, variable, variableValue,
            variableExpressionLabel, label('Variable value', 'variable value'),
            field('data-prototype-interaction-variable-value', 'data-prototype-conditional-branch-variable-value')) }),
        variableMode: freeze({ visible: type === 'SET_VARIABLE_MODE', collectionId,
          collectionLabel: text(collection?.name) || 'None',
          collection: control(type === 'SET_VARIABLE_MODE', canEdit, label('Collection', 'collection'),
            field('data-prototype-interaction-menu', 'data-prototype-conditional-branch-collection')),
          collectionOptions: isRoot ? optionItems(menus['variable-collection'].entries) : noneOptions(collectionChoices, collectionId),
          modeId, modeLabel: text(mode?.name) || 'None',
          mode: control(type === 'SET_VARIABLE_MODE' && !!collection, canEdit, label('Mode', 'mode'),
            field('data-prototype-interaction-menu', 'data-prototype-conditional-branch-mode')),
          modeOptions: isRoot ? optionItems(menus['variable-mode'].entries) : noneOptions(modeChoices, modeId) }),
        animation: freeze({ visible: animationVisible, targetId: animationTargetId,
          targetLabel: text(animationTarget?.name) || 'None',
          target: control(animationVisible, canEdit, label('Animation', 'animation'),
            field('data-prototype-interaction-menu', 'data-prototype-conditional-branch-animation-target')),
          targets: isRoot ? optionItems(menus['animation-target'].entries) : noneOptions(animationTargets, animationTargetId),
          behavior: animationBehavior, behaviorLabel: optionLabel(animationBehaviors, animationBehavior, 'Toggle'),
          behaviorControl: control(type === 'PLAY_PAUSE_ANIMATION', canEdit, label('Behavior', 'animation behavior'),
            field('data-prototype-interaction-menu', 'data-prototype-conditional-branch-animation-behavior')),
          behaviors: isRoot ? optionItems(menus['animation-behavior'].entries) : noneOptions(animationBehaviors, animationBehavior),
          playhead: freeze({ ...control(type === 'SET_PLAYHEAD', canEdit, label('Timestamp', 'playhead timestamp'),
            field('data-prototype-interaction-playhead-time', 'data-prototype-conditional-branch-playhead-time'), 'decimal'),
            value: text(native.formatMotionPrototypeTimestamp(action?.animationSkipToTime)), seconds: animationSeconds }) }),
        media: freeze({ visible: mediaVisible, targetId: mediaTargetId,
          targetLabel: mediaTargetId === sourceId ? 'This video' : text(mediaTarget?.name) || 'None',
          targetIsSource: mediaTargetId === sourceId,
          target: control(mediaVisible, canEdit, label('Video', 'video'),
            field('data-prototype-interaction-menu', 'data-prototype-conditional-branch-media-target')),
          targets: isRoot ? optionItems(menus['media-target'].entries) : noneOptions(videoTargets, mediaTargetId),
          behavior: mediaBehavior, behaviorLabel: optionLabel(mediaBehaviors, mediaBehavior, 'Toggle'), behaviorMenu: mediaBehaviorMenu,
          behaviorControl: control(['PLAY_PAUSE_MEDIA', 'MUTE_UNMUTE_MEDIA'].includes(type), canEdit, label('Behavior', 'media behavior'),
            field('data-prototype-interaction-menu', 'data-prototype-conditional-branch-media-behavior')),
          behaviors: isRoot ? optionItems(menus[mediaBehaviorMenu].entries) : noneOptions(mediaBehaviors, mediaBehavior),
          timestamp: freeze({ ...control(type === 'SET_MEDIA_TIME', canEdit, label('Timestamp to set to', 'media timestamp'),
            field('data-prototype-interaction-media-time', 'data-prototype-conditional-branch-media-time'), 'decimal'),
            value: text(native.formatPrototypeMediaTimestamp(action?.mediaSkipToTime)), seconds: mediaSeconds }),
          direction: mediaBehavior, directionLabel: optionLabel(jumpDirections, mediaBehavior, 'Forward'),
          directionControl: control(type === 'JUMP_MEDIA_TIME', canEdit, label('Direction', 'media direction'),
            field('data-prototype-interaction-menu', 'data-prototype-conditional-branch-media-behavior')),
          directions: isRoot ? optionItems(menus['media-jump-direction'].entries) : noneOptions(jumpDirections, mediaBehavior),
          offset: freeze({ ...control(type === 'JUMP_MEDIA_TIME', canEdit,
            isRoot ? `Duration to jump ${mediaBehavior === 'SKIP_BACKWARD' ? 'backward' : 'forward'}` : `${branch} media jump offset`,
            field('data-prototype-interaction-media-skip-amount', 'data-prototype-conditional-branch-media-skip-amount'), 'decimal'),
            value: isRoot ? `${offsetSeconds}s` : text(offsetSeconds), seconds: offsetSeconds, unit: isRoot ? '' : 's' }) }),
        destination: freeze({ ...control(hasDestination, canEdit,
          isRoot ? type === 'SWAP_STATE' ? text(variant?.property) : 'Destination' : `${branch} destination`,
          field('data-prototype-interaction-menu', 'data-prototype-conditional-branch-destination')),
          id: destinationId, name: text(target?.name) || 'None',
          valueLabel: type === 'SWAP_STATE' ? text(variant?.value) : text(target?.name) || 'None',
          rowLabel: isRoot && ['OVERLAY', 'SWAP_OVERLAY'].includes(type) ? 'Overlay'
            : isRoot && type === 'SWAP_STATE' ? text(variant?.property) : 'Destination',
          exists: !!target, variantProperty: text(variant?.property), variantValue: text(variant?.value),
          options: isRoot ? optionItems(menus.destination.entries) : noneOptions(destinationChoices(type), destinationId) }),
        overlay: freeze({ visible: advancedVisible && type === 'OVERLAY', position,
          positionLabel: optionLabel(native.PROTOTYPE_OVERLAY_POSITION_OPTIONS, position, 'Centered'),
          positionControl: control(advancedVisible && type === 'OVERLAY', overlayEditable, 'Position', 'data-prototype-interaction-menu'),
          positions: optionItems(menus['overlay-position'].entries), closeOutside: overlaySettings?.closeOnClickOutside === true,
          closeOutsideControl: control(advancedVisible && type === 'OVERLAY', overlayEditable, 'Close when clicking outside', 'data-prototype-overlay-close-outside'),
          backgroundEnabled,
          backgroundControl: control(advancedVisible && type === 'OVERLAY', overlayEditable, 'Background', 'data-prototype-overlay-background-enabled'),
          backgroundHex,
          color: control(advancedVisible && type === 'OVERLAY' && backgroundEnabled, overlayEditable, 'Overlay background color', 'data-prototype-overlay-background-color'),
          backgroundOpacity,
          opacity: control(advancedVisible && type === 'OVERLAY' && backgroundEnabled, overlayEditable, 'Overlay background opacity', 'data-prototype-overlay-background-opacity', 'decimal') }),
        transition: freeze({ visible: advancedVisible, type: transitionType, menuValue: transitionValue,
          label: text(native.prototypeTransitionLabel(transitionType, type)),
          control: control(advancedVisible, canEdit, 'Animation', 'data-prototype-interaction-menu'),
          options: optionItems(menus.transition.entries), direction: transitionType,
          directionControl: control(advancedVisible && directions.length > 0, canEdit, 'Direction', 'data-prototype-transition-direction'),
          directions: optionItems(options(directions, transitionType)),
          matchingLayers: native.prototypeTransitionShouldSmartAnimate(action) === true,
          matchingControl: control(advancedVisible && native.prototypeTransitionCanAnimateMatchingLayers(action) === true,
            canEdit, 'Animate matching layers', 'data-prototype-transition-smart-animate'),
          animated, overlayAnimated, scrollAnimated, easing, easingLabel, spring,
          easingControl: control(advancedVisible && (animated || scrollAnimated), canEdit,
            scrollAnimated ? 'Curve' : customBezier ? 'Custom bezier' : 'Easing', 'data-prototype-interaction-menu'),
          easings: optionItems(menus.easing.entries),
          duration: freeze({ ...control(advancedVisible && (animated || scrollAnimated), canEdit,
            scrollAnimated ? 'Duration' : 'Easing duration', 'data-prototype-interaction-duration', 'numeric'),
            value: `${durationMs}ms`, milliseconds: durationMs }), customBezier, bezier,
          bezierInput: freeze({ ...control(advancedVisible && customBezier, canEdit, 'Bezier', 'data-prototype-interaction-easing-function'),
            value: text(native.prototypeEasingFunctionInputValue(action)) }),
          flipControl: control(advancedVisible && customBezier, canEdit, 'Flip curve', 'data-prototype-interaction-easing-flip'),
          graph: graph(bezier), previewVisible: advancedVisible && animated, previewType: transitionType }),
        resetState: freeze({ visible: advancedVisible && usesState,
          canExpand: advancedVisible && (resetScrollAvailable || resetVideoAvailable), legacy,
          resetScroll: native.prototypeActionResetsScrollPosition(action) === true,
          scrollControl: control(advancedVisible && resetScrollAvailable, canEdit, 'Reset scroll position', 'data-prototype-interaction-reset-scroll-position'),
          resetVideo: action?.resetVideoPosition === true,
          videoControl: control(advancedVisible && resetVideoAvailable, canEdit, 'Reset video states', 'data-prototype-interaction-reset-video-state'),
          canUpdate: canEdit && advancedVisible && legacy,
          updateSelector: 'data-prototype-interaction-state-update', toggleSelector: 'data-prototype-interaction-state-toggle',
          legacyMessage: 'Old state management in use.', helpUrl: 'https://help.figma.com/hc/articles/14397859494295' }),
        condition, detailHeight });
    }

    const rootActions = freeze(rootRecords.map((action, index) => actionDto(action, rootAddress(index), rootRecords.length)));
    const appendAction = actionDto(null, rootAddress(rootRecords.length), rootRecords.length);
    const activeAction = rootActions[activeIndex] || appendAction;
    const keyboardLabel = text(native.prototypeKeyboardTriggerValueLabel(event));
    const trigger = freeze({ value: triggerType,
      label: text(native.prototypeTriggerEditorLabelForType(triggerType)),
      icon: text(native.PROTOTYPE_TRIGGER_ICON_NAMES.get(triggerType)) || 'prototypeTriggerClick', menu: triggerMenu,
      keyboard: freeze({ ...control(triggerType === 'ON_KEY_DOWN', canEdit,
        `Keyboard shortcut. ${keyboardLabel}. Press a key or key combination to change.`, 'data-prototype-keyboard-capture'),
        value: keyboardLabel, triggerDevice: text(event.keyTrigger?.triggerDevice || 'KEYBOARD'),
        keyCodes: freeze(list(event.keyTrigger?.keyCodes).filter(value => typeof value === 'number' && Number.isFinite(value))),
        title: 'Press a key or key combination' }),
      delay: freeze({ ...control(triggerType === 'AFTER_TIMEOUT', canEdit, 'After delay timeout', 'data-prototype-interaction-after-delay', 'decimal'),
        value: text(native.prototypeAfterDelayInputValue(event.transitionTimeout)), seconds: number(event.transitionTimeout) }),
      mediaHit: freeze({ ...control(triggerType === 'ON_MEDIA_HIT', canEdit, 'Video hit time', 'data-prototype-interaction-media-hit-time', 'decimal'),
        value: text(native.formatPrototypeMediaTimestamp(event.mediaHitTime)), seconds: number(event.mediaHitTime) }),
    });
    const catalog = (entries, displayed, activeValue, iconMap, kind) => {
      const byValue = new Map(list(displayed).filter(entry => entry?.divider !== true).map(entry => [text(entry.value), entry]));
      return optionItems(options(entries.map(([value, label]) => ({ value, label: kind === 'trigger'
        ? native.prototypeTriggerEditorLabelForType(value) : label,
        icon: iconMap.get(value), disabled: !byValue.has(text(value)) || byValue.get(text(value))?.disabled === true,
      })), activeValue, kind, new Set(byValue.keys())));
    };
    const selectedMatching = list(editor?.matchingTargets).length > 1;
    const matchingCount = selectedMatching ? list(editor.matchingTargets).length
      : list(native.prototypeMatchingInteractionTargetsForEditor(editor || { nodeId: sourceId, interactionId })).length;
    const rootEntries = rootActions.length + (activeIndex === rootActions.length ? 1 : 0);
    const extraTriggerHeight = trigger.keyboard.visible || trigger.delay.visible || trigger.mediaHit.visible ? 32 : 0;
    // Expansion/add-card draft height belongs to UI state; this is the native
    // collapsed estimate, and the host measures its committed React element.
    const usesStateForEstimate = ['NAVIGATE', 'OVERLAY', 'SWAP_OVERLAY', 'SWAP_STATE'].includes(activeAction.type);
    const stateHeight = usesStateForEstimate ? activeAction.resetState.legacy ? 97 : 36 : 0;
    const estimatedHeight = 40 + 8 + 32 + extraTriggerHeight + (rootEntries > 1 ? 10 + 34 * rootEntries : 0)
      + 17 + 32 + activeAction.detailHeight + (activeAction.transition.overlayAnimated ? 49 : 0)
      + (activeAction.transition.animated ? 122 : 0)
      + (activeAction.transition.customBezier ? 216 : 0) + stateHeight + 8;
    const maxHeight = Math.min(Math.max(number(viewportHeight, 576) - 24, 180), 552);
    const canvasX = literal(anchor?.canvasX ?? editor?.anchorCanvasX);
    const canvasY = literal(anchor?.canvasY ?? editor?.anchorCanvasY);
    const usesCanvas = typeof canvasX === 'number' && typeof canvasY === 'number';
    return freeze({ authorityKey: text(authorityKey), sourceId, interactionId,
      editable: canEdit, provisional: editor?.provisional === true,
      activeAddress, trigger, rootActions, appendAction, activeAction, menus: activeAction.menus,
      catalogs: freeze({ triggers: catalog(native.PROTOTYPE_TRIGGER_OPTIONS, nativeTriggers, triggerType,
        native.PROTOTYPE_TRIGGER_ICON_NAMES, 'trigger'),
      actions: catalog(native.PROTOTYPE_ACTION_OPTIONS, nativeActions, activeAction.type,
        native.PROTOTYPE_ACTION_ICON_NAMES, 'action') }),
      matching: freeze({ count: matchingCount, selected: selectedMatching,
        canSelect: !selectedMatching && matchingCount > 1,
        label: `Select ${matchingCount} matching interactions`, selector: 'data-prototype-interaction-select-matching' }),
      canAdd: canEdit,
      layout: freeze({ anchorKind: usesCanvas ? 'canvas' : 'inspector', canvasX: usesCanvas ? canvasX : null,
        canvasY: usesCanvas ? canvasY : null, width: 242, estimatedHeight, maxHeight,
        scrollable: estimatedHeight > maxHeight, legacyState: usesStateForEstimate && activeAction.resetState.legacy }),
      selectors: freeze({ dialog: 'data-prototype-interaction-editor',
        canvasAnchor: 'data-prototype-interaction-editor-canvas-anchor', close: 'data-prototype-interaction-editor-close',
        add: 'data-prototype-interaction-action-add', actionStack: 'data-prototype-interaction-action-stack' }),
    });
  }
  return freeze({ project });
}
