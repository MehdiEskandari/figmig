import { createPrototypeReactQaFixture } from './editor-prototype-react-qa-fixture.mjs';

export const INTERACTION_QA_IDS = Object.freeze({
  source: 'qa-frame-a', url: 'qa-interaction-url', ordered: 'qa-interaction-ordered',
  conditional: 'qa-interaction-conditional', overlay: 'qa-interaction-overlay',
  delay: 'qa-interaction-delay', keyboard: 'qa-interaction-keyboard',
  variable: 'qa-interaction-variable', mode: 'qa-interaction-mode', media: 'qa-interaction-media',
  overlayConfig: 'qa-interaction-overlay-config', overlayTarget: 'qa-overlay-target', transition: 'qa-interaction-transition',
  flowSource: 'qa-empty', flow: 'qa-interaction-first-flow', number: 'qa-variable-number',
  boolean: 'qa-variable-boolean', collection: 'qa-variable-collection',
  animation: 'qa-interaction-animation', playhead: 'qa-interaction-playhead',
  motionA: 'qa-direct', motionB: 'qa-beta-child', variantSource: 'qa-variant',
  variantAlt: 'qa-variant-alt', variantFinal: 'qa-variant-final', variantSwap: 'qa-interaction-variant-swap',
  swapOverlay: 'qa-interaction-swap-overlay', playback: 'qa-interaction-playback',
  audio: 'qa-interaction-audio', jump: 'qa-interaction-jump', videoAlt: 'qa-video-alt',
  mediaTrigger: 'qa-interaction-media-trigger', overlayLocked: 'qa-interaction-overlay-locked',
  overlayPlain: 'qa-interaction-overlay-plain', overlayPlainTarget: 'qa-overlay-plain-target',
  legacyState: 'qa-interaction-legacy-state',
});
const literal = numberValue => ({ type: 'FLOAT', resolvedType: 'FLOAT', numberValue });
export const interactionQaCondition = (id, type, value, operator = 'EQUALS') => ({
  type: 'EXPRESSION', resolvedType: 'BOOLEAN', expression: { function: operator,
    arguments: [{ type: 'ALIAS', resolvedType: type, aliasId: id },
      type === 'BOOLEAN' ? { type: 'BOOLEAN', resolvedType: 'BOOLEAN', boolValue: value } : literal(value)] },
});

/** Extension of the established private manifest. These records are fixture
 * inputs only; this module cannot write to an editor or acknowledge a command. */
export function createPrototypeInteractionReactQaFixture() {
  const fixture = createPrototypeReactQaFixture(), ids = INTERACTION_QA_IDS;
  const source = fixture.nodes.find(node => node.id === ids.source);
  const interaction = (id, actions, event = { interactionType: 'ON_CLICK' }) => ({ id,
    stateManagementVersion: 1, event, actions, qaInteractionPrivate: { keep: [id, 17, true] } });
  const url = (suffix, extra = {}) => ({ connectionType: 'URL', url: `https://example.test/${suffix}`,
    openInNewTab: false, qaActionPrivate: { keep: suffix }, ...extra });
  source.prototypeInteractions.push(
    interaction(ids.url, [url('original')]),
    interaction(ids.ordered, [url('first'), { connectionType: 'BACK', qaActionPrivate: 'second' },
      { connectionType: 'CLOSE', qaActionPrivate: 'third' }]),
    interaction(ids.conditional, [{ connectionType: 'CONDITIONAL', qaActionPrivate: { keep: 'root' },
      conditionalBlocks: [
        { condition: interactionQaCondition(ids.number, 'FLOAT', 2.5),
          actions: [url('then'), { connectionType: 'BACK', qaActionPrivate: 'then-second' }],
          qaBranchPrivate: { keep: 'Then' } },
        { actions: [url('else'), { connectionType: 'CLOSE', qaActionPrivate: 'else-second' }],
          qaBranchPrivate: { keep: 'Else' } },
      ] }]),
    interaction(ids.overlay, [{ connectionType: 'INTERNAL_NODE', navigationType: 'OVERLAY',
      transitionType: 'INSTANT_TRANSITION', transitionDuration: 0,
      qaActionPrivate: { keep: 'overlay-before-destination' } }]),
    interaction(ids.delay, [{ connectionType: 'BACK', qaActionPrivate: 'delay' }],
      { interactionType: 'AFTER_TIMEOUT', transitionTimeout: 0.8 }),
    interaction(ids.keyboard, [{ connectionType: 'BACK', qaActionPrivate: 'keyboard' }],
      { interactionType: 'ON_KEY_DOWN', keyTrigger: { keyCodes: [13], triggerDevice: 'KEYBOARD' } }),
    interaction(ids.variable, [{ connectionType: 'SET_VARIABLE', variableId: ids.number,
      variableValue: literal(2.5), qaActionPrivate: { keep: 'variable' } }]),
    interaction(ids.mode, [{ connectionType: 'SET_VARIABLE_MODE', variableCollectionId: ids.collection,
      variableModeId: 'qa-mode-light', qaActionPrivate: { keep: 'mode' } }]),
    interaction(ids.media, [{ connectionType: 'UPDATE_MEDIA_RUNTIME', destinationId: 'qa-video',
      mediaAction: 'SKIP_TO', mediaSkipToTime: 1.25, qaActionPrivate: { keep: 'media' } }]),
    interaction(ids.overlayConfig, [{ connectionType: 'INTERNAL_NODE', navigationType: 'OVERLAY',
      destinationId: ids.overlayTarget, transitionType: 'INSTANT_TRANSITION', transitionDuration: 0,
      qaActionPrivate: { keep: 'existing-overlay' } }]),
    interaction(ids.transition, [{ connectionType: 'INTERNAL_NODE', navigationType: 'NAVIGATE',
      destinationId: 'qa-frame-b', transitionType: 'DISSOLVE', transitionDuration: 0.3,
      easingType: 'CUSTOM_CUBIC', easingFunction: [0.25, 0.1, 0.25, 1], resetVideoPosition: false,
      qaActionPrivate: { keep: 'animated-transition' } }]),
    interaction(ids.animation, [{ animationTimelineAction: 'TOGGLE_PLAY_PAUSE', animationTimelineDefId: ids.motionA,
      qaActionPrivate: { keep: 'animation-action' } }]),
    interaction(ids.playhead, [{ animationTimelineAction: 'SET_PLAYHEAD', animationTimelineDefId: ids.motionA,
      animationSkipToTime: 1.234567, qaActionPrivate: { keep: 'playhead-action' } }]),
    interaction(ids.playback, [{ connectionType: 'UPDATE_MEDIA_RUNTIME', destinationId: 'qa-video',
      mediaAction: 'TOGGLE_PLAY_PAUSE', qaActionPrivate: { keep: 'playback-action' } }]),
    interaction(ids.audio, [{ connectionType: 'UPDATE_MEDIA_RUNTIME', destinationId: 'qa-video',
      mediaAction: 'TOGGLE_MUTE_UNMUTE', qaActionPrivate: { keep: 'audio-action' } }]),
    interaction(ids.jump, [{ connectionType: 'UPDATE_MEDIA_RUNTIME', destinationId: 'qa-video',
      mediaAction: 'SKIP_FORWARD', mediaSkipByAmount: 5, qaActionPrivate: { keep: 'jump-action' } }]),
    interaction(ids.swapOverlay, [{ connectionType: 'INTERNAL_NODE', navigationType: 'SWAP',
      transitionType: 'INSTANT_TRANSITION', transitionDuration: 0, qaActionPrivate: { keep: 'swap-overlay-action' } }]),
    interaction(ids.overlayLocked, [{ connectionType: 'INTERNAL_NODE', navigationType: 'OVERLAY', destinationId: 'qa-locked',
      transitionType: 'INSTANT_TRANSITION', transitionDuration: 0, qaActionPrivate: { keep: 'locked-overlay-reference' } }]),
    interaction(ids.overlayPlain, [{ connectionType: 'INTERNAL_NODE', navigationType: 'OVERLAY', destinationId: ids.overlayPlainTarget,
      transitionType: 'INSTANT_TRANSITION', transitionDuration: 0, qaActionPrivate: { keep: 'plain-overlay-reference' } }]),
  );
  const legacyState = interaction(ids.legacyState, [{ connectionType: 'INTERNAL_NODE', navigationType: 'NAVIGATE',
    destinationId: 'qa-frame-b', transitionType: 'DISSOLVE', transitionDuration: 0.3, resetVideoPosition: false,
    qaActionPrivate: { keep: 'legacy-state-action' } }]);
  // Native legacy eligibility means a missing/noninteger version, not zero.
  delete legacyState.stateManagementVersion;
  source.prototypeInteractions.push(legacyState);
  const overlayTarget = structuredClone(fixture.nodes.find(node => node.id === 'qa-empty'));
  Object.assign(overlayTarget, { id: ids.overlayTarget, name: 'Initialized overlay target', x: 680, y: 405,
    width: 100, localWidth: 100, sort_index: 6, childCount: 0,
    localTransform: { m00: 1, m01: 0, m02: 680, m10: 0, m11: 1, m12: 405 },
    absoluteTransform: { m00: 1, m01: 0, m02: 680, m10: 0, m11: 1, m12: 405 },
    qaPrivate: { owner: ids.overlayTarget, nested: { keep: ['overlay-target', 3, true] } },
    destinationIsOverlay: true, overlayPositionType: 'CENTER', overlayBackgroundInteraction: 'NONE',
    overlayBackgroundAppearance: { backgroundType: 'SOLID_COLOR', backgroundColor: 'rgba(0, 0, 0, 0.25)',
      qaAppearancePrivate: { keep: 'appearance' } },
  });
  fixture.nodes.push(overlayTarget);
  fixture.pages.find(page => page.id === 'qa-page').topLevelIds.push(ids.overlayTarget);
  fixture.pages.find(page => page.id === 'qa-page').nodeCount++;
  const plainOverlay = structuredClone(overlayTarget);
  Object.assign(plainOverlay, { id: ids.overlayPlainTarget, name: 'Overlay without background',
    x: 680, y: 550, width: 100, height: 50, localWidth: 100, localHeight: 50,
    localTransform: { m00: 1, m01: 0, m02: 680, m10: 0, m11: 1, m12: 550 },
    absoluteTransform: { m00: 1, m01: 0, m02: 680, m10: 0, m11: 1, m12: 550 }, sort_index: 7,
    qaPrivate: { owner: ids.overlayPlainTarget, nested: { keep: ['plain-overlay', 3, true] } },
    overlayBackgroundAppearance: { backgroundType: 'NONE', backgroundColor: 'rgba(0, 0, 0, 0.25)', qaAppearancePrivate: { keep: 'plain' } },
  });
  fixture.nodes.push(plainOverlay);
  Object.assign(fixture.nodes.find(node => node.id === 'qa-locked'), { destinationIsOverlay: true,
    overlayPositionType: 'CENTER', overlayBackgroundInteraction: 'NONE',
    overlayBackgroundAppearance: { backgroundType: 'SOLID_COLOR', backgroundColor: 'rgba(32, 32, 32, 0.5)', qaAppearancePrivate: { keep: 'locked' } },
  });
  const originalVideo = fixture.nodes.find(node => node.id === 'qa-video');
  originalVideo.prototypeInteractions = [interaction(ids.mediaTrigger, [{ connectionType: 'BACK', qaActionPrivate: 'media-trigger' }],
    { interactionType: 'ON_MEDIA_HIT', mediaHitTime: 1.25 })];
  const videoAlt = structuredClone(originalVideo);
  Object.assign(videoAlt, { id: ids.videoAlt, name: 'Alternate video', x: 65, y: 215, width: 75, height: 35,
    localWidth: 75, localHeight: 35, sort_index: 5, prototypeInteractions: [],
    localTransform: { m00: 1, m01: 0, m02: 25, m10: 0, m11: 1, m12: 175 },
    absoluteTransform: { m00: 1, m01: 0, m02: 65, m10: 0, m11: 1, m12: 215 },
    qaPrivate: { owner: ids.videoAlt, nested: { keep: ['alternate-video', 3, true] } },
  });
  fixture.nodes.push(videoAlt);
  const originalVariant = fixture.nodes.find(node => node.id === ids.variantSource);
  originalVariant.prototypeInteractions = [interaction(ids.variantSwap, [{ connectionType: 'INTERNAL_NODE', navigationType: 'SWAP_STATE',
    destinationId: ids.variantAlt, transitionType: 'SMART_ANIMATE', transitionDuration: 0.3, easingType: 'OUT_CUBIC',
    qaActionPrivate: { keep: 'variant-change' } }])];
  for (const [id, name, x, y, width, height, sort_index] of [
    [ids.variantAlt, 'State=Alternate', 135, 20, 35, 70, 1], [ids.variantFinal, 'State=Final', 20, 100, 100, 25, 2],
  ]) {
    const variant = structuredClone(originalVariant);
    Object.assign(variant, { id, name, x: 490 + x, y: 405 + y, width, height, localWidth: width, localHeight: height,
      sort_index, prototypeInteractions: [],
      localTransform: { m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y },
      absoluteTransform: { m00: 1, m01: 0, m02: 490 + x, m10: 0, m11: 1, m12: 405 + y },
      qaPrivate: { owner: id, nested: { keep: ['variant', 3, true] } },
    }); fixture.nodes.push(variant);
  }
  for (const record of fixture.nodes) record.childCount = fixture.nodes.filter(child => child.parentId === record.id).length;
  for (const page of fixture.pages) {
    page.nodeCount = fixture.nodes.filter(node => node.pageId === page.id).length;
    page.topLevelIds = fixture.nodes.filter(node => node.parentId === page.id).map(node => node.id);
  }
  // A first Navigate connection must create its source Frame's Flow in the
  // same native history step. Leave this Page without a pre-existing Flow.
  for (const node of fixture.nodes.filter(node => node.pageId === 'qa-page')) delete node.prototypeStartingPoint;
  fixture.nodes.find(node => node.id === ids.flowSource).prototypeInteractions = [interaction(ids.flow, [{
    connectionType: 'INTERNAL_NODE', navigationType: 'NAVIGATE', transitionType: 'INSTANT_TRANSITION',
    transitionDuration: 0, qaActionPrivate: { keep: 'first-flow' },
  }])];
  fixture.variableCollections = [{ id: ids.collection, name: 'Private QA variables',
    defaultModeId: 'qa-mode-light', modes: [{ id: 'qa-mode-light', name: 'Light' }, { id: 'qa-mode-dark', name: 'Dark' }],
    qaDefinitionPrivate: { keep: 'collection' } }];
  fixture.variables = [
    { id: ids.number, name: 'QA/Number', collectionId: ids.collection, resolvedType: 'FLOAT',
      values: [{ modeId: 'qa-mode-light', value: literal(2.5) }, { modeId: 'qa-mode-dark', value: literal(7) }],
      scopes: ['ALL_SCOPES'], qaDefinitionPrivate: { keep: 'number' } },
    { id: ids.boolean, name: 'QA/Boolean', collectionId: ids.collection, resolvedType: 'BOOLEAN',
      values: [{ modeId: 'qa-mode-light', value: { type: 'BOOLEAN', resolvedType: 'BOOLEAN', boolValue: true } },
        { modeId: 'qa-mode-dark', value: { type: 'BOOLEAN', resolvedType: 'BOOLEAN', boolValue: false } }],
      scopes: ['ALL_SCOPES'], qaDefinitionPrivate: { keep: 'boolean' } },
  ];
  fixture.meta.interaction_fixture = 'editor-prototype-interaction-atomic-qa-v1';
  return fixture;
}
