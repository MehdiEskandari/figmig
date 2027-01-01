/** Read-only scalar presentation of the native Prototype Interaction editor.
 * Authority is a private native opening receipt, never a document ID or menu
 * state. No document record, expression, history entry, DOM node or callback is
 * part of this snapshot. */
export type PrototypeInteractionScalar = string | number | boolean | null;
export type PrototypeInteractionTriggerType =
  | 'NONE' | 'ON_CLICK' | 'DRAG' | 'ON_HOVER' | 'ON_PRESS' | 'ON_KEY_DOWN'
  | 'MOUSE_ENTER' | 'MOUSE_LEAVE' | 'MOUSE_DOWN' | 'MOUSE_UP' | 'AFTER_TIMEOUT'
  | 'ON_MEDIA_HIT' | 'ON_MEDIA_END';
export type PrototypeInteractionActionType =
  | 'NONE' | 'NAVIGATE' | 'SWAP_STATE' | 'BACK' | 'SCROLL_TO' | 'URL'
  | 'SET_VARIABLE' | 'SET_VARIABLE_MODE' | 'CONDITIONAL' | 'OVERLAY'
  | 'SWAP_OVERLAY' | 'CLOSE_OVERLAY' | 'PLAY_PAUSE_MEDIA' | 'MUTE_UNMUTE_MEDIA'
  | 'SET_MEDIA_TIME' | 'JUMP_MEDIA_TIME' | 'PLAY_PAUSE_ANIMATION' | 'SET_PLAYHEAD';
export type PrototypeInteractionMenuKind =
  | 'trigger' | 'action' | 'destination' | 'transition' | 'easing'
  | 'overlay-position' | 'variable' | 'variable-collection' | 'variable-mode'
  | 'animation-target' | 'animation-behavior' | 'media-target'
  | 'media-playback-behavior' | 'media-audio-behavior' | 'media-jump-direction';
export interface PrototypeInteractionRootAddress {
  readonly scope: 'root'; readonly actionIndex: number;
  readonly branchIndex: null; readonly branchActionIndex: null;
}
export interface PrototypeInteractionBranchAddress {
  readonly scope: 'branch'; readonly actionIndex: number;
  readonly branchIndex: 0 | 1; readonly branchActionIndex: number;
}
export type PrototypeInteractionAddress =
  | PrototypeInteractionRootAddress | PrototypeInteractionBranchAddress;
export interface PrototypeInteractionOption {
  readonly kind: 'option'; readonly value: string; readonly label: string;
  readonly menuLabel: string; readonly icon: string; readonly disabled: boolean;
  readonly selected: boolean; readonly visible: boolean; readonly id: string;
}
export interface PrototypeInteractionDivider { readonly kind: 'divider' }
export interface PrototypeInteractionMenu {
  readonly kind: PrototypeInteractionMenuKind;
  readonly label: string; readonly value: string;
  readonly focusModel: 'roving' | 'active-descendant';
  readonly id: string; readonly activeOptionId: string;
  readonly entries: readonly (PrototypeInteractionOption | PrototypeInteractionDivider)[];
  readonly groups: readonly Readonly<{ index: number; options: readonly PrototypeInteractionOption[] }>[];
  readonly scrollArrows: boolean;
  readonly selector: string;
}
export type PrototypeInteractionMenus = Readonly<Record<PrototypeInteractionMenuKind, PrototypeInteractionMenu>>;
export interface PrototypeInteractionControl {
  readonly visible: boolean; readonly enabled: boolean;
  readonly label: string; readonly selector: string;
  readonly inputMode: 'text' | 'decimal' | 'numeric';
}
export interface PrototypeInteractionValue extends PrototypeInteractionControl {
  readonly resolvedType: 'BOOLEAN' | 'FLOAT' | 'STRING' | 'COLOR' | 'UNKNOWN';
  readonly value: PrototypeInteractionScalar; readonly text: string;
  readonly expressionLabel: string; readonly checked: boolean;
  readonly hex: string; readonly booleanLabel: 'True' | 'False';
}
export interface PrototypeInteractionTrigger {
  readonly value: string; readonly label: string; readonly icon: string;
  readonly menu: PrototypeInteractionMenu;
  readonly keyboard: Readonly<PrototypeInteractionControl & {
    value: string; triggerDevice: string; keyCodes: readonly number[]; title: string;
  }>;
  readonly delay: Readonly<PrototypeInteractionControl & { value: string; seconds: number }>;
  readonly mediaHit: Readonly<PrototypeInteractionControl & { value: string; seconds: number }>;
}
export interface PrototypeInteractionCondition {
  readonly visible: boolean;
  readonly address: PrototypeInteractionRootAddress;
  readonly variableId: string; readonly variableLabel: string;
  readonly variable: PrototypeInteractionControl;
  readonly variableOptions: readonly PrototypeInteractionOption[];
  readonly operator: string; readonly operatorControl: PrototypeInteractionControl;
  readonly operatorOptions: readonly PrototypeInteractionOption[];
  readonly value: PrototypeInteractionValue;
  readonly branches: readonly [PrototypeInteractionBranch, PrototypeInteractionBranch];
}
export interface PrototypeInteractionBranch {
  readonly branchIndex: 0 | 1; readonly label: 'Then' | 'Else';
  readonly rootAddress: PrototypeInteractionRootAddress;
  readonly appendAddress: PrototypeInteractionBranchAddress;
  readonly actions: readonly PrototypeInteractionAction[];
  readonly appendAction: PrototypeInteractionAction;
  readonly canAdd: boolean; readonly emptyLabel: string;
  readonly selector: string; readonly addSelector: string;
}
export interface PrototypeInteractionAction {
  readonly address: PrototypeInteractionAddress;
  readonly type: string; readonly label: string; readonly summary: string; readonly icon: string;
  readonly draft: boolean; readonly active: boolean; readonly count: number;
  readonly canSelect: boolean; readonly canRemove: boolean;
  readonly canMoveUp: boolean; readonly canMoveDown: boolean; readonly canDrag: boolean;
  readonly actionControl: PrototypeInteractionControl;
  readonly actionOptions: readonly PrototypeInteractionOption[];
  readonly selectors: Readonly<{
    card: string; select: string; drag: string; drop: string;
    move: string; remove: string; actionIndex: string;
  }>;
  readonly menus: PrototypeInteractionMenus;
  readonly link: Readonly<PrototypeInteractionControl & {
    value: string; placeholder: string; openInNewTab: boolean;
    newTabControl: PrototypeInteractionControl;
  }>;
  readonly variable: Readonly<PrototypeInteractionControl & {
    id: string; name: string; options: readonly PrototypeInteractionOption[];
    value: PrototypeInteractionValue;
  }>;
  readonly variableMode: Readonly<{
    visible: boolean; collectionId: string; collectionLabel: string;
    collection: PrototypeInteractionControl;
    collectionOptions: readonly PrototypeInteractionOption[];
    modeId: string; modeLabel: string; mode: PrototypeInteractionControl;
    modeOptions: readonly PrototypeInteractionOption[];
  }>;
  readonly animation: Readonly<{
    visible: boolean; targetId: string; targetLabel: string;
    target: PrototypeInteractionControl; targets: readonly PrototypeInteractionOption[];
    behavior: string; behaviorLabel: string; behaviorControl: PrototypeInteractionControl;
    behaviors: readonly PrototypeInteractionOption[];
    playhead: Readonly<PrototypeInteractionControl & { value: string; seconds: number }>;
  }>;
  readonly media: Readonly<{
    visible: boolean; targetId: string; targetLabel: string; targetIsSource: boolean;
    target: PrototypeInteractionControl; targets: readonly PrototypeInteractionOption[];
    behavior: string; behaviorLabel: string; behaviorMenu: PrototypeInteractionMenuKind;
    behaviorControl: PrototypeInteractionControl; behaviors: readonly PrototypeInteractionOption[];
    timestamp: Readonly<PrototypeInteractionControl & { value: string; seconds: number }>;
    direction: string; directionLabel: string; directionControl: PrototypeInteractionControl;
    directions: readonly PrototypeInteractionOption[];
    offset: Readonly<PrototypeInteractionControl & { value: string; seconds: number; unit: string }>;
  }>;
  readonly destination: Readonly<PrototypeInteractionControl & {
    id: string; name: string; valueLabel: string; rowLabel: string;
    exists: boolean; variantProperty: string; variantValue: string;
    options: readonly PrototypeInteractionOption[];
  }>;
  readonly overlay: Readonly<{
    visible: boolean; position: string; positionLabel: string;
    positionControl: PrototypeInteractionControl; positions: readonly PrototypeInteractionOption[];
    closeOutside: boolean; closeOutsideControl: PrototypeInteractionControl;
    backgroundEnabled: boolean; backgroundControl: PrototypeInteractionControl;
    backgroundHex: string; color: PrototypeInteractionControl;
    backgroundOpacity: string; opacity: PrototypeInteractionControl;
  }>;
  readonly transition: Readonly<{
    visible: boolean; type: string; menuValue: string; label: string;
    control: PrototypeInteractionControl; options: readonly PrototypeInteractionOption[];
    direction: string; directionControl: PrototypeInteractionControl;
    directions: readonly PrototypeInteractionOption[];
    matchingLayers: boolean; matchingControl: PrototypeInteractionControl;
    animated: boolean; overlayAnimated: boolean; scrollAnimated: boolean;
    easing: string; easingLabel: string; easingControl: PrototypeInteractionControl;
    spring: Readonly<{
      label: string; parameters: Readonly<{
        mass: number; stiffness: number; damping: number; initialVelocity: number;
      }> | null;
    }> | null;
    easings: readonly PrototypeInteractionOption[];
    duration: Readonly<PrototypeInteractionControl & { value: string; milliseconds: number }>;
    customBezier: boolean;
    bezier: readonly [number, number, number, number];
    bezierInput: Readonly<PrototypeInteractionControl & { value: string }>;
    flipControl: PrototypeInteractionControl;
    graph: Readonly<{
      viewBox: string; start: readonly [number, number]; end: readonly [number, number];
      control1: readonly [number, number]; control2: readonly [number, number];
    }>;
    previewVisible: boolean; previewType: string;
  }>;
  readonly resetState: Readonly<{
    visible: boolean; canExpand: boolean; legacy: boolean;
    resetScroll: boolean; scrollControl: PrototypeInteractionControl;
    resetVideo: boolean; videoControl: PrototypeInteractionControl;
    canUpdate: boolean; updateSelector: string; toggleSelector: string;
    legacyMessage: string; helpUrl: string;
  }>;
  readonly condition: PrototypeInteractionCondition | null;
  readonly detailHeight: number;
}
export interface InspectorPrototypeInteractionSnapshot {
  readonly authorityKey: string; readonly sourceId: string; readonly interactionId: string;
  readonly editable: boolean; readonly provisional: boolean;
  readonly activeAddress: PrototypeInteractionAddress;
  readonly trigger: PrototypeInteractionTrigger;
  readonly rootActions: readonly PrototypeInteractionAction[];
  readonly appendAction: PrototypeInteractionAction;
  readonly activeAction: PrototypeInteractionAction;
  readonly menus: PrototypeInteractionMenus;
  readonly catalogs: Readonly<{
    triggers: readonly PrototypeInteractionOption[];
    actions: readonly PrototypeInteractionOption[];
  }>;
  readonly matching: Readonly<{
    count: number; selected: boolean; canSelect: boolean; label: string; selector: string;
  }>;
  readonly canAdd: boolean;
  readonly layout: Readonly<{
    anchorKind: 'canvas' | 'inspector'; canvasX: number | null; canvasY: number | null;
    width: number; estimatedHeight: number; maxHeight: number;
    scrollable: boolean; legacyState: boolean;
  }>;
  readonly selectors: Readonly<{
    dialog: string; canvasAnchor: string; close: string; add: string; actionStack: string;
  }>;
}

/** The native adapter dispatches these intents only under the captured opening
 * authority. Addresses never default to whichever action/menu happens to be
 * current at dispatch time. UI menus, drafts, expansion and drag state are not
 * document mutations and remain in the React presentation store. */
type Authority = Readonly<{ authorityKey: string }>;
type Addressed = Authority & Readonly<{ address: PrototypeInteractionAddress }>;
type RootAddressed = Authority & Readonly<{ address: PrototypeInteractionRootAddress }>;
export type PrototypeInteractionTextField =
  | 'link' | 'variable-target' | 'variable-collection' | 'variable-mode'
  | 'animation-target' | 'animation-behavior' | 'playhead-time'
  | 'media-target' | 'media-behavior' | 'media-time' | 'media-skip-amount'
  | 'destination' | 'transition' | 'transition-direction' | 'easing' | 'duration'
  | 'easing-function' | 'overlay-position' | 'overlay-background-color' | 'overlay-background-opacity';
export type PrototypeInteractionBooleanField =
  | 'open-in-new-tab' | 'transition-smart-animate' | 'overlay-close-outside'
  | 'overlay-background-enabled' | 'reset-scroll-position' | 'reset-video-state';
export type PrototypeInteractionField = PrototypeInteractionTextField
  | PrototypeInteractionBooleanField | 'variable-value'
  | 'trigger' | 'after-delay' | 'media-hit-time' | 'keyboard'
  | 'condition-variable' | 'condition-operator' | 'condition-value';
export type PrototypeInteractionCommand =
  | (Authority & Readonly<{ kind: 'interaction-trigger'; value: string }>)
  | (Authority & Readonly<{ kind: 'interaction-delay' | 'interaction-media-hit'; value: string }>)
  | (Authority & Readonly<{ kind: 'interaction-keyboard'; keyCodes: readonly number[]; triggerDevice: string }>)
  | (Addressed & Readonly<{ kind: 'action-type'; value: string }>)
  | (Addressed & Readonly<{ kind: 'action-select' | 'action-add' | 'action-remove' }>)
  | (Addressed & Readonly<{ kind: 'action-move'; direction: -1 | 1 }>)
  | (Addressed & Readonly<{ kind: 'action-reorder'; targetIndex: number }>)
  | (Addressed & Readonly<{ kind: 'action-field'; field: PrototypeInteractionTextField; value: string }>)
  | (Addressed & Readonly<{ kind: 'action-boolean'; field: PrototypeInteractionBooleanField; value: boolean }>)
  | (Addressed & Readonly<{ kind: 'action-value'; field: 'variable-value'; value: PrototypeInteractionScalar }>)
  | (RootAddressed & Readonly<{ kind: 'condition-field'; field: 'variable' | 'operator'; value: string }>)
  | (RootAddressed & Readonly<{ kind: 'condition-value'; value: PrototypeInteractionScalar }>)
  | (RootAddressed & Readonly<{ kind: 'easing-flip' | 'state-update' }>)
  | (Authority & Readonly<{ kind: 'matching-select' }>)
  | (Authority & Readonly<{ kind: 'interaction-close'; reason: 'close-button' | 'escape' | 'outside' }>)
  | (Authority & Readonly<{ kind: 'interaction-shift'; hidden: boolean }>);
