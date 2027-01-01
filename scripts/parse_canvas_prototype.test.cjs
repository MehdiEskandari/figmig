const assert = require('node:assert/strict');
const test = require('node:test');

const {
  deriveNodeKind,
  summarizePaint,
  summarizePaintList,
  summarizeHyperlinkFields,
  summarizeInstanceDerived,
  summarizeInstanceOverride,
  summarizePrototypeAction,
  summarizePrototypeEvent,
  summarizePrototypeInteraction,
  summarizePrototypeInteractions,
  summarizePrototypeDevice,
  summarizePrototypeOverlayFields,
  summarizePrototypeStartingPoint,
  summarizePrototypeScrollFields,
  summarizeTextFields,
  summarizeVideoPlayback,
} = require('../parse_canvas.cjs');

test('prototype device preserves the exact page preset identity and aperture size', () => {
  assert.deepEqual(summarizePrototypeDevice({
    type: 'PRESET',
    size: { x: 360, y: 800 },
    presetIdentifier: 'GOOGLE_ANDROID_L_GREY',
    rotation: 'NONE',
  }), {
    type: 'PRESET',
    size: { x: 360, y: 800 },
    presetIdentifier: 'GOOGLE_ANDROID_L_GREY',
    rotation: 'NONE',
  });
  assert.deepEqual(summarizePrototypeDevice({
    type: 'PRESENTATION',
    size: { x: 0, y: 0 },
    rotation: 'NONE',
  }), {
    type: 'PRESENTATION',
    size: { x: 0, y: 0 },
    rotation: 'NONE',
  });
});

test('resize-to-fit Figma frames decode as non-clipping groups', () => {
  const childrenById = new Map();
  const byId = new Map();

  assert.equal(
    deriveNodeKind(
      { type: 'FRAME', name: 'Group 1', resizeToFit: true, frameMaskDisabled: false },
      '524:1803',
      '524:1795',
      childrenById,
      byId,
    ),
    'GROUP',
  );
  assert.equal(
    deriveNodeKind(
      { type: 'FRAME', name: 'Video player', resizeToFit: false, frameMaskDisabled: false },
      '446:2085',
      '446:2035',
      childrenById,
      byId,
    ),
    'FRAME',
  );
});

test('video paint preserves distinct playback, poster, and thumbnail hashes', () => {
  assert.deepEqual(summarizePaint({
    type: 'VIDEO',
    image: {
      hash: Buffer.from('11'.repeat(20), 'hex'),
      name: '(video)',
    },
    imageThumbnail: {
      hash: Buffer.from('22'.repeat(20), 'hex'),
    },
    video: {
      hash: Buffer.from('33'.repeat(20), 'hex'),
    },
    originalImageWidth: 1920,
    originalImageHeight: 1080,
  }), {
    type: 'VIDEO',
    imageHash: '11'.repeat(20),
    imageRef: '11'.repeat(20),
    videoHash: '33'.repeat(20),
    videoRef: '33'.repeat(20),
    thumbnailRef: '22'.repeat(20),
    imageName: '(video)',
    originalImageWidth: 1920,
    originalImageHeight: 1080,
  });
});

test('paint stacks preserve every authored compositing layer', () => {
  const paints = [
    { type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 }, blendMode: 'NORMAL' },
    { type: 'VIDEO', blendMode: 'NORMAL' },
    { type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, blendMode: 'SATURATION' },
    { type: 'SOLID', color: { r: 0.44, g: 1, b: 0, a: 1 }, blendMode: 'MULTIPLY' },
    { type: 'SOLID', color: { r: 1, g: 0.5215686, b: 0.4666667, a: 1 }, blendMode: 'LIGHTEN' },
  ];

  const summary = summarizePaintList(paints);

  assert.equal(summary.length, 5);
  assert.deepEqual(summary.map((paint) => paint.blendMode), [
    'NORMAL',
    'NORMAL',
    'SATURATION',
    'MULTIPLY',
    'LIGHTEN',
  ]);
  assert.equal(summary[4].color, 'rgba(255, 133, 119, 1)');
});

test('text summaries preserve ending truncation metadata', () => {
  const summary = summarizeTextFields({
    textData: { characters: 'Peter Herbert Barnaba' },
    textTruncation: 'ENDING',
    derivedTextData: {
      truncationStartIndex: 12,
      truncatedHeight: 16,
    },
  });
  assert.equal(summary.text, 'Peter Herbert Barnaba');
  assert.equal(summary.textTruncation, 'ENDING');
  assert.equal(summary.textTruncationStartIndex, 12);
  assert.equal(summary.textTruncatedHeight, 16);
});

test('prototype action preserves destination, navigation, transition, and easing', () => {
  assert.deepEqual(summarizePrototypeAction({
    transitionNodeID: { sessionID: 44, localID: 3704 },
    navigationType: 'SWAP_STATE',
    connectionType: 'INTERNAL_NODE',
    transitionType: 'SMART_ANIMATE',
    transitionDuration: 0.800000011920929,
    easingType: 'INOUT_CUBIC',
    easingFunction: [0.41999998688697815, 0, 0.5799999833106995, 1],
    transitionShouldSmartAnimate: true,
    transitionPreserveScroll: false,
    transitionResetVideoPosition: true,
    transitionResetInteractiveComponents: true,
  }), {
    destinationId: '44:3704',
    navigationType: 'SWAP_STATE',
    connectionType: 'INTERNAL_NODE',
    transitionType: 'SMART_ANIMATE',
    transitionDuration: 0.8,
    easingType: 'INOUT_CUBIC',
    easingFunction: [0.42, 0, 0.58, 1],
    transitionShouldSmartAnimate: true,
    preserveScroll: false,
    resetVideoPosition: true,
    resetInteractiveComponents: true,
  });
});

test('prototype action preserves the dedicated interactive-component reset field', () => {
  assert.equal(
    summarizePrototypeAction({
      navigationType: 'NAVIGATE',
      transitionResetInteractiveComponents: false,
    }).resetInteractiveComponents,
    false,
  );
  assert.equal(
    Object.hasOwn(
      summarizePrototypeAction({ navigationType: 'NAVIGATE' }),
      'resetInteractiveComponents',
    ),
    false,
  );
});

test('prototype action preserves Open link URL and tab target', () => {
  assert.deepEqual(summarizePrototypeAction({
    connectionType: 'URL',
    connectionURL: ' https://example.com/resources ',
    openUrlInNewTab: false,
  }), {
    connectionType: 'URL',
    url: 'https://example.com/resources',
    openInNewTab: false,
  });
  assert.deepEqual(summarizePrototypeAction({
    connectionType: 'URL',
    connectionURL: 'example.com',
    openUrlInNewTab: true,
  }), {
    connectionType: 'URL',
    url: 'example.com',
    openInNewTab: true,
  });
});

test('prototype action preserves Motion timeline playback and playhead fields', () => {
  assert.deepEqual(summarizePrototypeAction({
    animationTimelineAction: 'TOGGLE_PLAY_PAUSE',
    animationTimelineDefId: { sessionID: 5024, localID: 19646 },
  }), {
    animationTimelineAction: 'TOGGLE_PLAY_PAUSE',
    animationTimelineDefId: '5024:19646',
  });
  assert.deepEqual(summarizePrototypeAction({
    animationTimelineAction: 'SET_PLAYHEAD',
    animationTimelineDefId: { sessionID: 5024, localID: 19646 },
    animationSkipToTime: 1.2500001192092896,
  }), {
    animationTimelineAction: 'SET_PLAYHEAD',
    animationTimelineDefId: '5024:19646',
    animationSkipToTime: 1.25,
  });
});

test('prototype media events and actions preserve video runtime fields', () => {
  assert.deepEqual(summarizePrototypeEvent({
    interactionType: 'ON_MEDIA_HIT',
    mediaHitTime: 2.5000001192092896,
  }), {
    interactionType: 'ON_MEDIA_HIT',
    mediaHitTime: 2.5,
  });
  assert.deepEqual(summarizePrototypeAction({
    transitionNodeID: { sessionID: 1307, localID: 1976 },
    connectionType: 'UPDATE_MEDIA_RUNTIME',
    mediaAction: 'SKIP_BACKWARD',
    mediaSkipToTime: 2.5000001192092896,
    mediaSkipByAmount: 5.2500001192092896,
    mediaPlaybackRate: 1.5000001192092896,
  }), {
    destinationId: '1307:1976',
    connectionType: 'UPDATE_MEDIA_RUNTIME',
    mediaAction: 'SKIP_BACKWARD',
    mediaSkipToTime: 2.5,
    mediaSkipByAmount: 5.25,
    mediaPlaybackRate: 1.5,
  });
});

test('video playback preserves Figma autoplay, loop, sound, controls, and trim fields', () => {
  assert.deepEqual(summarizeVideoPlayback({
    autoplay: true,
    mediaLoop: true,
    muted: false,
    showControls: true,
    startTimeMs: 2500,
    endTimeMs: 12500,
    playbackRate: 1.25,
  }), {
    autoplay: true,
    loop: true,
    muted: false,
    showControls: true,
    startTimeMs: 2500,
    endTimeMs: 12500,
    playbackRate: 1.25,
  });
});

test('prototype overlay preserves action-relative and destination-owned settings', () => {
  assert.deepEqual(summarizePrototypeAction({
    connectionType: 'INTERNAL_NODE',
    navigationType: 'OVERLAY',
    transitionNodeID: { sessionID: 2073, localID: 66922 },
    overlayRelativePosition: { x: 12.3456789, y: -4.5 },
  }), {
    destinationId: '2073:66922',
    navigationType: 'OVERLAY',
    connectionType: 'INTERNAL_NODE',
    overlayRelativePosition: { x: 12.345679, y: -4.5 },
  });
  assert.deepEqual(summarizePrototypeOverlayFields({
    destinationIsOverlay: true,
    overlayPositionType: 'MANUAL',
    overlayRelativePosition: { x: 8.125, y: 16.25 },
    overlayBackgroundInteraction: 'CLOSE_ON_CLICK_OUTSIDE',
    overlayBackgroundAppearance: {
      backgroundType: 'SOLID_COLOR',
      backgroundColor: { r: 0, g: 0, b: 0, a: 0.25 },
    },
  }), {
    destinationIsOverlay: true,
    overlayPositionType: 'MANUAL',
    overlayRelativePosition: { x: 8.125, y: 16.25 },
    overlayBackgroundInteraction: 'CLOSE_ON_CLICK_OUTSIDE',
    overlayBackgroundAppearance: {
      backgroundType: 'SOLID_COLOR',
      backgroundColor: 'rgba(0, 0, 0, 0.25)',
    },
  });
});

test('prototype variable actions preserve target, recursive expression, and mode identity', () => {
  assert.deepEqual(summarizePrototypeAction({
    connectionType: 'SET_VARIABLE',
    targetVariable: {
      id: { guid: { sessionID: 4902, localID: 4200 } },
    },
    targetVariableData: {
      dataType: 'EXPRESSION',
      resolvedDataType: 'FLOAT',
      value: {
        expressionValue: {
          expressionFunction: 'ADDITION',
          expressionArguments: [
            {
              dataType: 'ALIAS',
              resolvedDataType: 'FLOAT',
              value: {
                alias: { guid: { sessionID: 4902, localID: 4200 } },
              },
            },
            {
              dataType: 'FLOAT',
              resolvedDataType: 'FLOAT',
              value: { floatValue: 1.2500001192092896 },
            },
          ],
        },
      },
    },
  }), {
    connectionType: 'SET_VARIABLE',
    variableId: '4902:4200',
    variableValue: {
      type: 'EXPRESSION',
      resolvedType: 'FLOAT',
      expression: {
        function: 'ADDITION',
        arguments: [
          {
            type: 'ALIAS',
            resolvedType: 'FLOAT',
            aliasId: '4902:4200',
          },
          {
            type: 'FLOAT',
            resolvedType: 'FLOAT',
            numberValue: 1.25,
          },
        ],
      },
    },
  });

  assert.deepEqual(summarizePrototypeAction({
    connectionType: 'SET_VARIABLE_MODE',
    targetVariableSetID: { guid: { sessionID: 3148, localID: 30 } },
    targetVariableModeID: { sessionID: 3148, localID: 2 },
  }), {
    connectionType: 'SET_VARIABLE_MODE',
    variableCollectionId: '3148:30',
    variableModeId: '3148:2',
  });
});

test('prototype conditional actions preserve ordered if/else branches and nested actions', () => {
  assert.deepEqual(summarizePrototypeAction({
    connectionType: 'CONDITIONAL',
    conditionalActions: [
      {
        condition: {
          dataType: 'EXPRESSION',
          resolvedDataType: 'BOOLEAN',
          value: {
            expressionValue: {
              expressionFunction: 'EQUALS',
              expressionArguments: [
                {
                  dataType: 'ALIAS',
                  resolvedDataType: 'BOOLEAN',
                  value: {
                    alias: { guid: { sessionID: 4902, localID: 4300 } },
                  },
                },
                {
                  dataType: 'BOOLEAN',
                  resolvedDataType: 'BOOLEAN',
                  value: { boolValue: true },
                },
              ],
            },
          },
        },
        actions: [{
          connectionType: 'SET_VARIABLE',
          targetVariableID: { sessionID: 4902, localID: 4301 },
          targetVariableData: {
            dataType: 'STRING',
            resolvedDataType: 'STRING',
            value: { textValue: 'complete' },
          },
        }],
      },
      {
        actions: [{ connectionType: 'BACK' }],
      },
    ],
  }), {
    connectionType: 'CONDITIONAL',
    conditionalBlocks: [
      {
        condition: {
          type: 'EXPRESSION',
          resolvedType: 'BOOLEAN',
          expression: {
            function: 'EQUALS',
            arguments: [
              {
                type: 'ALIAS',
                resolvedType: 'BOOLEAN',
                aliasId: '4902:4300',
              },
              {
                type: 'BOOLEAN',
                resolvedType: 'BOOLEAN',
                boolValue: true,
              },
            ],
          },
        },
        actions: [{
          connectionType: 'SET_VARIABLE',
          variableId: '4902:4301',
          variableValue: {
            type: 'STRING',
            resolvedType: 'STRING',
            stringValue: 'complete',
          },
        }],
      },
      {
        actions: [{ connectionType: 'BACK' }],
      },
    ],
  });
});

test('prototype event preserves pointer, timeout, and keyboard trigger metadata', () => {
  assert.deepEqual(summarizePrototypeEvent({
    interactionType: 'ON_KEY_DOWN',
    transitionTimeout: 0.10000000149011612,
    interactionMaintained: false,
    interactionDuration: 0.15000000596046448,
    keyTrigger: { keyCodes: [13, 27], triggerDevice: 'KEYBOARD' },
  }), {
    interactionType: 'ON_KEY_DOWN',
    transitionTimeout: 0.1,
    interactionMaintained: false,
    interactionDuration: 0.15,
    keyTrigger: { keyCodes: [13, 27], triggerDevice: 'KEYBOARD' },
  });
});

test('prototype interaction drops deleted records and preserves active state actions', () => {
  assert.equal(summarizePrototypeInteraction({ isDeleted: true }), undefined);
  assert.deepEqual(summarizePrototypeInteraction({
    id: { sessionID: 120827, localID: 178306 },
    event: { interactionType: 'AFTER_TIMEOUT', transitionTimeout: 0.1 },
    actions: [{
      transitionNodeID: { sessionID: 44, localID: 3704 },
      navigationType: 'SWAP_STATE',
    }],
    isDeleted: false,
    stateManagementVersion: 1,
  }), {
    id: '120827:178306',
    event: { interactionType: 'AFTER_TIMEOUT', transitionTimeout: 0.1 },
    actions: [{ destinationId: '44:3704', navigationType: 'SWAP_STATE' }],
    stateManagementVersion: 1,
  });
});

test('prototype interaction list prefers modern records and supports legacy fallback', () => {
  assert.equal(summarizePrototypeInteractions({
    prototypeInteractions: [{
      event: { interactionType: 'ON_CLICK' },
      actions: [{
        transitionNodeID: { sessionID: 88, localID: 4345 },
        navigationType: 'SWAP_STATE',
      }],
    }],
    transitionNodeID: { sessionID: 1, localID: 2 },
  }).length, 1);

  assert.deepEqual(summarizePrototypeInteractions({
    interactionType: 'ON_CLICK',
    transitionNodeID: { sessionID: 90, localID: 4396 },
    transitionType: 'DISSOLVE',
    transitionDuration: 0.14,
    navigationType: 'NAVIGATE',
  }), [{
    event: { interactionType: 'ON_CLICK' },
    actions: [{
      destinationId: '90:4396',
      navigationType: 'NAVIGATE',
      transitionType: 'DISSOLVE',
      transitionDuration: 0.14,
    }],
  }]);
});

test('prototype starting point keeps authored flow identity', () => {
  assert.deepEqual(summarizePrototypeStartingPoint({
    name: 'Flow 1',
    description: 'Checkout',
    position: '!',
  }), {
    name: 'Flow 1',
    description: 'Checkout',
    position: '!',
  });
  assert.equal(summarizePrototypeStartingPoint(null), undefined);
});

test('prototype scrolling preserves direction, child behavior, and offset', () => {
  assert.deepEqual(summarizePrototypeScrollFields({
    scrollDirection: 'VERTICAL',
    scrollBehavior: 'FIXED_WHEN_CHILD_OF_SCROLLING_FRAME',
    scrollOffset: { x: 0, y: 18.25000011920929 },
  }), {
    scrollDirection: 'VERTICAL',
    scrollBehavior: 'FIXED_WHEN_CHILD_OF_SCROLLING_FRAME',
    scrollOffset: { x: 0, y: 18.25 },
  });
  assert.deepEqual(summarizePrototypeScrollFields({
    scrollDirection: 'HORIZONTAL',
    scrollBehavior: 'STICKY_SCROLLS',
  }), {
    scrollDirection: 'HORIZONTAL',
    scrollBehavior: 'STICKY_SCROLLS',
  });
  assert.deepEqual(summarizePrototypeScrollFields({
    scrollBehavior: 'STICKY',
  }), {
    scrollBehavior: 'STICKY_SCROLLS',
  });
  assert.deepEqual(summarizePrototypeScrollFields({
    scrollDirection: 'DIAGONAL',
    scrollBehavior: 'FLOATS',
  }), undefined);
});

test('prototype text hyperlinks retain destination and local hit boxes', () => {
  assert.deepEqual(summarizeHyperlinkFields({
    hyperlink: {
      guid: { sessionID: 1307, localID: 2343 },
    },
    derivedTextData: {
      hyperlinkBoxes: [{
        guid: { sessionID: 1307, localID: 2343 },
        hyperlinkID: 1,
        bounds: {
          x: 0,
          y: 0.45600032806396484,
          w: 147.13912963867188,
          h: 23.087997436523438,
        },
      }],
    },
  }), {
    hyperlinkTargetId: '1307:2343',
    hyperlinkBoxes: [{
      targetId: '1307:2343',
      hyperlinkId: 1,
      bounds: {
        x: 0,
        y: 0.456,
        width: 147.13913,
        height: 23.087997,
      },
    }],
  });
  assert.deepEqual(summarizeHyperlinkFields({
    hyperlink: {
      url: ' https://help.figma.com/hc/en-us/articles/5579474826519 ',
    },
  }), {
    hyperlinkUrl: 'https://help.figma.com/hc/en-us/articles/5579474826519',
  });
  assert.deepEqual(summarizeHyperlinkFields({ hyperlink: {} }), {});
});

test('instance text overrides retain their replacement hyperlink', () => {
  const entry = {
    guidPath: {
      guids: [{ sessionID: 10, localID: 4975 }],
    },
    hyperlink: {
      url: ' https://help.figma.com/hc/en-us/articles/8878274530455-Add-video-to-prototypes ',
    },
    derivedTextData: {
      hyperlinkBoxes: [{
        hyperlinkID: 1,
        url: 'https://help.figma.com/hc/en-us/articles/8878274530455-Add-video-to-prototypes',
        bounds: { x: 0, y: 2.5, w: 140, h: 22 },
      }],
    },
  };
  const expectedHyperlink = {
    path: ['10:4975'],
    pathKey: '10:4975',
    hyperlinkUrl: 'https://help.figma.com/hc/en-us/articles/8878274530455-Add-video-to-prototypes',
    hyperlinkBoxes: [{
      url: 'https://help.figma.com/hc/en-us/articles/8878274530455-Add-video-to-prototypes',
      hyperlinkId: 1,
      bounds: {
        x: 0,
        y: 2.5,
        width: 140,
        height: 22,
      },
    }],
  };
  assert.deepEqual(summarizeInstanceOverride(entry), expectedHyperlink);
  assert.deepEqual(summarizeInstanceDerived(entry, []), expectedHyperlink);
});

test('nested instance overrides retain component property assignments', () => {
  assert.deepEqual(summarizeInstanceOverride({
    guidPath: {
      guids: [{ sessionID: 1506, localID: 16045 }],
    },
    componentPropAssignments: [
      {
        defID: { sessionID: 1180, localID: 16 },
        varValue: {
          dataType: 'TEXT_DATA',
          value: {
            textDataValue: {
              characters: 'Filters',
            },
          },
        },
      },
      {
        defID: { sessionID: 1180, localID: 18 },
        varValue: {
          resolvedDataType: 'TEXT_DATA',
          value: {
            textDataValue: {
              characters: 'Messages',
            },
          },
        },
      },
      {
        defID: { sessionID: 1180, localID: 24 },
        value: {
          boolValue: true,
        },
        varValue: {
          dataType: 'BOOLEAN',
          value: {
            boolValue: true,
          },
        },
      },
    ],
  }), {
    path: ['1506:16045'],
    pathKey: '1506:16045',
    componentPropAssignments: [
      {
        defId: '1180:16',
        value: {
          type: 'TEXT_DATA',
          text: 'Filters',
        },
      },
      {
        defId: '1180:18',
        value: {
          type: 'TEXT_DATA',
          text: 'Messages',
        },
      },
      {
        defId: '1180:24',
        value: {
          type: 'BOOLEAN',
          boolValue: true,
        },
      },
    ],
  });
});
