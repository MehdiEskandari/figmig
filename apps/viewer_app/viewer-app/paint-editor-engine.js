import { createInspectorPaintCapture } from './inspector-paint-capture.js';

const auxiliary = new Set(['pageBackground', 'drawColor', 'designPencilStrokes', 'styleVariableDraft']);
const completionStatuses = new Set(['committed', 'unchanged', 'cancelled', 'released', 'rejected']);
const uiKeys = new Set(['tab', 'model', 'blendMenuOpen', 'modelMenuOpen', 'contrastOpen', 'contrastDetailsOpen',
  'contrastSettingsOpen', 'contrastCategory', 'contrastLevel', 'activeGradientStop', 'gradientTypeMenuOpen',
  'gradientStopColorOpen', 'mediaScaleMenuOpen', 'patternSourcePicking', 'librarySearch', 'libraryFilter',
  'libraryMenuOpen', 'librariesGrid', 'swatchSet', 'swatchMenuOpen', 'shaderOpen', 'shaderSearch',
  'shaderUpgradeOpen', 'providerStyleViewerId', 'styleEditorId', 'styleEditorDirty', 'definitionDraftOpen',
  'definitionKind', 'definitionAliasPickerOpen']);
const scalar = value => value === null || ['string', 'boolean'].includes(typeof value)
  || typeof value === 'number' && Number.isFinite(value);
const uiCopy = value => value && typeof value === 'object'
  && Object.entries(value).every(([key, entry]) => uiKeys.has(key) && scalar(entry))
  ? Object.freeze({ ...value }) : null;
const rejected = () => Object.freeze({ status: 'rejected', accepted: false });
let sequence = 0;

/** Concrete, unmounted PaintEditorEngine orchestration. All records, prepared
 * assets, plans and native gesture handles stay in this module/native ports.
 * Only opaque tokens, detached presentation and scalar UI results escape.
 *
 * capture: existing createInspectorPaintCapture ports (consume/inspect supplied
 * here). Optional native canInspect admits only ordinary Fill/Stroke tab and
 * captured provider-style details through the no-write inspection protocol.
 * It cannot admit Draw, nested-stop or record mutation commands. A denied
 * inspection may use the ordinary editable command policy, never vice versa.
 * project(snapshot,target,ui,{isCurrent,selectionStyle?}): existing presentation
 * over this captured closure. readGradientStop(snapshot,index) returns a stable
 * opaque native identity (or null) for the exact sorted stop across all captured
 * slot owners. It is required only for stop-specific intents/nested reads. It
 * must validate real native stops; never rediscover current selection.
 * readUi(token): canonical typed store UI, not a second native picker model.
 * values: createPaintEditorValues result; planRecords/planAuxiliary: existing
 * pure planners. install(snapshot,plan,protocol,lifecycle) MUST declare exact successor
 * refs+versions, silently install, acknowledge, then return true. No publication.
 * Engine publishes only AFTER consume returns successful, including async work.
 * protocol.publicationCurrent is separate from the checkpoint writer guard:
 * it becomes current only after complete consume acceptance and retires on any
 * later accepted operation or foreign source/scope replacement.
 *
 * begin(snapshot,target,control,kind) -> {handle,value:string}; native handle owns
 * history/preview/rollback. finish(snapshot,handle,reason,protocol) -> completion;
 * native finish MUST explicitly acknowledge or acceptUnchanged, not just release.
 * releaseGesture(handle,reason) handles stale/replaced resources and owned-only
 * cancellation; it must never restore a foreign record or truncate newer history.
 *
 * commands[kind](snapshot,target,command,protocol) -> boolean | {accepted,ui?,definitionToken?,navigationToken?,closed?}
 * are REQUIRED for unsupported values domains (bindings/definitions/navigation,
 * contrast/media session/shader/pattern source). Missing ports reject; no stub
 * success. Navigation stages only under the original capture and unchanged ACK;
 * its independent one-use ticket is opened by the typed host after delivery.
 * The actual clicked element travels only as protocol.anchor, never an intent.
 * create-definition may transfer a current opaque token from ports.definition.
 * That namespace owns the definition lifetime after delivery; failed delivery
 * closes only the returned token and cannot close a later definition session.
 *
 * request(snapshot,target,request,{signal,isCurrent}) prepares private async data
 * after a native checkpoint exists. commitRequest(...,prepared,protocol) performs
 * its guarded synchronous install. disposeRequest(prepared,{accepted}) releases
 * resources; no accepted server side effect is rolled back by this owner.
 * Native open adapters may supply requestForTarget(target) for selection-color
 * keys/entrance policy; it runs only at open, never completion. resolveTarget
 * MUST additionally return selectionStyle:boolean for Selection Colors, pinned
 * from that original scope.entry.styleId (including style-labeled unbound rows).
 * This scalar stays private and accompanies every record plan after detachment.
 * lifecycle is {kind,handle,control?/command?/request?}; only previews carry the
 * native gesture handle. Discrete/request installers own their native history.
 */
export function createPaintEditorEngine(ports) {
  for (const name of ['project', 'readUi', 'planRecords', 'planAuxiliary', 'install', 'begin',
    'finish', 'releaseGesture', 'publish']) {
    if (typeof ports?.[name] !== 'function') throw new TypeError(`Paint editor engine requires ${name}`);
  }
  if (!ports.values?.value || !ports.values?.command) throw new TypeError('Paint editor engine requires values');
  let editor = null, gesture = null, opening = null, payload = null, disposed = false;
  const report = error => { try { ports.report?.(error); } catch {} };
  const asynchronous = value => {
    if (!value || typeof value.then !== 'function') return false;
    Promise.resolve(value).catch(report);
    return true;
  };
  const raw = ports.capture;
  const capture = createInspectorPaintCapture({ ...raw,
    resolveTarget(request, context) {
      const resolved = raw.resolveTarget(request, context);
      if (request.collection === 'selectionColors' && typeof resolved?.selectionStyle !== 'boolean') return null;
      if (resolved) opening = { request, context,
        ...(request.collection === 'selectionColors' ? { selectionStyle: resolved.selectionStyle } : {}),
        sources: resolved.sources.map(({ owner, id }) => Object.freeze({ owner, id })),
        slots: resolved.slots.map(({ owner, id, collection, index }) => Object.freeze({ owner, id, collection, index })) };
      return resolved;
    },
    consume(snapshot, intent, protocol) { return payload?.run(snapshot, protocol) === true; },
    inspect(snapshot, intent, protocol) { return payload?.run(snapshot, protocol) === true; },
  });
  const same = candidate => !!candidate && editor === candidate && !disposed;
  const current = candidate => same(candidate) && capture.isCurrent(candidate.token) && same(candidate);
  const operationCurrent = (candidate, operation) => current(candidate) && operation?.editorToken === candidate.token
    && !operation.signal?.aborted && operation.isCurrent() === true && current(candidate);
  function snapshot(candidate) {
    if (!current(candidate)) return null;
    const sources = candidate.sources.map(({ owner, id }) => {
      const value = raw.readSource(owner, id, candidate.context);
      return value && Object.freeze({ ...value, owner, id });
    });
    if (sources.some(value => !value) || !current(candidate)) return null;
    const slots = candidate.slots.map(slot => ({ ...slot, ...raw.readSlot(
      sources.find(source => source.owner === slot.owner && source.id === slot.id), slot, candidate.context) }));
    if (!current(candidate)) return null;
    return Object.freeze({ request: candidate.request, context: candidate.context,
      sources: Object.freeze(sources), slots: Object.freeze(slots) });
  }
  function run(candidate, token, intent, action, allowInspection = false) {
    if (payload || !current(candidate)) return false;
    let acceptedRevision = null, inspection = false;
    const publicationCurrent = () => acceptedRevision !== null
      && candidate.publicationRevision === acceptedRevision && current(candidate)
      && candidate.publicationRevision === acceptedRevision;
    payload = { run: (captured, protocol) => action(captured,
      inspection ? protocol : Object.freeze({ ...protocol, publicationCurrent })) };
    // An explicit undefined optional field is the same as an omitted typed
    // field. Other non-scalar values remain rejected by the capture protocol.
    const command = Object.fromEntries(Object.entries(intent).filter(([, value]) => value !== undefined));
    try {
      if (allowInspection && typeof raw.canInspect === 'function') {
        const captured = snapshot(candidate);
        if (!captured) return false;
        inspection = raw.canInspect(captured, command, captured.context) === true;
        if (!current(candidate)) return false;
      }
      if (!(inspection ? capture.inspect(token, command) : capture.consume(token, command))
        || !current(candidate)) return false;
      acceptedRevision = ++candidate.publicationRevision;
      return true;
    } catch (error) { report(error);return false; }
    finally { payload = null; }
  }
  function publish(candidate) {
    if (!current(candidate)) return false;
    ports.publish(candidate.token);
    return current(candidate);
  }
  function release(active, reason) {
    if (!active) return;
    if (gesture === active) gesture = null;
    try { ports.releaseGesture(active.handle, reason); } catch (error) { report(error); }
  }
  // Position is private to the open picker and its current gradient stop.
  // Never write it into a paint, document history or the public UI snapshot.
  function pickerContext(candidate, descriptor) {
    const stop = descriptor.gradientStopIndex ?? candidate.target.gradientStopIndex;
    return candidate.position?.stop === stop && candidate.position
      ? { pickerPosition: candidate.position.value } : {};
  }
  function contextFor(candidate, ui, descriptor = candidate.target) {
    return { collection: candidate.request.collection, model: ui?.model || 'hex',
      activeGradientStop: ui?.activeGradientStop || 0, ...pickerContext(candidate, descriptor),
      ...(Number.isInteger(descriptor.gradientStopIndex ?? candidate.target.gradientStopIndex)
        ? { gradientStopIndex: descriptor.gradientStopIndex ?? candidate.target.gradientStopIndex } : {}) };
  }
  function stopFor(candidate, captured, descriptor) {
    const index = descriptor.gradientStopIndex ?? candidate.target.gradientStopIndex
      ?? (['gradient-field', 'gradient-stop', 'gradient-select', 'gradient-remove'].includes(descriptor.kind) ? descriptor.stopIndex : undefined);
    if (index === undefined) return null;
    if (!Number.isSafeInteger(index) || index < 0 || typeof ports.readGradientStop !== 'function') return false;
    const identity = ports.readGradientStop(captured, index);
    return identity == null ? false : { index, identity };
  }
  function stopMatches(candidate, captured, descriptor, previous) {
    const next = stopFor(candidate, captured, descriptor);
    return next !== false && (!previous ? next === null : next?.index === previous.index && Object.is(next.identity, previous.identity));
  }
  function project(candidate, captured, ui, target = candidate.target) {
    return ports.project(captured, target, { ...ui, ...pickerContext(candidate, target) }, { isCurrent: () => current(candidate),
      ...(captured.request.collection === 'selectionColors' ? { selectionStyle: candidate.selectionStyle } : {}) });
  }
  function planned(candidate, captured, protocol, mutate, lifecycle) {
    let invalid = false, activeIndex;
    const plan = (auxiliary.has(captured.request.collection) ? ports.planAuxiliary : ports.planRecords)(captured, (paint, slot) => {
      const value = mutate(paint, slot);
      if (value?.valid !== true) invalid = true;
      if (value?.activeGradientStop !== undefined) {
        if (activeIndex !== undefined && activeIndex !== value.activeGradientStop) invalid = true;
        activeIndex = value.activeGradientStop;
      }
      return value;
    }, { isCurrent: protocol.isCurrent,
      ...(captured.request.collection === 'selectionColors' ? { selectionStyle: candidate.selectionStyle } : {}) });
    if (invalid) return { accepted: protocol.acceptUnchanged(), valid: false, changed: false };
    if (!plan || !protocol.isCurrent()) return { accepted: false, valid: true, changed: false };
    const installed = plan.changed === false ? protocol.acceptUnchanged()
      : ports.install(captured, plan, protocol, Object.freeze(lifecycle));
    const accepted = !asynchronous(installed) && installed === true;
    return { accepted, valid: true, changed: plan.changed !== false, activeIndex };
  }
  function terminal(candidate, active, reason, operation) {
    if (!active || gesture !== active || active.editor !== candidate) return null;
    gesture = null;
    if (!operationCurrent(candidate, operation)) { release(active, reason);return Object.freeze({ status: 'released', accepted: false }); }
    let result;
    const accepted = run(candidate, candidate.token, { kind: 'finish', reason }, (captured, protocol) => {
      if (!stopMatches(candidate, captured, active.control, active.stop) || !protocol.isCurrent()) return false;
      result = ports.finish(captured, active.handle, reason, protocol);
      return !asynchronous(result) && !!result && completionStatuses.has(result.status) && result.accepted === true;
    });
    if (!accepted || result?.status === 'cancelled') candidate.position = active.initialPosition;
    if (!accepted) { release(active, reason);return rejected(); }
    if (!publish(candidate)) return Object.freeze({ status: 'released', accepted: false });
    return Object.freeze({ status: result.status, accepted: true });
  }
  const api = {
    ...(ports.definition ? { definition: ports.definition } : {}),
    ...(ports.navigation ? { navigation: ports.navigation } : {}),
    open(target) {
      if (disposed || payload) return null;
      target = Object.freeze({ ...target });
      if (editor) api.close(editor.token, 'replace');
      opening = null;
      try {
        const request = ports.requestForTarget ? ports.requestForTarget(target) : target;
        const token = capture.capture(request), captured = opening;
        if (!token || !captured || !capture.isCurrent(token)) return null;
        editor = { ...captured, token, publicationRevision: 0, target: Object.freeze({ ...target }) };
        return token;
      } catch (error) { report(error);return null; }
      finally { opening = null; }
    },
    isCurrent(token) { return editor?.token === token && current(editor); },
    initialUi(token) {
      const candidate = editor;
      if (candidate?.token !== token || typeof ports.initialUi !== 'function') return null;
      const captured = snapshot(candidate);
      if (!captured) return null;
      const ui = uiCopy(ports.initialUi(captured, candidate.target));
      return current(candidate) ? ui : null;
    },
    read(token, ui) {
      const candidate = editor;
      if (candidate?.token !== token) return null;
      const captured = snapshot(candidate);
      if (!captured) return null;
      const view = project(candidate, captured, ui);
      return current(candidate) ? view : null;
    },
    readNested(token, ui, gradientStopIndex) {
      const candidate = editor;
      if (candidate?.token !== token) return null;
      const captured = snapshot(candidate);
      if (!captured || !stopFor(candidate, captured, { gradientStopIndex }) || !current(candidate)) return null;
      const view = project(candidate, captured, ui, Object.freeze({ ...candidate.target, gradientStopIndex }));
      return current(candidate) ? view : null;
    },
    close(token, reason) {
      const candidate = editor;
      if (candidate?.token !== token) return false;
      const active = gesture;
      if (active && reason === 'close' && current(candidate)) {
        const signal = capture.signal(token);
        terminal(candidate, active, 'blur', { editorToken: token, signal, isCurrent: () => current(candidate) });
      } else release(active, reason);
      // A native terminal/publication may have opened another editor.
      if (editor === candidate) editor = null;
      capture.release(token);
      return true;
    },
    begin(token, control, kind, operation) {
      const candidate = editor;
      if (payload || gesture || candidate?.token !== token || !operationCurrent(candidate, operation)) return null;
      control = Object.freeze({ ...control });
      let started, stop;
      const accepted = run(candidate, token, { ...control, kind: 'begin', control: control.kind, gestureKind: kind }, (captured, protocol) => {
        stop = stopFor(candidate, captured, control);
        if (stop === false || !protocol.isCurrent()) return false;
        started = ports.begin(captured, candidate.target, control, kind);
        return !asynchronous(started) && !!started && typeof started.value === 'string'
          && started.handle != null && protocol.acceptUnchanged();
      });
      if (!accepted || !operationCurrent(candidate, operation)) {
        if (started?.handle != null) release({ handle: started.handle }, 'retire');
        return null;
      }
      gesture = { token: `paint-gesture:${++sequence}`, editor: candidate, handle: started.handle,
        control: Object.freeze({ ...control }), stop, initialPosition: candidate.position };
      return Object.freeze({ token: gesture.token, value: started.value });
    },
    preview(token, interactionToken, value, operation) {
      const candidate = editor, active = gesture;
      if (candidate?.token !== token || active?.token !== interactionToken || active.editor !== candidate
        || !operationCurrent(candidate, operation)) return Object.freeze({ valid: false, accepted: false });
      const ui = ports.readUi(token);
      if (!operationCurrent(candidate, operation)) return Object.freeze({ valid: false, accepted: false });
      let outcome, position;
      const accepted = run(candidate, token, { ...active.control, kind: 'preview', control: active.control.kind }, (captured, protocol) => {
        if (!stopMatches(candidate, captured, active.control, active.stop) || !protocol.isCurrent()) return false;
        outcome = planned(candidate, captured, protocol,
          paint => {
            const edit = ports.values.value(paint, active.control, value, contextFor(candidate, ui, active.control));
            position ??= edit?.pickerPosition;
            return edit;
          },
          { kind: 'preview', handle: active.handle, control: active.control });
        return outcome.accepted;
      });
      if (!accepted || !outcome?.valid || !operationCurrent(candidate, operation)) return Object.freeze({ valid: outcome?.valid === true, accepted: false });
      if (position) {
        candidate.position = { stop: active.control.gradientStopIndex ?? candidate.target.gradientStopIndex, value: position };
      } else if (active.control.kind === 'field' && active.control.field !== 'opacity') {
        candidate.position = null;
      }
      let nextUi, control;
      if (outcome.activeIndex !== undefined) {
        nextUi = { activeGradientStop: outcome.activeIndex };
        if (Number.isInteger(ui?.gradientStopColorOpen)) nextUi.gradientStopColorOpen = outcome.activeIndex;
        if (['gradient-field', 'gradient-stop'].includes(active.control.kind)) {
          control = Object.freeze({ ...active.control, stopIndex: outcome.activeIndex,
            ...(active.control.gradientStopIndex !== undefined ? { gradientStopIndex: outcome.activeIndex } : {}) });active.control = control;
        }
      }
      if (active.stop) {
        const latest = snapshot(candidate);
        const nextStop = latest && stopFor(candidate, latest, active.control);
        if (!nextStop) { capture.release(token);return Object.freeze({ valid: true, accepted: false }); }
        active.stop = nextStop;
      }
      if (!publish(candidate) || !operationCurrent(candidate, operation)) return Object.freeze({ valid: true, accepted: false });
      return Object.freeze({ valid: true, accepted: true, ...(nextUi ? { ui: uiCopy(nextUi) } : {}), ...(control ? { control } : {}) });
    },
    finish(token, interactionToken, reason, operation) {
      const candidate = editor, active = gesture;
      if (candidate?.token !== token || active?.token !== interactionToken) return rejected();
      return terminal(candidate, active, reason, operation);
    },
    execute(token, command, operation) {
      const candidate = editor;
      if (candidate?.token !== token || gesture || !operationCurrent(candidate, operation)) return false;
      command = Object.freeze({ ...command });
      const ui = ports.readUi(token);if (!operationCurrent(candidate, operation)) return false;
      let outcome, patch = null, definitionToken = null, navigationToken = null, closed = false;
      const allowInspection = ['fills', 'strokes', 'layoutGrids'].includes(candidate.request.collection)
        && command.gradientStopIndex === undefined && candidate.target.gradientStopIndex === undefined
        && (command.kind === 'select-tab' || command.kind === 'open-definition' && command.entryType === 'style');
      const accepted = run(candidate, token, { ...command, kind: 'execute', command: command.kind }, (captured, protocol) => {
        if (stopFor(candidate, captured, command) === false || !protocol.isCurrent()) return false;
        const nested = command.gradientStopIndex ?? candidate.target.gradientStopIndex;
        // Shader is a catalog entrance. The authored paint changes only after
        // choosing a preset, so opening/closing the catalog owns no history.
        if (command.kind === 'paint-type' && command.value === 'CUSTOM') {
          const view = project(candidate, captured, ui);
          if (nested !== undefined || !protocol.isCurrent()
            || !view?.paintType.options.some(option => option.value === 'CUSTOM' && option.enabled)) return false;
          patch = { shaderOpen: true, shaderSearch: '' };
          return protocol.acceptUnchanged();
        }
        if (command.kind === 'gradient-select' || command.kind === 'select-tab'
          && (captured.request.collection !== 'drawColor' || nested !== undefined)) {
          const view = project(candidate, captured, ui, nested === undefined ? candidate.target
            : Object.freeze({ ...candidate.target, gradientStopIndex: nested }));
          if (!protocol.isCurrent()) return false;
          const valid = command.kind === 'gradient-select'
            ? view?.gradient?.stops.some(stop => stop.index === command.stopIndex && stop.editable)
            : view?.tabs.some(tab => tab.value === command.tab && tab.enabled);
          if (!valid) return false;
          patch = command.kind === 'gradient-select' ? { activeGradientStop: command.stopIndex }
            : nested === undefined ? { tab: command.tab } : null;
          return protocol.acceptUnchanged();
        }
        const dedicated = ports.commands?.[command.kind];
        if (dedicated) {
          const navigationCommand = ['open-definition', 'edit-definition'].includes(command.kind);
          const result = dedicated(captured, candidate.target, command, navigationCommand && operation.anchor
            ? Object.freeze(Object.assign(Object.create(Object.getPrototypeOf(protocol)), protocol, { anchor: operation.anchor })) : protocol);
          if (asynchronous(result)) return false;
          if (result && typeof result === 'object') {
            if (result.closed !== undefined) {
              // Tool library application intentionally closes the picker and
              // may remove its opening row. Delivery must not project that old
              // row or publish subscribers before the typed owner retires it.
              const closeLibrary = candidate.request.collection === 'designPencilStrokes' && command.kind === 'library-selection'
                || candidate.request.collection === 'selectionColors' && (command.kind === 'detach-style'
                  || command.kind === 'library-selection' && command.entryType === 'style');
              if (result.closed !== true || !closeLibrary || result.ui !== undefined
                || result.definitionToken !== undefined || result.navigationToken !== undefined) return false;
              closed = true;
            }
            if (result.navigationToken !== undefined) {
              if (typeof result.navigationToken === 'string' && result.navigationToken) navigationToken = result.navigationToken;
              if (!navigationCommand || !navigationToken || result.definitionToken !== undefined
                || typeof ports.navigation?.isCurrent !== 'function' || typeof ports.navigation?.open !== 'function'
                || typeof ports.navigation?.close !== 'function' || ports.navigation.isCurrent(navigationToken) !== true) return false;
            }
            if (result.definitionToken !== undefined) {
              if (command.kind !== 'create-definition' || typeof result.definitionToken !== 'string'
                || !result.definitionToken || typeof ports.definition?.isCurrent !== 'function'
                || typeof ports.definition?.close !== 'function') return false;
              definitionToken = result.definitionToken;
              if (ports.definition.isCurrent(definitionToken) !== true) return false;
            }
            if (result.ui && !(patch = uiCopy(result.ui))) return false;
            return result.accepted === true;
          }
          return result === true;
        }
        // Presentation builders validate exact snapshot source references.
        // Read the native stop count before the acknowledged replacement; the
        // old snapshot must never be projected after its records are installed.
        let reverseStopCount = null;
        if (command.kind === 'gradient-reverse' && Number.isInteger(ui?.gradientStopColorOpen)) {
          const view = project(candidate, captured, ui);
          if (!view?.gradient?.stops.length || !protocol.isCurrent()) return false;
          reverseStopCount = view.gradient.stops.length;
        }
        const valueCommand = command.kind === 'select-tab' ? { kind: 'paint-type', value: command.tab === 'libraries' ? 'GRADIENT_LINEAR' : 'SOLID' } : command;
        outcome = planned(candidate, captured, protocol, paint => {
          // Draw's Gradient tab chooses the family, not a new Linear type.
          // Preserve the captured authored paint on repeated family selection.
          if (command.kind === 'select-tab' && command.tab === 'libraries'
            && String(paint?.type || '').toUpperCase().startsWith('GRADIENT')) {
            return { valid: true, changed: false, nextPaint: paint };
          }
          return ports.values.command(paint, valueCommand, contextFor(candidate, ui, command));
        },
          { kind: 'command', handle: null, command });
        if (!outcome.valid) return false;
        if (outcome.activeIndex !== undefined) patch = { activeGradientStop: outcome.activeIndex };
        if (['gradient-add', 'paint-type'].includes(command.kind)) patch = { ...patch, gradientStopColorOpen: null };
        if (command.kind === 'paint-type' || command.kind === 'select-tab') patch = { ...patch,
          gradientStopColorOpen: null, tab: command.kind === 'select-tab' ? command.tab
            : captured.request.collection === 'drawColor' && command.value.startsWith('GRADIENT') ? 'libraries' : 'custom' };
        if (command.kind === 'paint-type') patch = { ...patch, shaderOpen: false, blendMenuOpen: false,
          contrastOpen: false, swatchMenuOpen: false, gradientTypeMenuOpen: false, patternSourcePicking: false };
        if (command.kind === 'gradient-remove' && ui?.gradientStopColorOpen != null) patch = { ...patch,
          gradientStopColorOpen: ui.gradientStopColorOpen === command.stopIndex ? null
            : Math.min(Math.max(ui.gradientStopColorOpen, 0), Math.max(outcome.activeIndex, 0)) };
        if (reverseStopCount !== null) {
          patch = { ...patch, gradientStopColorOpen: Math.max(0, Math.min(reverseStopCount - 1 - ui.gradientStopColorOpen,
            reverseStopCount - 1)) };
        }
        return outcome.accepted;
      }, allowInspection);
      let delivered = false;
      try {
        if (closed) {
          if (!accepted || !operationCurrent(candidate, operation)) return false;
          // A record command has staged canonical publication/history/persist.
          // Deliver those while its operation is still live, without projecting
          // the old row. The typed owner then retires the closing UI. Auxiliary
          // Pencil commands already publish through their dedicated native owner.
          ports.publishClosing?.(candidate.token);
          return operationCurrent(candidate, operation) ? Object.freeze({ accepted: true, closed: true }) : false;
        }
        if (!accepted || !operationCurrent(candidate, operation) || !publish(candidate)
          || !operationCurrent(candidate, operation)
          || definitionToken && ports.definition.isCurrent(definitionToken) !== true
          || navigationToken && ports.navigation.isCurrent(navigationToken) !== true) return false;
        delivered = true;
        return patch || definitionToken || navigationToken ? Object.freeze({ accepted: true,
          ...(patch ? { ui: uiCopy(patch) } : {}), ...(definitionToken ? { definitionToken } : {}),
          ...(navigationToken ? { navigationToken } : {}) }) : true;
      } finally {
        if (definitionToken && !delivered) {
          try { ports.definition.close(definitionToken, 'retire'); } catch (error) { report(error); }
        }
        if (navigationToken && !delivered) {
          try { ports.navigation?.close(navigationToken); } catch (error) { report(error); }
        }
      }
    },
    async request(token, request, operation) {
      const candidate = editor;
      if (candidate?.token !== token || gesture || !operationCurrent(candidate, operation)
        || typeof ports.request !== 'function' || typeof ports.commitRequest !== 'function'
        || typeof ports.disposeRequest !== 'function') return false;
      request = Object.freeze({ ...request });
      const ticket = capture.checkpoint(token), nativeSignal = ticket && capture.signal(ticket);
      const captured = ticket && snapshot(candidate);
      if (!ticket || !captured || !nativeSignal) return false;
      const stop = stopFor(candidate, captured, request);
      if (stop === false || !operationCurrent(candidate, operation)) { capture.release(ticket);return false; }
      const controller = new AbortController();
      const abort = () => controller.abort();
      nativeSignal.addEventListener('abort', abort, { once: true });operation.signal.addEventListener('abort', abort, { once: true });
      if (nativeSignal.aborted || operation.signal.aborted) abort();
      const isCurrent = () => !controller.signal.aborted && operationCurrent(candidate, operation) && capture.isCurrent(ticket);
      let prepared, accepted = false;
      try {
        if (!isCurrent()) return false;
        prepared = await ports.request(captured, candidate.target, request, Object.freeze({ signal: controller.signal, isCurrent }));
        if (!isCurrent() || prepared == null || prepared === false) return false;
        accepted = run(candidate, ticket, { kind: 'request', request: request.kind,
          ...(request.gradientStopIndex !== undefined ? { gradientStopIndex: request.gradientStopIndex } : {}) }, (latest, protocol) => {
          if (!stopMatches(candidate, latest, request, stop) || !protocol.isCurrent()) return false;
          const result = ports.commitRequest(latest, candidate.target, request, prepared, protocol);
          return !asynchronous(result) && result === true;
        });
        return accepted && operationCurrent(candidate, operation) && publish(candidate) && operationCurrent(candidate, operation);
      } catch (error) {
        if (accepted ? operationCurrent(candidate, operation) : isCurrent()) report(error);
        return false;
      }
      finally {
        nativeSignal.removeEventListener('abort', abort);operation.signal.removeEventListener('abort', abort);
        capture.release(ticket);controller.abort();
        if (prepared != null && prepared !== false) { try { ports.disposeRequest(prepared, { accepted }); } catch (error) { report(error); } }
      }
    },
    dispose() { if (editor) api.close(editor.token, 'disconnect');disposed = true;capture.dispose(); },
  };
  return Object.freeze(api);
}
