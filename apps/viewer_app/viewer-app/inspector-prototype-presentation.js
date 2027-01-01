import {
  prototypeDeviceSettings,
  prototypePresetDeviceModels,
  prototypePresetDeviceOrientation,
} from './prototype-device-settings.js';
import { PROTOTYPE_DEVICE_GROUPS } from './inspector-options-data.js';
import { partitionPrototypeInstanceInteractions } from './prototype-playback-utils.js';

const scalar = (value) => String(value ?? '');
const frozen = Object.freeze;
const options = (entries, disabled = () => false) => frozen(entries.map(([value, label]) =>
  frozen({ value: scalar(value), label: scalar(label), disabled: disabled(value) === true })));

/** Private read-only native projection. Native capabilities, canonical records,
 * interaction inheritance and paint normalization remain the supplied owners.
 * Neither complete records nor mutation callbacks leave this boundary. */
export function createInspectorPrototypePresentation({
  getNodeById, getInitialNodeById, nodeEffectivelyLocked, isComponentSetNode,
  prototypeBackgroundHex, prototypeStartingPointsForPage,
  prototypeNodeCanOwnFlowStartingPoint, prototypeFlowDestinationOptions,
  sanitizePrototypeFlowDescriptionMarkup, prototypeInteractionEventLabel,
  prototypeInteractionActionType, prototypeInteractionActionLabel,
  prototypeNodeShowsPositionControl, prototypeNodeCanUseFixedPosition,
  prototypeNodeShowsOverflowControl, prototypeNodeCanOwnOverflow,
  normalizedPrototypeScrollBehavior, normalizedPrototypeScrollDirection,
  normalizedPrototypeVideoPlayback, prototypeNodeHasCanvasConnection,
  scrollBehaviorOptions, scrollDirectionOptions,
}) {
  return function project({ page, node = null, visible, editable, interactionEditor = null }) {
    if (!visible || !page?.id) return null;
    const device = prototypeDeviceSettings(page);
    const settings = frozen({
      mode: device.mode,
      value: scalar(device.value),
      orientation: device.mode === 'CUSTOM'
        ? device.orientation : prototypePresetDeviceOrientation(device.rotation),
      width: device.mode === 'CUSTOM' ? scalar(device.width) : '',
      height: device.mode === 'CUSTOM' ? scalar(device.height) : '',
      model: scalar(device.preset?.styleName),
      models: frozen(prototypePresetDeviceModels(page).map((model) => frozen({
        value: scalar(model.styleName), label: scalar(model.styleName),
      }))),
      deviceGroups: frozen(PROTOTYPE_DEVICE_GROUPS.map(group => frozen(group.map(([value, meta]) =>
        frozen({ value: scalar(value), meta: scalar(meta) }))))),
      backgroundHex: scalar(prototypeBackgroundHex(page)),
      thumbnailUrl: scalar(device.preset?.thumbnailUrl),
      thumbnailLabel: scalar(device.preset?.deviceName),
    });
    // A synthetic/local/virtual selection can display Prototype controls, but
    // cannot acquire canonical document mutation authority by matching an ID.
    const canonical = node?.id ? getNodeById(node.id) : null;
    const nodeEditable = editable === true && canonical === node && !nodeEffectivelyLocked(node);
    const flows = frozen(prototypeStartingPointsForPage(page).map((flow, index) => frozen({
      nodeId: scalar(flow.id), name: scalar(flow.prototypeStartingPoint?.name || `Flow ${index + 1}`),
    })));
    const startingPoint = node && prototypeNodeCanOwnFlowStartingPoint(node) ? frozen({
      nodeId: scalar(node.id), nodeName: scalar(node.name || 'Untitled frame'),
      name: scalar(node.prototypeStartingPoint?.name).trim(),
      description: scalar(node.prototypeStartingPoint?.description),
      descriptionHtml: scalar(sanitizePrototypeFlowDescriptionMarkup(
        scalar(node.prototypeStartingPoint?.descriptionHtml))),
      destinations: frozen(prototypeFlowDestinationOptions(node).map(destination => frozen({
        value: scalar(destination.id), label: scalar(destination.name || 'Untitled frame'),
      }))),
      editable: nodeEditable,
    }) : null;
    let projectedNode = null;
    if (node) {
      const componentSet = isComponentSetNode(node);
      const groups = partitionPrototypeInstanceInteractions(node, getNodeById, getInitialNodeById);
      const rows = (interactions, inherited) => interactions.map(interaction => {
        const id = scalar(interaction.id);
        const changeTo = prototypeInteractionActionType(interaction) === 'SWAP_STATE';
        return frozen({ id, eventLabel: scalar(prototypeInteractionEventLabel(interaction)),
          actionLabel: inherited && changeTo ? 'Change to…' : scalar(prototypeInteractionActionLabel(interaction)),
          changeTo, inherited,
          active: interactionEditor?.nodeId === node.id && interactionEditor?.interactionId === id,
        });
      });
      const overflowEnabled = prototypeNodeCanOwnOverflow(node);
      const playback = normalizedPrototypeVideoPlayback(node);
      projectedNode = frozen({
        id: scalar(node.id), editable: nodeEditable,
        makeVisible: !componentSet, interactionsVisible: !componentSet,
        ownInteractionCount: Array.isArray(node.prototypeInteractions) ? node.prototypeInteractions.length : 0,
        interactions: frozen([...rows(groups.own, false), ...rows(groups.inherited, true)]),
        positionVisible: prototypeNodeShowsPositionControl(node) === true,
        positionValue: scalar(normalizedPrototypeScrollBehavior(node)),
        positionOptions: options(scrollBehaviorOptions, value =>
          value === 'FIXED_WHEN_CHILD_OF_SCROLLING_FRAME' && !prototypeNodeCanUseFixedPosition(node)),
        overflowVisible: prototypeNodeShowsOverflowControl(node) === true,
        overflowEnabled: overflowEnabled === true,
        overflowValue: overflowEnabled ? scalar(normalizedPrototypeScrollDirection(node)) : 'NONE',
        overflowOptions: options(scrollDirectionOptions, value => value !== 'NONE' && !overflowEnabled),
        video: playback ? frozen({ autoplay: playback.autoplay === true,
          loop: playback.loop === true, sound: playback.muted !== true }) : null,
      });
    }
    const hasConnection = node ? prototypeNodeHasCanvasConnection(node) : false;
    const help = frozen([
      frozen({ id: hasConnection ? 'removing-connection' : 'creating-connection',
        title: hasConnection ? 'Removing a connection' : 'Creating a connection',
        copy: hasConnection ? 'To delete a connection, click and drag on either end.'
          : 'Select a frame or object in a frame and use the circular node to drag a connection to another frame.',
        icon: 'connection' }),
      frozen({ id: 'running-prototype', title: 'Running your prototype',
        copy: 'Use the play button in the toolbar to play your prototype. If there are no connections, the play button can be used to play a presentation of your frames.',
        icon: 'running' }),
    ]);
    return frozen({ visible: true, editable: editable === true, settings, flows, startingPoint,
      node: projectedNode, help, interactionOpen: !!interactionEditor });
  };
}
