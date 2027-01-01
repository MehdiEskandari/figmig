import type { InspectorPrototypeInteractionSnapshot, PrototypeInteractionAction, PrototypeInteractionAddress, PrototypeInteractionCommand, PrototypeInteractionControl, PrototypeInteractionField, PrototypeInteractionMenu, PrototypeInteractionMenuKind } from './interaction-types';
import type { PrototypeInteractionEditorUi, PrototypeInteractionFieldIntent, PrototypeInteractionUiIntent } from '../../components/molecules/PrototypeInteractionContext';
import { prototypeInteractionAddressEqual, prototypeInteractionDraftKey } from '../../components/molecules/PrototypeInteractionContext';
import type { PrototypeKeyboardInput, PrototypeKeyboardChord } from './types';

const freeze = Object.freeze;
const copyAddress = (address: PrototypeInteractionAddress | null): PrototypeInteractionAddress | null => address ? freeze({
  scope: address.scope, actionIndex: address.actionIndex, branchIndex: address.branchIndex, branchActionIndex: address.branchActionIndex,
}) as PrototypeInteractionAddress : null;
export function closedPrototypeInteractionUi(): PrototypeInteractionEditorUi {
  return freeze({ menu: null, menuActiveOptionId: '', stateExpanded: false, keyboardCapture: false, drafts: freeze({}), drag: null });
}
export function resolvePrototypeInteractionAction(snapshot: InspectorPrototypeInteractionSnapshot, address: PrototypeInteractionAddress): PrototypeInteractionAction | null {
  const root = snapshot.rootActions[address.actionIndex];
  if (address.scope === 'root') return prototypeInteractionAddressEqual(root?.address ?? null, address) ? root! : prototypeInteractionAddressEqual(snapshot.appendAction.address, address) ? snapshot.appendAction : null;
  const branch = root?.condition?.branches[address.branchIndex];
  if (!branch || !root?.condition?.visible) return null;
  const child = branch.actions[address.branchActionIndex];
  return prototypeInteractionAddressEqual(child?.address ?? null, address) ? child! : prototypeInteractionAddressEqual(branch.appendAction.address, address) ? branch.appendAction : null;
}
const enabled = (control: PrototypeInteractionControl | undefined) => control?.visible === true && control.enabled === true;
type FieldModel = { readonly control: PrototypeInteractionControl; readonly baseline: string };
export function prototypeInteractionFieldModel(snapshot: InspectorPrototypeInteractionSnapshot, address: PrototypeInteractionAddress | null, field: PrototypeInteractionField): FieldModel | null {
  if (!address) {
    const control = field === 'after-delay' ? snapshot.trigger.delay : field === 'media-hit-time' ? snapshot.trigger.mediaHit : null;
    return control ? { control, baseline: control.value } : null;
  }
  const action = resolvePrototypeInteractionAction(snapshot, address);if (!action) return null;
  switch (field) {
    case 'link': return { control: action.link, baseline: action.link.value };
    case 'variable-value': return { control: action.variable.value, baseline: action.variable.value.resolvedType === 'COLOR' ? action.variable.value.hex : action.variable.value.text };
    case 'condition-value': return address.scope === 'root' && action.condition?.visible ? { control: action.condition.value, baseline: action.condition.value.resolvedType === 'COLOR' ? action.condition.value.hex : action.condition.value.text } : null;
    case 'playhead-time': return { control: action.animation.playhead, baseline: action.animation.playhead.value };
    case 'media-time': return { control: action.media.timestamp, baseline: action.media.timestamp.value };
    case 'media-skip-amount': return { control: action.media.offset, baseline: action.media.offset.value };
    case 'duration': return { control: action.transition.duration, baseline: action.transition.duration.value };
    case 'easing-function': return { control: action.transition.bezierInput, baseline: action.transition.bezierInput.value };
    case 'overlay-background-color': return { control: action.overlay.color, baseline: action.overlay.backgroundHex };
    case 'overlay-background-opacity': return { control: action.overlay.opacity, baseline: action.overlay.backgroundOpacity };
    default: return null;
  }
}
function fieldCommand(field: HeldField<unknown>, value: string): PrototypeInteractionCommand | null {
  const authorityKey = field.authorityKey, address = field.address;
  if (!address) return field.field === 'after-delay' ? { kind: 'interaction-delay', authorityKey, value } : field.field === 'media-hit-time' ? { kind: 'interaction-media-hit', authorityKey, value } : null;
  if (field.field === 'variable-value') return { kind: 'action-value', authorityKey, address, field: 'variable-value', value };
  if (field.field === 'condition-value') return address.scope === 'root' ? { kind: 'condition-value', authorityKey, address, value } : null;
  switch (field.field) {
    case 'link': case 'playhead-time': case 'media-time': case 'media-skip-amount': case 'duration': case 'easing-function': case 'overlay-background-color': case 'overlay-background-opacity':
      return { kind: 'action-field', authorityKey, address, field: field.field, value };
    default: return null;
  }
}
type HeldField<L> = { lease: L; authorityKey: string; address: PrototypeInteractionAddress | null; field: PrototypeInteractionField; key: string; baseline: string; draft: string; composing: boolean; pendingCommit: boolean };
type HeldDrag<L> = { lease: L; authorityKey: string; address: PrototypeInteractionAddress; ordered: string };
type Opening<L> = { lease: L; snapshot: InspectorPrototypeInteractionSnapshot; fingerprint: string };
export interface PrototypeInteractionControllerPorts<L> {
  current(lease: L): boolean;
  read(lease: L): InspectorPrototypeInteractionSnapshot | null;
  execute(lease: L, command: PrototypeInteractionCommand): boolean;
  keyboardChord(lease: L, input: PrototypeKeyboardInput): PrototypeKeyboardChord | null;
  ui(): PrototypeInteractionEditorUi;
  setUi(ui: PrototypeInteractionEditorUi): void;
  hidden(value: boolean): void;
}

/** The only private presentation leases for the existing Prototype store.
 * Neither baselines, opening receipts nor ordered drag identity enter Zustand. */
export function createPrototypeInteractionController<L>(ports: PrototypeInteractionControllerPorts<L>) {
  let opening: Opening<L> | null = null, field: HeldField<L> | null = null, drag: HeldDrag<L> | null = null;
  let pendingCommand: Readonly<{ lease: L; command: PrototypeInteractionCommand }> | null = null;
  const ordered = (snapshot: InspectorPrototypeInteractionSnapshot) => JSON.stringify(snapshot.rootActions);
  const patch = (next: Partial<PrototypeInteractionEditorUi>) => {
    const previous = ports.ui();
    if (Object.keys(next).every(key => Object.is(previous[key as keyof PrototypeInteractionEditorUi], next[key as keyof PrototypeInteractionEditorUi]))) return;
    ports.setUi(freeze({ ...previous, ...next }));
  };
  const clearField = () => { field = null;pendingCommand = null;if (Object.keys(ports.ui().drafts).length) patch({ drafts: freeze({}) }); };
  const clearDrag = () => { drag = null;patch({ drag: null }); };
  function owns(lease: L, authorityKey: string) {
    const held = opening;
    return !!held && held.lease === lease && held.snapshot.authorityKey === authorityKey
      && ports.current(lease) && opening === held;
  }
  function menuModel(snapshot: InspectorPrototypeInteractionSnapshot, kind: PrototypeInteractionMenuKind, address: PrototypeInteractionAddress | null): { menu: PrototypeInteractionMenu; control: PrototypeInteractionControl } | null {
    if (kind === 'trigger' && !address) return { menu: snapshot.trigger.menu, control: { visible: true, enabled: snapshot.editable, label: 'Trigger', selector: '', inputMode: 'text' } };
    if (!address) return null;
    const action = resolvePrototypeInteractionAction(snapshot, address);if (!action) return null;
    // Committed Then/Else fields retain their native selects. Only the leased
    // append draft owns an action menu after its accepted native UI transition.
    if (address.scope === 'branch') {
      const branch = snapshot.rootActions[address.actionIndex]?.condition?.branches[address.branchIndex];
      return kind === 'action' && action.draft && action.active && branch?.canAdd
        && action === branch.appendAction && prototypeInteractionAddressEqual(snapshot.activeAddress, address)
        ? { menu: action.menus.action, control: action.actionControl } : null;
    }
    const controls = { action: action.actionControl, destination: action.destination, transition: action.transition.control, easing: action.transition.easingControl,
      'overlay-position': action.overlay.positionControl, variable: action.variable, 'variable-collection': action.variableMode.collection, 'variable-mode': action.variableMode.mode,
      'animation-target': action.animation.target, 'animation-behavior': action.animation.behaviorControl, 'media-target': action.media.target,
      'media-playback-behavior': action.media.behaviorControl, 'media-audio-behavior': action.media.behaviorControl, 'media-jump-direction': action.media.directionControl };
    return kind === 'trigger' ? null : { menu: action.menus[kind], control: controls[kind] };
  }
  function resetUi() {
    const previous = ports.ui();
    patch({ menu: null, menuActiveOptionId: '', stateExpanded: false, keyboardCapture: false, drag: null,
      drafts: Object.keys(previous.drafts).length ? freeze({}) : previous.drafts });
  }
  function reset() { opening = null;field = null;drag = null;pendingCommand = null;resetUi();ports.hidden(false); }
  function adopt(lease: L, snapshot: InspectorPrototypeInteractionSnapshot | null) {
    if (!snapshot || !ports.current(lease)) { reset();return; }
    const fingerprint = JSON.stringify(snapshot);
    if (!opening || opening.lease !== lease || opening.snapshot.authorityKey !== snapshot.authorityKey) {
      field = null;drag = null;pendingCommand = null;resetUi();ports.hidden(false);
    } else if (opening.fingerprint !== fingerprint) {
      // A foreign publication never guesses ownership from source/record IDs.
      field = null;drag = null;pendingCommand = null;
      const ui = ports.ui(), heldMenu = ui.menu && menuModel(snapshot, ui.menu.kind, ui.menu.address);
      patch({ drafts: freeze({}), drag: null, menu: heldMenu && enabled(heldMenu.control) ? ui.menu : null,
        menuActiveOptionId: heldMenu?.menu.entries.some(option => option.kind === 'option' && option.id === ui.menuActiveOptionId && option.visible && !option.disabled) ? ui.menuActiveOptionId : '', keyboardCapture: ui.keyboardCapture && enabled(snapshot.trigger.keyboard) });
    }
    opening = { lease, snapshot, fingerprint };
  }
  function refreshOwn(lease: L, authorityKey: string) {
    const before = opening;
    const snapshot = ports.read(lease);
    if (!snapshot || opening !== before || !owns(lease, authorityKey) || snapshot.authorityKey !== authorityKey) return false;
    const fingerprint = JSON.stringify(snapshot);
    if (opening !== before || !owns(lease, authorityKey)) return false;
    // Explicitly accepted native command + fresh read under its exact held
    // lease is the adoption proof. Source IDs are never used as a successor.
    opening = { lease, snapshot, fingerprint };return true;
  }
  function openAcceptedAppend(lease: L, authorityKey: string, address: PrototypeInteractionAddress,
    before: InspectorPrototypeInteractionSnapshot) {
    const held = opening;
    if (!held || !owns(lease, authorityKey)) return;
    const snapshot = held.snapshot, action = resolvePrototypeInteractionAction(snapshot, address);
    const branch = address.scope === 'branch' ? snapshot.rootActions[address.actionIndex]?.condition?.branches[address.branchIndex] : null;
    const append = branch ? branch.appendAction : snapshot.appendAction;
    if (snapshot.sourceId !== before.sourceId || snapshot.interactionId !== before.interactionId
      || !snapshot.editable || !prototypeInteractionAddressEqual(snapshot.activeAddress, address)
      || !action?.draft || !action.active || action !== append
      || !(branch ? branch.canAdd : snapshot.canAdd)) return;
    const model = menuModel(snapshot, 'action', address);
    if (!model || !enabled(model.control)) return;
    const options = model.menu.entries.filter(option => option.kind === 'option' && option.visible && !option.disabled);
    const target = options.find(option => option.kind === 'option' && option.selected) || options[0];
    if (opening !== held || !owns(lease, authorityKey)) return;
    patch({ menu: freeze({ kind: 'action', address: copyAddress(address) }),
      menuActiveOptionId: target?.kind === 'option' ? target.id : '' });
  }
  function expandAcceptedStateUpgrade(lease: L, authorityKey: string,
    before: Readonly<{ address: PrototypeInteractionAddress; sourceId: string; interactionId: string }>) {
    const held = opening;
    if (!held || !owns(lease, authorityKey)) return;
    const snapshot = held.snapshot, action = resolvePrototypeInteractionAction(snapshot, before.address);
    const state = action?.resetState, active = snapshot.activeAction;
    if (!snapshot.editable || snapshot.sourceId !== before.sourceId || snapshot.interactionId !== before.interactionId
      || !prototypeInteractionAddressEqual(snapshot.activeAddress, before.address)
      || !prototypeInteractionAddressEqual(active.address, before.address) || !action || action.draft || !action.active
      || !state?.visible || state.legacy !== false || state.canUpdate !== false || !state.canExpand
      || active.draft || !active.resetState.visible || active.resetState.legacy !== false
      || active.resetState.canUpdate !== false || !active.resetState.canExpand) return;
    if (opening !== held || !owns(lease, authorityKey)) return;
    patch({ stateExpanded: true });
  }
  function terminal(lease: L, commit: boolean) {
    const held = field;
    if (!held || held.lease !== lease || !owns(lease, held.authorityKey)) return !held;
    if (commit && held.composing) { held.pendingCommit = true;return false; }
    const model = opening && prototypeInteractionFieldModel(opening.snapshot, held.address, held.field);
    field = null;patch({ drafts: freeze({}) });
    if (!commit) return true;
    if (!model || !enabled(model.control) || model.baseline !== held.baseline) return false;
    if (held.draft === held.baseline) return true;
    const command = fieldCommand(held, held.draft);
    return !!command && ports.execute(lease, command) && refreshOwn(lease, held.authorityKey);
  }
  function command(lease: L, command: PrototypeInteractionCommand): boolean {
    const authorityKey = command.authorityKey;
    if (!owns(lease, authorityKey)) return false;
    if (command.kind === 'interaction-shift') {
      const hidden = command.hidden, accepted = ports.execute(lease, command);
      if (accepted && owns(lease, authorityKey)) ports.hidden(hidden);
      return accepted;
    }
    if (command.kind === 'action-reorder') {
      const held = drag;
      if (!held || held.lease !== lease || held.authorityKey !== command.authorityKey || !prototypeInteractionAddressEqual(held.address, command.address) || !opening || held.ordered !== ordered(opening.snapshot)) { clearDrag();return false; }
      drag = null;patch({ drag: null });
    }
    if (field) {
      if (field.composing) { field.pendingCommit = true;pendingCommand = freeze({ lease, command });return true; }
      if (!terminal(lease, true) || !owns(lease, authorityKey)) return false;
    }
    const appendAddress = command.kind === 'action-add' ? copyAddress(command.address) : null;
    const appendBefore = appendAddress ? opening?.snapshot : null;
    const upgradeAddress = command.kind === 'state-update' ? copyAddress(command.address) : null;
    const upgradeSnapshot = opening?.snapshot;
    const upgradeAction = upgradeAddress && upgradeSnapshot ? resolvePrototypeInteractionAction(upgradeSnapshot, upgradeAddress) : null;
    const upgradeBefore = upgradeAddress?.scope === 'root' && upgradeSnapshot?.editable
      && prototypeInteractionAddressEqual(upgradeSnapshot.activeAddress, upgradeAddress)
      && prototypeInteractionAddressEqual(upgradeSnapshot.activeAction.address, upgradeAddress)
      && upgradeAction?.active && !upgradeAction.draft && upgradeAction.resetState.visible
      && upgradeAction.resetState.legacy === true && upgradeAction.resetState.canUpdate === true
      ? freeze({ address: upgradeAddress, sourceId: upgradeSnapshot.sourceId, interactionId: upgradeSnapshot.interactionId }) : null;
    const accepted = ports.execute(lease, command);
    if (accepted) {
      pendingCommand = null;
      if (refreshOwn(lease, authorityKey)) {
        if (appendAddress && appendBefore) openAcceptedAppend(lease, authorityKey, appendAddress, appendBefore);
        if (upgradeBefore) expandAcceptedStateUpgrade(lease, authorityKey, upgradeBefore);
      }
    }
    return accepted;
  }
  function fieldIntent(lease: L, event: PrototypeInteractionFieldIntent): boolean {
    if (!owns(lease, event.authorityKey) || typeof event.value !== 'string' || typeof event.baseline !== 'string') return false;
    const key = prototypeInteractionDraftKey(event.address, event.field), model = opening && prototypeInteractionFieldModel(opening.snapshot, event.address, event.field);
    if (!opening?.snapshot.editable || !model || !enabled(model.control) || model.baseline !== event.baseline) return false;
    if (event.phase === 'begin') {
      clearField();field = { lease, authorityKey: event.authorityKey, address: copyAddress(event.address), field: event.field, key, baseline: event.baseline, draft: event.value, composing: false, pendingCommit: false };
      patch({ drafts: freeze({ [key]: event.value }) });return true;
    }
    const held = field;
    if (!held || held.lease !== lease || held.key !== key || held.baseline !== event.baseline) return false;
    if (event.phase === 'cancel') { clearField();return true; }
    held.draft = event.value;
    if (event.phase === 'composition-start') held.composing = true;
    patch({ drafts: freeze({ [key]: event.value }) });
    if (event.phase === 'composition-end') {
      held.composing = false;
      if (held.pendingCommit) {
        const queued = pendingCommand;pendingCommand = null;
        if (!terminal(lease, true)) return false;
        if (queued?.lease === lease) return command(lease, queued.command);
      }
      return true;
    }
    return event.phase === 'commit' ? terminal(lease, true) : true;
  }
  function uiIntent(lease: L, intent: PrototypeInteractionUiIntent): boolean {
    if (!owns(lease, intent.authorityKey) || !opening) return false;
    const snapshot = opening.snapshot, ui = ports.ui();
    switch (intent.kind) {
      case 'menu-toggle': {
        const model = menuModel(snapshot, intent.menu, intent.address);
        if (!snapshot.editable || !model || !enabled(model.control)) return false;
        if (ui.menu?.kind === intent.menu && prototypeInteractionAddressEqual(ui.menu.address, intent.address)) { patch({ menu: null, menuActiveOptionId: '' });return true; }
        const options = model.menu.entries.filter(option => option.kind === 'option' && option.visible && !option.disabled);
        const target = intent.preference === 'last' ? options.at(-1) : intent.preference === 'first' ? options[0] : options.find(option => option.kind === 'option' && option.selected) || options[0];
        patch({ menu: freeze({ kind: intent.menu, address: copyAddress(intent.address) }), menuActiveOptionId: target?.kind === 'option' ? target.id : '' });return true;
      }
      case 'menu-close': if (!ui.menu) return false;patch({ menu: null, menuActiveOptionId: '' });return true;
      case 'menu-active-option': {
        const model = ui.menu && menuModel(snapshot, ui.menu.kind, ui.menu.address);
        if (!model?.menu.entries.some(option => option.kind === 'option' && option.id === intent.id && option.visible && !option.disabled)) return false;
        patch({ menuActiveOptionId: intent.id });return true;
      }
      case 'state-toggle': {
        const action = resolvePrototypeInteractionAction(snapshot, intent.address);
        if (!action?.resetState.visible || !action.resetState.canExpand) return false;
        patch({ stateExpanded: !ui.stateExpanded });return true;
      }
      case 'keyboard-capture': if (intent.active && !enabled(snapshot.trigger.keyboard)) return false;patch({ keyboardCapture: intent.active });return true;
      case 'keyboard-input': {
        if (!snapshot.editable || !enabled(snapshot.trigger.keyboard) || intent.input.isComposing || intent.input.keyCode === 229 || intent.input.repeat) return false;
        const raw = intent.input;
        if (typeof raw.key !== 'string' || typeof raw.code !== 'string' || !Number.isSafeInteger(raw.keyCode) || raw.keyCode < 0
          || [raw.repeat, raw.isComposing, raw.shiftKey, raw.ctrlKey, raw.altKey, raw.metaKey].some(value => typeof value !== 'boolean')) return false;
        const input = freeze({ key: raw.key, code: raw.code, keyCode: raw.keyCode, repeat: raw.repeat, isComposing: raw.isComposing,
          shiftKey: raw.shiftKey, ctrlKey: raw.ctrlKey, altKey: raw.altKey, metaKey: raw.metaKey });
        const chord = ports.keyboardChord(lease, input);
        if (!chord || !owns(lease, intent.authorityKey) || !['KEYBOARD', 'GAMEPAD'].includes(chord.triggerDevice) || !chord.keyCodes.length || chord.keyCodes.length > 16 || !chord.keyCodes.every(code => Number.isSafeInteger(code) && code > 0)) return false;
        return command(lease, { kind: 'interaction-keyboard', authorityKey: intent.authorityKey, triggerDevice: chord.triggerDevice, keyCodes: freeze([...chord.keyCodes]) });
      }
      case 'drag-start': {
        if (field && !terminal(lease, true) || !opening || !owns(lease, intent.authorityKey)) return false;
        const action = resolvePrototypeInteractionAction(opening.snapshot, intent.address);
        if (intent.address.scope !== 'root' || !opening.snapshot.editable || !action?.canDrag) return false;
        drag = { lease, authorityKey: intent.authorityKey, address: copyAddress(intent.address)!, ordered: ordered(opening.snapshot) };
        patch({ drag: freeze({ sourceIndex: intent.address.actionIndex, overIndex: null, placement: null }) });return true;
      }
      case 'drag-over': {
        if (!drag || drag.lease !== lease || drag.ordered !== ordered(snapshot) || !Number.isSafeInteger(intent.index) || intent.index < 0 || intent.index > snapshot.rootActions.length || !['before', 'after'].includes(intent.placement)) return false;
        patch({ drag: freeze({ sourceIndex: drag.address.actionIndex, overIndex: intent.index, placement: intent.placement }) });return true;
      }
      case 'drag-end': case 'drag-cancel': clearDrag();return true;
    }
  }
  const cancel = () => { clearField();clearDrag();patch({ menu: null, menuActiveOptionId: '', keyboardCapture: false });ports.hidden(false); };
  return { adopt, reset, command, fieldIntent, uiIntent, cancel,
    settleForMainPanel(lease: L) {
      if (!ports.current(lease) || pendingCommand) return false;
      return terminal(lease, true) && ports.current(lease);
    },
    cancelLease(lease: L, authorityKey: string) { if (!owns(lease, authorityKey)) return false;cancel();return true; } };
}
