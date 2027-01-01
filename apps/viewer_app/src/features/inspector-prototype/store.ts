import { createStore, type StoreApi } from 'zustand/vanilla';
import type { PrototypeCommand, PrototypeEngine, PrototypeMainPanelIntent, PrototypeMenu, PrototypeOperation, PrototypeSnapshot } from './types';
import type { PrototypeInteractionCommand } from './interaction-types';
import type { PrototypeInteractionEditorUi, PrototypeInteractionFieldIntent, PrototypeInteractionUiIntent } from '../../components/molecules/PrototypeInteractionContext';
import { copyPrototypeInteractionPresentation } from './interaction-presentation-copy';
import { closedPrototypeInteractionUi, createPrototypeInteractionController } from './interaction-controller';

export interface PrototypeState {
  /** Displayed receipt; native capture tokens remain private to the lease. */
  token: string | null;
  snapshot: PrototypeSnapshot | null;
  settingsExpanded: boolean;
  dismissedHints: readonly string[];
  menu: PrototypeMenu | null;
  titleEditing: boolean;
  titleDraft: string;
  descriptionEditing: boolean;
  descriptionText: string;
  descriptionHtml: string;
  interactionUi: PrototypeInteractionEditorUi;
  interactionHidden: boolean;
  connect(engine: PrototypeEngine): void;
  disconnect(): void;
  publish(): void;
  /** A navigation that retires its native scope returns false after dispatch;
   * the next authoritative scope is published with a fresh displayed receipt. */
  command(token: string, command: PrototypeCommand, anchor?: HTMLElement): boolean;
  openMenu(token: string, menu: PrototypeMenu): boolean;
  closeMenu(token: string): boolean;
  showSettings(token: string): boolean;
  dismissHint(token: string, id: string): boolean;
  beginTitle(token: string): boolean;
  updateTitle(token: string, value: string): boolean;
  finishTitle(token: string, commit: boolean): boolean;
  beginDescription(token: string): boolean;
  /** Only the initiating host receives this exact owned follow-up receipt. */
  followUp(token: string, intent: PrototypeMainPanelIntent, anchor?: HTMLElement): string | null;
  updateDescription(token: string, text: string, html: string): boolean;
  finishDescription(token: string, commit: boolean): boolean;
  cancelInteractions(): void;
  interactionCommand(token: string, command: PrototypeInteractionCommand): boolean;
  /** Consume only the exact native-pinned Close successor for local focus. */
  takeInteractionCloseReceipt(before: string, authorityKey: string): string | null;
  /** A delayed focus check never captures, adopts or publishes native scope. */
  isInteractionCloseReceiptCurrent(receipt: string): boolean;
  interactionField(token: string, event: PrototypeInteractionFieldIntent): boolean;
  interactionIntent(token: string, intent: PrototypeInteractionUiIntent): boolean;
  cancelInteractionEditor(token: string, authorityKey: string): boolean;
  layout(token: string): void;
}
type Lease = { token: string; receipt: string; engine: PrototypeEngine; revision: number; abort: AbortController; released: boolean };
type TitleBaseline = { lease: Lease; nodeId: string; name: string };
type DescriptionBaseline = { lease: Lease; nodeId: string; text: string; html: string };

const closedDrafts = () => ({ titleEditing: false, titleDraft: '', descriptionEditing: false, descriptionText: '', descriptionHtml: '' });
const initialUi = () => ({ ...closedDrafts(), settingsExpanded: false, dismissedHints: Object.freeze([]) as readonly string[], menu: null,
  interactionUi: closedPrototypeInteractionUi(), interactionHidden: false });
const options = (values: PrototypeSnapshot['settings']['models']) => Object.freeze(values.map(value => Object.freeze({
  value: value.value, label: value.label, ...(value.disabled === undefined ? {} : { disabled: value.disabled }),
})));

/** Copy only the declared scalar presentation contract. Native records and DOM
 * carriers cannot enter Zustand through an accidental extra engine property. */
function presentation(value: PrototypeSnapshot): PrototypeSnapshot {
  const settings = value.settings, start = value.startingPoint, node = value.node;
  return Object.freeze({ visible: value.visible, editable: value.editable,
    settings: Object.freeze({ mode: settings.mode, value: settings.value, orientation: settings.orientation,
      width: settings.width, height: settings.height, model: settings.model, models: options(settings.models),
      deviceGroups: Object.freeze(settings.deviceGroups.map(group => Object.freeze(group.map(device => Object.freeze({ value: device.value, meta: device.meta }))))),
      backgroundHex: settings.backgroundHex, thumbnailUrl: settings.thumbnailUrl, thumbnailLabel: settings.thumbnailLabel }),
    flows: Object.freeze(value.flows.map(flow => Object.freeze({ nodeId: flow.nodeId, name: flow.name }))),
    startingPoint: start ? Object.freeze({ nodeId: start.nodeId, nodeName: start.nodeName, name: start.name,
      description: start.description, descriptionHtml: start.descriptionHtml, destinations: options(start.destinations), editable: start.editable }) : null,
    node: node ? Object.freeze({ id: node.id, editable: node.editable, makeVisible: node.makeVisible,
      interactionsVisible: node.interactionsVisible, ownInteractionCount: node.ownInteractionCount,
      interactions: Object.freeze(node.interactions.map(row => Object.freeze({ id: row.id, eventLabel: row.eventLabel,
        actionLabel: row.actionLabel, changeTo: row.changeTo, active: row.active, inherited: row.inherited }))),
      positionVisible: node.positionVisible, positionValue: node.positionValue, positionOptions: options(node.positionOptions),
      overflowVisible: node.overflowVisible, overflowEnabled: node.overflowEnabled, overflowValue: node.overflowValue,
      overflowOptions: options(node.overflowOptions), video: node.video ? Object.freeze({ autoplay: node.video.autoplay, loop: node.video.loop, sound: node.video.sound }) : null }) : null,
    help: Object.freeze(value.help.map(hint => Object.freeze({ id: hint.id, title: hint.title, copy: hint.copy, icon: hint.icon }))),
    interactionOpen: value.interactionOpen,
    ...(value.interaction === undefined ? {} : { interaction: value.interaction ? copyPrototypeInteractionPresentation(value.interaction) : null }) });
}

/** UI drafts never preview canonical records. Only an explicit terminal command
 * reaches native mutation/history; retirement discards drafts without rollback. */
export function createInspectorPrototypeStore(report: (error: unknown) => void = error => console.warn('Prototype interaction failed', error)) {
  let engine: PrototypeEngine | null = null, active: Lease | null = null;
  let title: TitleBaseline | null = null, description: DescriptionBaseline | null = null;
  let revision = 0, sequence = 0, busy = false, reading = false, cleaning = false, pending = false;
  let drainQueued = false, layoutQueued = false, layoutReceipt: string | null = null;
  const retired = new Set<Lease>();
  let execution: { lease: Lease; acknowledged: boolean; closed: boolean } | null = null;
  let acceptedTerminal: Lease | null = null;
  let acceptedSuccessor: { before: Lease; after: Lease } | null = null;
  let closeFocusReceipt: { before: Lease; authorityKey: string; after: Lease } | null = null;
  const interaction = createPrototypeInteractionController<Lease>({
    current,
    read(lease) { if (!current(lease)) return null;const model = lease.engine.read(lease.token);return current(lease) && model?.interaction ? copyPrototypeInteractionPresentation(model.interaction) : null; },
    execute: (lease, command) => execute(lease, command),
    keyboardChord(lease, input) { if (!current(lease) || !lease.engine.keyboardChord) return null;const chord = lease.engine.keyboardChord(lease.token, input);return current(lease) ? chord : null; },
    ui: () => store.getState().interactionUi,
    setUi: ui => store.setState({ interactionUi: ui }),
    hidden: hidden => { if (store.getState().interactionHidden !== hidden) store.setState({ interactionHidden: hidden }); },
  });
  const reportError = (error: unknown) => { try { report(error); } catch { /* Reporting cannot prevent lease cleanup. */ } };
  const same = (lease: Lease) => active === lease && engine === lease.engine && revision === lease.revision && !lease.released && !lease.abort.signal.aborted;
  function current(lease: Lease) {
    if (!same(lease)) return false;
    try { return lease.engine.isCurrent(lease.token) && same(lease); }
    catch (error) { reportError(error);return false; }
  }
  const operation = (lease: Lease, anchor?: HTMLElement): PrototypeOperation => Object.freeze({ sectionToken: lease.token,
    signal: lease.abort.signal, ...(anchor ? { anchor } : {}), isCurrent: () => current(lease) });
  function cleanup() {
    if (busy || reading || cleaning) return;
    cleaning = true;
    try {
      for (const lease of retired) {
        retired.delete(lease);if (lease.released) continue;lease.released = true;
        try { lease.engine.release(lease.token); } catch (error) { reportError(error); }
      }
    } finally { cleaning = false;queuePublish(); }
  }
  function drop(lease: Lease) {
    const held = active === lease;
    if (held) { active = null;title = null;description = null;layoutReceipt = null;interaction.reset(); }
    if (!lease.released) retired.add(lease);
    if (held) store.setState({ token: null, snapshot: null, ...initialUi() });
    lease.abort.abort();cleanup();
  }
  function queuePublish() {
    if (drainQueued || !pending) return;
    drainQueued = true;
    queueMicrotask(() => { drainQueued = false;if (pending && !busy && !reading && !cleaning) store.getState().publish(); });
  }
  function own(receipt: string) {
    const lease = active;
    if (!lease || lease.receipt !== receipt || store.getState().token !== receipt) return null;
    if (!current(lease)) { drop(lease);pending = true;queuePublish();return null; }
    return lease;
  }
  function run(receipt: string, action: (lease: Lease) => boolean, publish = false) {
    if (busy || reading || cleaning) return false;
    let lease: Lease | null = null, accepted = false;
    busy = true;
    try {
      lease = own(receipt);if (!lease) return false;
      accepted = action(lease);
      if (!current(lease)) {
        const successor = acceptedSuccessor;
        if (accepted && successor?.before === lease && current(successor.after)) return true;
        if (successor?.before === lease) { drop(successor.after);pending = true; }
        const ownTerminal = accepted && acceptedTerminal === lease && same(lease);
        acceptedTerminal = null;drop(lease);pending = true;return ownTerminal;
      }
      return accepted;
    } catch (error) { reportError(error);if (lease) {
      if (acceptedSuccessor?.before === lease) drop(acceptedSuccessor.after);
      drop(lease);
    }pending = true;return false; }
    finally { acceptedTerminal = null;acceptedSuccessor = null;busy = false;cleanup();if (publish && accepted || pending) store.getState().publish(); }
  }
  function clearDrafts() {
    title = null;description = null;
    const state = store.getState();
    if (state.titleEditing || state.descriptionEditing || state.titleDraft || state.descriptionText || state.descriptionHtml) store.setState(closedDrafts());
  }
  function menuAllowed(snapshot: PrototypeSnapshot | null, menu: PrototypeMenu) {
    if (!snapshot?.visible || !snapshot.editable) return false;
    if (menu === 'device') return true;
    if (menu === 'model') return snapshot.settings.mode === 'PRESET' && snapshot.settings.models.some(value => !value.disabled);
    if (menu === 'flow-destination') return !!snapshot.startingPoint?.editable && snapshot.startingPoint.destinations.some(value => !value.disabled);
    if (menu === 'position') return !!snapshot.node?.editable && snapshot.node.positionVisible && snapshot.node.positionOptions.some(value => !value.disabled);
    return menu === 'overflow' && !!snapshot.node?.editable && snapshot.node.overflowVisible && snapshot.node.overflowEnabled && snapshot.node.overflowOptions.some(value => !value.disabled);
  }
  function invokeNative(lease: Lease, dispatch: (operation: PrototypeOperation) => boolean, anchor?: HTMLElement) {
    if (!current(lease) || execution) return false;
    acceptedTerminal = null;
    const stamp = { lease, acknowledged: false, closed: false };execution = stamp;
    const captured = Object.freeze({ ...operation(lease, anchor), acknowledgeOwnUiTransition: () => {
      if (execution !== stamp || stamp.closed || stamp.acknowledged || !same(lease)) return false;
      stamp.acknowledged = true;return true;
    } });
    let accepted = false;
    try { accepted = dispatch(captured); }
    finally { stamp.closed = true;if (execution === stamp) execution = null; }
    if (!accepted || !same(lease)) return false;
    if (current(lease)) return true;
    if (!stamp.acknowledged) return false;
    // Only the exact acknowledged terminal survives its intentional native
    // retirement. No later command may write through the old section token.
    acceptedTerminal = lease;return true;
  }
  function closeForFollowUp(lease: Lease, anchor?: HTMLElement): Lease | null {
    const returned: { token: string | null } = { token: null };
    const accepted = invokeNative(lease, captured => {
      if (!lease.engine.closeTransientForFollowUp) {
        return lease.engine.closeTransient(lease.token, captured);
      }
      returned.token = lease.engine.closeTransientForFollowUp(lease.token, captured);
      return typeof returned.token === 'string' && !!returned.token;
    }, anchor);
    const nextToken = typeof returned.token === 'string' && returned.token ? returned.token : null;
    if (!nextToken || nextToken === lease.token) return accepted && same(lease)
      && (!anchor || anchor.isConnected) && current(lease) ? lease : null;
    const successor: Lease = { token: nextToken, receipt: `prototype-ui-${++sequence}`,
      engine: lease.engine, revision: lease.revision, abort: new AbortController(), released: false };
    let adopted = false;
    try {
      if (!accepted || !same(lease) || acceptedTerminal !== lease || current(lease)
        || anchor && !anchor.isConnected) return null;
      if (!same(lease) || !successor.engine.isCurrent(successor.token)) return null;
      const model = successor.engine.read(successor.token);
      if (!same(lease) || !model?.visible || model.interactionOpen !== false || model.interaction != null
        || !successor.engine.isCurrent(successor.token) || anchor && !anchor.isConnected) return null;
      const snapshot = presentation(model);
      if (!same(lease) || !successor.engine.isCurrent(successor.token)) return null;
      const before = store.getState().snapshot;
      if (!before || before.node?.id !== snapshot.node?.id
        || before.startingPoint?.nodeId !== snapshot.startingPoint?.nodeId) return null;
      active = successor;adopted = true;acceptedTerminal = null;
      acceptedSuccessor = { before: lease, after: successor };
      lease.abort.abort();retired.add(lease);
      if (!same(successor)) return null;
      title = null;description = null;layoutReceipt = null;interaction.reset();
      if (!same(successor)) return null;
      store.setState({ token: successor.receipt, snapshot, ...closedDrafts(), menu: null });
      if (!current(successor)) { drop(successor);pending = true;return null; }
      return successor;
    } finally { if (!adopted) { successor.abort.abort();retired.add(successor); } }
  }
  function followUp(receipt: string, intent: PrototypeMainPanelIntent, anchor?: HTMLElement) {
    if (!intent || !['menu', 'title', 'description'].includes(intent.kind) || anchor && !anchor.isConnected) return null;
    const result: { receipt: string | null } = { receipt: null };
    const accepted = run(receipt, lease => {
      const state = store.getState(), start = state.snapshot?.startingPoint;
      if (intent.kind === 'menu' ? state.menu === intent.menu || !menuAllowed(state.snapshot, intent.menu)
        : !state.snapshot?.editable || !start?.editable || (intent.kind === 'title' ? state.titleEditing : state.descriptionEditing)) return false;
      if (!interaction.settleForMainPanel(lease)) return false;
      const next = closeForFollowUp(lease, anchor);
      if (!next || !current(next)) return false;
      const snapshot = next.engine.read(next.token);
      if (!snapshot?.visible || !current(next) || anchor && !anchor.isConnected) return false;
      const copied = presentation(snapshot), nextStart = copied.startingPoint;
      clearDrafts();if (!current(next)) return false;
      if (intent.kind === 'menu') {
        if (!menuAllowed(copied, intent.menu)) return false;
        store.setState({ snapshot: copied, menu: intent.menu });
      } else {
        if (!copied.editable || !nextStart?.editable || !start || start.nodeId !== nextStart.nodeId
          || (intent.kind === 'title' ? start.name !== nextStart.name
            : start.description !== nextStart.description || start.descriptionHtml !== nextStart.descriptionHtml)) return false;
        if (intent.kind === 'title') {
          title = { lease: next, nodeId: nextStart.nodeId, name: nextStart.name };
          store.setState({ snapshot: copied, menu: null, titleEditing: true, titleDraft: nextStart.name });
        } else {
          description = { lease: next, nodeId: nextStart.nodeId, text: nextStart.description, html: nextStart.descriptionHtml };
          store.setState({ snapshot: copied, menu: null, descriptionEditing: true, descriptionText: nextStart.description, descriptionHtml: nextStart.descriptionHtml });
        }
      }
      if (!current(next) || anchor && !anchor.isConnected) return false;
      result.receipt = next.receipt;return true;
    }, true);
    return accepted && result.receipt && store.getState().token === result.receipt ? result.receipt : null;
  }
  function execute(lease: Lease, command: PrototypeCommand, anchor?: HTMLElement) {
    if (command.kind === 'interaction-close' && lease.engine.closeTransientForFollowUp) {
      const next = closeForFollowUp(lease, anchor);
      if (!next || next === lease || !current(next)) return false;
      closeFocusReceipt = { before: lease, authorityKey: command.authorityKey, after: next };
      return true;
    }
    return invokeNative(lease, captured => lease.engine.execute(lease.token, Object.freeze({ ...command }), captured), anchor);
  }
  const store: StoreApi<PrototypeState> = createStore<PrototypeState>((set, get) => ({
    token: null, snapshot: null, ...initialUi(),
    connect(next) {
      if (engine === next) { get().publish();return; }
      closeFocusReceipt = null;
      const connection = ++revision;engine = next;
      if (active) drop(active);
      if (connection === revision && engine === next) get().publish();
    },
    disconnect() {
      if (!engine && !active) return;
      closeFocusReceipt = null;
      const connection = ++revision;engine = null;
      if (active) drop(active);
      if (connection === revision) { title = null;description = null;layoutReceipt = null;set({ token: null, snapshot: null, ...initialUi() }); }
      cleanup();queuePublish();
    },
    publish() {
      if (busy || reading || cleaning) { pending = true;return; }
      reading = true;pending = false;let lease: Lease | null = null;
      try {
        if (active) { const previous = active;if (!current(previous)) drop(previous); }
        if (!active && engine) {
          const owner = engine, connection = revision, token = owner.capture();
          if (token) {
            const captured: Lease = { token, receipt: `prototype-ui-${++sequence}`, engine: owner, revision: connection, abort: new AbortController(), released: false };
            if (engine !== owner || revision !== connection || active) { captured.abort.abort();retired.add(captured); }
            else active = captured;
          }
        }
        lease = active;if (!lease) return;
        if (!current(lease)) { drop(lease);return; }
        const model = lease.engine.read(lease.token);
        if (!current(lease)) { drop(lease);return; }
        if (!model?.visible) { drop(lease);return; }
        const snapshot = presentation(model);
        if (!current(lease)) { drop(lease);return; }
        const start = snapshot.startingPoint;
        const keepTitle = !!title && title.lease === lease && !!start?.editable && snapshot.editable && title.nodeId === start.nodeId && title.name === start.name;
        const keepDescription = !!description && description.lease === lease && !!start?.editable && snapshot.editable
          && description.nodeId === start.nodeId && description.text === start.description && description.html === start.descriptionHtml;
        if (!keepTitle) title = null;
        if (!keepDescription) description = null;
        const menu = get().menu;
        set({ token: lease.receipt, snapshot, menu: menu && menuAllowed(snapshot, menu) ? menu : null,
          ...(!keepTitle ? { titleEditing: false, titleDraft: '' } : {}),
          ...(!keepDescription ? { descriptionEditing: false, descriptionText: '', descriptionHtml: '' } : {}) });
        interaction.adopt(lease, snapshot.interaction ?? null);
      } catch (error) { reportError(error);if (lease) drop(lease);else if (active) drop(active); }
      finally { reading = false;cleanup();queuePublish(); }
    },
    command(receipt, command, anchor) {
      if ('authorityKey' in command) return get().interactionCommand(receipt, command);
      if (anchor && !anchor.isConnected) return false;
      return run(receipt, lease => {
        if (!get().snapshot?.visible) return false;
        if (!execute(lease, command, anchor)) return false;
        title = null;description = null;set({ ...closedDrafts(), menu: null });return true;
      }, true);
    },
    openMenu(receipt, menu) {
      return followUp(receipt, { kind: 'menu', menu }) !== null;
    },
    closeMenu(receipt) { return run(receipt, () => { if (!get().menu) return false;set({ menu: null });return true; }); },
    showSettings(receipt) { return run(receipt, () => {
      if (!get().snapshot?.visible || get().settingsExpanded) return false;set({ settingsExpanded: true });return true;
    }); },
    dismissHint(receipt, id) { return run(receipt, () => {
      if (!get().snapshot?.help.some(hint => hint.id === id) || get().dismissedHints.includes(id)) return false;
      set({ dismissedHints: Object.freeze([...get().dismissedHints, id]) });return true;
    }); },
    beginTitle(receipt) { return followUp(receipt, { kind: 'title' }) !== null; },
    updateTitle(receipt, value) { return run(receipt, lease => {
      if (!title || title.lease !== lease || !get().titleEditing || get().titleDraft === value) return false;
      set({ titleDraft: value });return true;
    }); },
    finishTitle(receipt, commit) { return run(receipt, lease => {
      const held = title, draft = get().titleDraft;
      if (!held || held.lease !== lease || !get().titleEditing) return false;
      // Consume before dispatch. Synchronous publication/Enter/blur cannot issue
      // a second terminal command, including when native execution throws.
      title = null;set({ titleEditing: false, titleDraft: '' });
      if (!commit || draft === held.name) return true;
      return execute(lease, { kind: 'flow-rename', value: draft });
    }, true); },
    beginDescription(receipt) { return followUp(receipt, { kind: 'description' }) !== null; },
    followUp,
    updateDescription(receipt, text, html) { return run(receipt, lease => {
      if (!description || description.lease !== lease || !get().descriptionEditing || get().descriptionText === text && get().descriptionHtml === html) return false;
      set({ descriptionText: text, descriptionHtml: html });return true;
    }); },
    finishDescription(receipt, commit) { return run(receipt, lease => {
      const held = description, text = get().descriptionText, html = get().descriptionHtml;
      if (!held || held.lease !== lease || !get().descriptionEditing) return false;
      description = null;set({ descriptionEditing: false, descriptionText: '', descriptionHtml: '' });
      if (!commit || text === held.text && html === held.html) return true;
      return execute(lease, { kind: 'flow-description', text, html });
    }, true); },
    cancelInteractions() {
      title = null;description = null;interaction.cancel();const state = get();
      if (state.menu || state.titleEditing || state.descriptionEditing || state.titleDraft || state.descriptionText || state.descriptionHtml) set({ ...closedDrafts(), menu: null });
    },
    interactionCommand(receipt, command) { closeFocusReceipt = null;return run(receipt, lease => interaction.command(lease, command), true); },
    takeInteractionCloseReceipt(before, authorityKey) {
      const held = closeFocusReceipt;
      if (!held || held.before.receipt !== before || held.authorityKey !== authorityKey) return null;
      closeFocusReceipt = null;
      if (busy || reading || cleaning || !current(held.after) || get().token !== held.after.receipt
        || get().snapshot?.interactionOpen !== false || get().snapshot?.interaction != null) return null;
      return held.after.receipt;
    },
    isInteractionCloseReceiptCurrent(receipt) {
      const held = active;
      if (!held || busy || reading || cleaning || held.receipt !== receipt || !current(held)) return false;
      const state = get();
      return same(held) && state.token === receipt && state.snapshot?.interactionOpen === false
        && state.snapshot.interaction == null;
    },
    interactionField(receipt, event) { closeFocusReceipt = null;return run(receipt, lease => interaction.fieldIntent(lease, event), event.phase === 'commit' || event.phase === 'composition-end'); },
    interactionIntent(receipt, intent) { return run(receipt, lease => interaction.uiIntent(lease, intent), intent.kind === 'keyboard-input' || intent.kind === 'drag-start'); },
    cancelInteractionEditor(receipt, authorityKey) { return run(receipt, lease => interaction.cancelLease(lease, authorityKey)); },
    layout(receipt) {
      if (busy || reading || cleaning) {
        layoutReceipt = receipt;
        if (!layoutQueued) { layoutQueued = true;queueMicrotask(() => {
          layoutQueued = false;const queued = layoutReceipt;layoutReceipt = null;if (queued) get().layout(queued);
        }); }
        return;
      }
      let lease: Lease | null = null;busy = true;
      try { lease = own(receipt);if (lease) {
        lease.engine.layout(lease.token);if (!current(lease)) { drop(lease);pending = true; }
      } } catch (error) { reportError(error);if (lease) drop(lease);pending = true; }
      finally { busy = false;cleanup();if (pending) get().publish(); }
    },
  }));
  return store;
}
