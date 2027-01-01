import { planPrototypeInteractionDestinationBatch } from './prototype-interaction-destination-plan.js';

const fingerprint = value => JSON.stringify(value);
const destinationTypes = new Set(['NAVIGATE', 'SWAP_STATE', 'SCROLL_TO', 'OVERLAY', 'SWAP_OVERLAY']);
const overlayTypes = new Set(['OVERLAY', 'SWAP_OVERLAY']);
const normalizedType = value => value === 'SWAP' ? 'SWAP_OVERLAY' : value;

function actionAddress(value) {
  if (!value || !Number.isInteger(value.actionIndex) || value.actionIndex < 0) return null;
  if (value.scope === 'root' && value.branchIndex === null && value.branchActionIndex === null)
    return Object.freeze({ scope: 'root', actionIndex: value.actionIndex, branchIndex: null, branchActionIndex: null });
  if (value.scope === 'branch' && [0, 1].includes(value.branchIndex)
    && Number.isInteger(value.branchActionIndex) && value.branchActionIndex >= 0)
    return Object.freeze({ scope: 'branch', actionIndex: value.actionIndex,
      branchIndex: value.branchIndex, branchActionIndex: value.branchActionIndex });
  return null;
}

/** Native glue for a captured destination command, not another document writer.
 * Pure native array transformations are injected because the retained root and
 * conditional mutation helpers also install records. Their exact action grammar,
 * cloning/replacement and destination defaults remain in the native bindings.
 *
 * commit(source, {nodeId, interactionId, destinationId, address, authorityKey},
 * metadata) preflights the complete opening cohort and captured dependencies,
 * plans isolated full successors, then calls installBatch exactly once.
 * installBatch(entries, {metadata, historyLabel}) is the existing synchronous
 * captured installer/history/publication owner and returns {installed:true}.
 * No-op/denied plans never call it or create a history snapshot.
 *
 * Root actions retain their existing overlay initialization / first-Flow intent.
 * Conditional Then/Else destinations retain the existing child-only behavior;
 * their planner incidental decisions are explicitly required:false.
 */
export function createPrototypeInteractionCapturedDestination(native) {
  for (const name of ['getNodeById', 'readRecordVersion', 'currentPage', 'getInteractionEditor',
    'getAuthorityKey', 'allowsMutation', 'prepareMutation', 'getResolvedInteractions',
    'prototypeInteractionMutationTargets', 'nodeEffectivelyLocked', 'cloneRecord',
    'prototypeInteractionActionType', 'prototypeDestinationOptions', 'prototypeStartingPointsForPage',
    'prototypeFirstFlowStartingPointOwner', 'prototypeNodeCanOwnFlowStartingPoint',
    'prototypeNodeWithFlowStartingPoint', 'transformRootActionInteractions',
    'transformBranchActionInteractions', 'initializeOverlayDestination', 'installBatch']) {
    if (typeof native?.[name] !== 'function')
      throw new TypeError(`Captured Prototype destination requires native ${name}`);
  }

  function commit(source, command, metadata) {
    try {
      const address = actionAddress(command?.address);
      if (!source?.page || !Array.isArray(source.records) || !command || !address
        || typeof command.nodeId !== 'string' || !command.nodeId
        || typeof command.interactionId !== 'string' || !command.interactionId
        || typeof command.destinationId !== 'string' || !command.destinationId
        || typeof command.authorityKey !== 'string' || !command.authorityKey
        || source.interactionCatalog?.authorityKey !== command.authorityKey
        || typeof metadata?.isCurrent !== 'function') return false;
      const { nodeId, interactionId, destinationId, authorityKey } = command;
      const page = source.page, editor = native.getInteractionEditor();
      const captures = new Map();let pageReceipt = null;
      for (const entry of source.records) {
        if (!entry || !['page', 'document'].includes(entry.owner) || typeof entry.id !== 'string' || !entry.id
          || !entry.record || entry.record.id !== entry.id || typeof entry.version !== 'string' || !entry.version
          || typeof entry.fingerprint !== 'string' || fingerprint(entry.record) !== entry.fingerprint) return false;
        if (entry.owner === 'page') {
          if (pageReceipt || entry.id !== page.id || entry.record !== page) return false;
          pageReceipt = entry;
        } else {
          if (captures.has(entry.id)) return false;
          captures.set(entry.id, entry);
        }
      }
      if (!pageReceipt || !editor || editor.nodeId !== nodeId || editor.interactionId !== interactionId
        || editor.playheadDraft) return false;
      function current() {
        return metadata.isCurrent() === true && native.allowsMutation() === true
          && native.getInteractionEditor() === editor && !editor.playheadDraft
          && native.getAuthorityKey(editor) === authorityKey
          && native.currentPage() === page
          && native.readRecordVersion('page', page.id, page) === pageReceipt.version
          && fingerprint(page) === pageReceipt.fingerprint && metadata.isCurrent() === true;
      }
      function captured(id, writable = false) {
        const entry = captures.get(id), live = native.getNodeById(id);
        return entry && entry.record === live && live.pageId === page.id
          && native.readRecordVersion('document', id, live) === entry.version
          && fingerprint(live) === entry.fingerprint
          && (!writable || native.nodeEffectivelyLocked(live) === false) ? live : null;
      }
      function dependenciesCurrent() {
        for (const entry of captures.values()) {
          const live = native.getNodeById(entry.id);
          if (live !== entry.record || native.readRecordVersion('document', entry.id, live) !== entry.version
            || fingerprint(live) !== entry.fingerprint) return false;
        }
        return current();
      }
      if (!current() || native.prepareMutation(metadata) !== true || !dependenciesCurrent()) return false;
      const sourceNode = captured(nodeId, true), destination = captured(destinationId);
      if (!sourceNode || !destination) return false;
      const resolved = native.prototypeInteractionMutationTargets(nodeId, interactionId);
      // The ordinary native resolver filters missing interactions. A captured
      // matching opening instead keeps its complete exact, unfiltered cohort.
      const cohort = Array.isArray(editor.matchingTargets) && editor.matchingTargets.length > 1
        ? editor.matchingTargets : resolved;
      if (!Array.isArray(cohort) || !cohort.length) return false;
      const targets = [], seen = new Set();let expectedType = null;
      const locate = interaction => {
        const root = Array.isArray(interaction?.actions) ? interaction.actions[address.actionIndex] : null;
        if (!root) return null;
        if (address.scope === 'root') return root;
        if (native.prototypeInteractionActionType({ actions: [root] }) !== 'CONDITIONAL') return null;
        const children = root.conditionalBlocks?.[address.branchIndex]?.actions;
        return Array.isArray(children) ? children[address.branchActionIndex] || null : null;
      };
      // Every peer's exact addressed family and destination eligibility is
      // checked before either pure transform can run. Partial surviving peers
      // and interaction-ID translation collisions deny the entire command.
      for (const target of cohort) {
        if (!target || typeof target.nodeId !== 'string' || !target.nodeId || seen.has(target.nodeId)
          || typeof target.interactionId !== 'string' || !target.interactionId) return false;
        const targetNode = captured(target.nodeId, true);
        if (!targetNode) return false;
        const items = native.getResolvedInteractions(targetNode);
        if (!Array.isArray(items)) return false;
        const matches = items.filter(item => String(item?.id || '') === target.interactionId);
        if (matches.length !== 1 || target.interactionId !== interactionId
          && items.some(item => String(item?.id || '') === interactionId)) return false;
        const action = locate(matches[0]);
        const type = normalizedType(native.prototypeInteractionActionType({ actions: action ? [action] : [] }));
        if (!action || !destinationTypes.has(type) || expectedType !== null && type !== expectedType) return false;
        const options = native.prototypeDestinationOptions(targetNode, type);
        if (!Array.isArray(options) || !options.some(option => option?.value === destinationId && !option.disabled)) return false;
        expectedType = type;seen.add(target.nodeId);
        targets.push(Object.freeze({ nodeId: target.nodeId, interactionId: target.interactionId,
          actionIndex: address.actionIndex, address }));
      }
      if (!targets.some(target => target.nodeId === nodeId && target.interactionId === interactionId)
        || !dependenciesCurrent()) return false;

      let firstFlow = { required: false };
      if (address.scope === 'root' && expectedType === 'NAVIGATE') {
        const owner = native.prototypeFirstFlowStartingPointOwner({ sourceNode, page,
          startingPoints: native.prototypeStartingPointsForPage(page), getNodeById: native.getNodeById });
        if (owner && native.prototypeNodeCanOwnFlowStartingPoint(owner)) {
          if (captured(owner.id, true) !== owner) return false;
          firstFlow = { required: true, nodeId: owner.id,
            transform: ({ node }) => native.prototypeNodeWithFlowStartingPoint(node, 'Flow 1') };
        }
      }
      const overlayInitialization = { required: address.scope === 'root'
        && overlayTypes.has(expectedType) && destination.destinationIsOverlay !== true,
      transform: ({ node }) => native.initializeOverlayDestination(node) };
      if (!dependenciesCurrent()) return false;

      const plan = planPrototypeInteractionDestinationBatch({ pageId: page.id, actionType: expectedType,
        destinationId, capturedRecords: source.records, targets, getNodeById: native.getNodeById,
        readRecordVersion: (id, node) => native.readRecordVersion('document', id, node),
        nodeEffectivelyLocked: native.nodeEffectivelyLocked, isCurrent: current,
        cloneRecord: native.cloneRecord, firstFlow, overlayInitialization,
        transformSource({ node, interactionId: targetId, actionIndex, address: targetAddress, destination: readDestination }) {
          const baseline = native.getResolvedInteractions(node);
          if (!Array.isArray(baseline)) throw new TypeError('Invalid native resolved Interaction array');
          const items = baseline.map(item => native.cloneRecord(item));
          const translated = targetId !== interactionId ? items.map(item => String(item?.id || '') === targetId
            ? { ...item, id: interactionId } : item) : items;
          const transform = targetAddress.scope === 'root'
            ? native.transformRootActionInteractions : native.transformBranchActionInteractions;
          const result = transform({ items: translated, interactionId, actionIndex,
            branchIndex: targetAddress.branchIndex, branchActionIndex: targetAddress.branchActionIndex,
            sourceNode: node, destination: readDestination, actionType: expectedType });
          if (!Array.isArray(result)) throw new TypeError('Invalid native destination Interaction transform');
          const next = targetId !== interactionId ? result.map(item => String(item?.id || '') === interactionId
            ? { ...item, id: targetId } : item) : result;
          return { ...node, prototypeInteractions: next };
        },
      });
      if (!plan?.entries.length || !dependenciesCurrent()) return false;
      const installed = native.installBatch(plan.entries, Object.freeze({ metadata,
        historyLabel: address.scope === 'root' ? 'change prototype destination' : 'change prototype conditional destination' }));
      return !!installed && typeof installed.then !== 'function' && installed.installed === true;
    } catch { return false; }
  }
  return Object.freeze({ commit });
}
