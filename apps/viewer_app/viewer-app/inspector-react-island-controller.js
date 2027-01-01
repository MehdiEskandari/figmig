/**
 * Native section reconciliation boundary. The caller mounts each React host once
 * and supplies a permanent hidden/inert parking element outside inspectorBody.
 * This owner moves hosts; it never reads, serializes or writes their children.
 * Connected to Inspector core; React children remain opaque to native reconciliation.
 */
export function createInspectorReactIslandController({ body, parking, sections }) {
  if (!body || !parking || body === parking || body.contains(parking)) {
    throw new TypeError('Inspector island parking must be outside the native body');
  }
  const owners = new Map();
  for (const section of sections || []) {
    const key = String(section?.key || '');
    if (!/^[a-z][a-z0-9-]*$/.test(key) || owners.has(key) || !section.host
      || typeof section.cancel !== 'function' || typeof section.publish !== 'function'
      || [...owners.values()].some(owner => owner.host === section.host)
      || section.host === body || section.host === parking || section.host.contains(body)
      || section.host.contains(parking)) {
      throw new TypeError('Inspector islands require unique keys/hosts and explicit lifecycle ports');
    }
    owners.set(key, { ...section, key });
  }
  let busy = false;
  let disposed = false;

  function slotKey(element) {
    const key = element?.getAttribute?.('data-inspector-react-slot') || '';
    return owners.has(key) ? key : '';
  }

  function sectionKey(element, nativeAttribute = 'data-design-section') {
    return slotKey(element) || element?.getAttribute?.(nativeAttribute) || '';
  }

  function attached(owner) {
    const parent = owner.host.parentElement;
    return slotKey(parent) === owner.key && body.contains(parent);
  }

  function park(owner) {
    if (owner.host.parentElement !== parking) parking.appendChild(owner.host);
  }

  /** Call before innerHTML/replacement/removal, and abort that write on false. */
  function beforeRemove(ancestor) {
    if (disposed || busy) return false;
    busy = true;
    try {
      const removed = [...owners.values()].filter(owner => ancestor === owner.host || ancestor?.contains?.(owner.host));
      // All owners retain their connected scope until every cancellation accepts.
      if (removed.some(owner => owner.cancel() === false)) return false;
      for (const owner of removed) park(owner);
      return true;
    } finally { busy = false; }
  }

  /**
   * Return the existing slot, synchronizing only native-owned attributes. A
   * parsed template must be empty. Returning null delegates an ordinary native
   * section to the core; callers must not compare an island's outerHTML.
   */
  function retainSlot(current, next) {
    if (disposed || busy) return null;
    const key = slotKey(next);
    if (!key || slotKey(current) !== key) return null;
    if (next.childNodes.length || next.hasAttribute('data-design-section')) {
      throw new TypeError('Inspector React slots must be empty native declarations');
    }
    for (const attribute of Array.from(current.attributes)) {
      if (!next.hasAttribute(attribute.name)) current.removeAttribute(attribute.name);
    }
    for (const attribute of Array.from(next.attributes)) {
      if (current.getAttribute(attribute.name) !== attribute.value) {
        current.setAttribute(attribute.name, attribute.value);
      }
    }
    return current;
  }

  /** Call after a native commit AND on unchanged markup/geometry publication. */
  function sync() {
    if (disposed || busy) return false;
    busy = true;
    try {
      const panel = body.children.length === 1 ? body.children[0] : null;
      const slots = new Map();
      if (panel?.classList.contains('design-panel') || panel?.classList.contains('design-page-panel')) {
        for (const child of Array.from(panel.children)) {
          const key = slotKey(child);
          if (!key) continue;
          if (slots.has(key) || child.hasAttribute('data-design-section')
            || Array.from(child.childNodes).some(node => node !== owners.get(key).host)) {
            // An ambiguous declaration cannot expose a current editor.
            if ([...owners.values()].some(owner => owner.cancel() === false)) return false;
            for (const owner of owners.values()) {
              park(owner);
              owner.publish(false);
            }
            throw new TypeError('Inspector React slots must be unique direct children');
          }
          slots.set(key, child);
        }
      }
      const moving = [...owners.values()].filter(owner => {
        const slot = slots.get(owner.key);
        return slot ? owner.host.parentElement !== slot && attached(owner) : owner.host.parentElement !== parking;
      });
      if (moving.some(owner => owner.cancel() === false)) return false;
      for (const owner of owners.values()) {
        const slot = slots.get(owner.key);
        if (slot && owner.host.parentElement !== slot) slot.appendChild(owner.host);
        else if (!slot && owner.host.parentElement !== parking) park(owner);
        owner.publish(!!slot);
      }
      return true;
    } finally { busy = false; }
  }

  function dispose() {
    if (disposed || busy) return false;
    if (!beforeRemove(body)) return false;
    const detached = [...owners.values()].filter(owner => owner.host.parentElement !== parking);
    if (detached.some(owner => owner.cancel() === false)) return false;
    disposed = true;
    for (const owner of owners.values()) {
      // An externally detached ancestor must not leave an orphaned live host.
      if (owner.host.parentElement !== parking) park(owner);
      owner.publish(false);
    }
    return true;
  }

  return Object.freeze({
    sectionKey, retainSlot, beforeRemove, sync, dispose,
    isAttached: key => !disposed && owners.has(key) && attached(owners.get(key)),
    ownsTarget: target => !disposed && [...owners.values()].some(owner => (
      target === owner.host || owner.host.contains(target)
    )),
  });
}
