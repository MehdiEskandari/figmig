import { colorStyleEditorSourceSignature } from './color-style-editor.js';
import { parseInspectorNumericExpression } from './inspector-numeric-expression.js';

let nativeEditorSequence = 0;

/** Canonical definition and source lifetime stay native. React receives only
 * the shared local-style presentation and an opaque command scope. */
export function createNativeColorStyleEditor(ports) {
  let active = null, sequence = 0, writing = false;
  const editorIdentity = ++nativeEditorSequence;
  const signature = colorStyleEditorSourceSignature;
  const baseCurrent = offer => {
    if (!offer || active !== offer || offer.retired) return false;
    const context = ports.context();
    const valid = context.available === true && context.scopeKey === offer.scope.scopeKey
      && context.pageId === offer.scope.pageId && context.generation === offer.scope.generation
      && context.editable === offer.scope.editable && (!offer.sourceCurrent || offer.sourceCurrent() === true);
    if (!valid) offer.retired = true;
    return valid;
  };
  function observe() {
    const offer = active;if (!baseCurrent(offer)) return null;
    if (writing) return offer;
    const record = ports.readStyle(offer.id);
    if (String(record?.styleType || '').toUpperCase() !== 'FILL' || record.catalogOnly === true) { offer.retired = true;return null; }
    if (!writing) {
      const next = signature(record);
      if (record !== offer.record || next !== offer.signature) { offer.revision++;offer.record = record;offer.signature = next; }
    }
    return offer;
  }
  const context = () => {
    const offer = observe();return offer ? { token: offer.token, revision: offer.revision, editable: offer.scope.editable, available: true }
      : { token: '', revision: -1, editable: false, available: false };
  };
  function parse(control, raw) {
    if (typeof raw !== 'string' || raw.length > 4096) return null;
    if (control?.kind === 'style-metadata' && ['name','description'].includes(control.field)) return raw;
    if (control?.kind !== 'style-paint' || !Number.isInteger(control.sourceIndex) || control.sourceIndex < 0) return null;
    if (control.field === 'color') return /^#?[0-9a-f]{6}$/i.test(raw.trim()) ? raw.trim().replace(/^#/,'').toUpperCase() : null;
    if (control.field === 'opacity' && !/px|°/i.test(raw)) {
      const value = parseInspectorNumericExpression(raw);return value === null ? null : String(Math.min(100,Math.max(0,value)));
    }
    return null;
  }
  const isCurrent = operation => !!operation?.isCurrent?.() && !!observe() && !writing;
  function perform(action, operation) {
    const offer = observe();if (!offer || !offer.scope.editable || !isCurrent(operation)) return false;
    if (ports.prepare?.() === false || !isCurrent(operation) || active !== offer) return false;
    const previous = ports.readStyle(offer.id);
    if (previous !== offer.record || signature(previous) !== offer.signature) return false;
    writing = true;
    try {
      const accepted = action(previous, () => baseCurrent(offer));
      if (offer.deleted && active === null && accepted === true) return true;
      if (!baseCurrent(offer)) return false;
      const next = ports.readStyle(offer.id);
      if (!next) return accepted === true;
      offer.record = next;offer.signature = signature(next);offer.revision++;
      return accepted === true;
    } finally { writing = false;ports.publish(); }
  }
  function close(restoreFocus = true) {
    const offer = active;active = null;
    if (offer) offer.retired = true;
    ports.disconnect();
    if (offer && restoreFocus) ports.restoreFocus(offer.anchor,offer.id,() => {
      const context=ports.context();return !active && sequence===offer.sequence && context.available
        && context.scopeKey===offer.scope.scopeKey && context.pageId===offer.scope.pageId && context.generation===offer.scope.generation;
    });
  }
  const engine = Object.freeze({
    context, parse,
    read() { const offer = observe();return offer ? { snapshot: ports.project(ports.readStyle(offer.id)), position: ports.position(offer.position,ports.readStyle(offer.id)) } : null; },
    field(control, raw, operation) {
      const value = parse(control,raw);if (value === null) return false;
      return perform((record,current) => {
        if (control.kind === 'style-metadata') return ports.field(record,control.field,value,current);
        const paint = record.fills?.[control.sourceIndex];
        if (!paint || control.field === 'color' && String(paint.type || 'SOLID').toUpperCase() !== 'SOLID') return false;
        return ports.paint(record,control.field,control.sourceIndex,value,current);
      },operation);
    },
    command(command,operation) {
      if (command?.kind === 'style-close') { if(!isCurrent(operation))return false;close();return true; }
      if (!['style-add','style-remove','style-toggle','style-delete'].includes(command?.kind)) return false;
      return perform((record,current) => {
        if (command.kind === 'style-delete') {
          const result = ports.remove(record,current);if (result === true && active?.id === record.id) { active.deleted = true;close(false); }return result;
        }
        if (command.kind !== 'style-add' && (!Number.isInteger(command.sourceIndex) || !record.fills?.[command.sourceIndex])) return false;
        return ports.paint(record,command.kind === 'style-add'?'add':command.kind === 'style-remove'?'remove':'toggle',
          command.kind === 'style-add'?-1:command.sourceIndex,command.kind === 'style-toggle'?command.visible:null,current);
      },operation);
    },
    close,
  });
  return Object.freeze({
    engine,
    open(record,anchor,options = {}) {
      const scope = ports.context(), guarded = typeof options.beforeRender === 'function';
      if (!scope.available || !anchor?.isConnected || ports.readStyle(record?.id) !== record
        || String(record?.styleType || '').toUpperCase() !== 'FILL' || record.catalogOnly === true
        || guarded && (typeof options.isCurrent !== 'function' || typeof options.scopeCurrent !== 'function'
          || options.isCurrent() !== true || options.scopeCurrent() !== true)) return false;
      close(false);const serial = ++sequence;
      const offer = { id: record.id, anchor, scope, sequence: serial, token: `color-style-definition:${editorIdentity}:${serial}`, revision: 0,
        record, signature: signature(record), position: ports.place(anchor,record), sourceCurrent: guarded?options.scopeCurrent:null, retired: false };
      active = offer;
      const receipt = Object.freeze({ isCurrent: () => !!observe() && active === offer,
        close: () => { if (active === offer) close(false); } });
      if (guarded) {
        let accepted = false;
        try { accepted = options.beforeRender(receipt) === true; }
        catch(error) { if (active === offer) close(false);throw error; }
        if (!accepted || !receipt.isCurrent()) { if (active === offer) close(false);return false; }
      }
      ports.connect(engine);ports.publish();
      const valid = receipt.isCurrent() && (!guarded || options.isCurrent() === true);
      if (!valid && active === offer) close(false);
      return valid ? guarded?receipt:true : false;
    },
    current: () => !!observe(), styleId: () => observe()?.id || '',
    record: () => { const offer = observe();return offer ? ports.readStyle(offer.id) : null; },
    reconcile() { if (writing) return;if (active && !observe()) close(false);else ports.publish(); },
    close, dispose() { close(false);sequence++; },
  });
}
