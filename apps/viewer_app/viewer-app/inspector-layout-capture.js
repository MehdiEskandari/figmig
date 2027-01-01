/** Capture the native solver's possible read/write closure once per gesture.
 * Descendants of edited roots can resize or translate; an Auto Layout/GROUP
 * ancestor can also move its unselected siblings and their descendants. Other
 * ancestors are identity dependencies without pulling in unrelated branches. */
export function captureInspectorLayoutTargets(selection, hierarchy, { read, layout }) {
  if (!hierarchy || !selection?.entries?.length) return null;
  const targets = new Map(), visited = new Set();
  let invalid = false;
  function add(key, descend) {
    const entry = hierarchy.entry(key);
    if (!entry || !entry.id) { invalid = true;return; }
    if (['PAGE', 'CANVAS', 'DOCUMENT'].includes(String(entry.record?.type || entry.record?.kind || '').toUpperCase())) return;
    const target = read(entry.owner, entry.id);
    if (!target?.record) { invalid = true;return; }
    targets.set(key, Object.freeze({ owner: entry.owner, id: entry.id, ...target }));
    if (!descend || visited.has(key)) return;
    visited.add(key);
    for (const child of hierarchy.childKeys(key)) add(child, true);
  }
  for (const entry of selection.entries) {
    add(entry.key, true);
    const seen = new Set([entry.key]);
    let parentKey = hierarchy.entry(entry.key)?.parentKey;
    while (parentKey && !seen.has(parentKey)) {
      seen.add(parentKey);
      const parent = hierarchy.entry(parentKey);
      if (!parent) break;
      const type = String(parent.record?.type || parent.record?.kind || '').toUpperCase();
      if (['PAGE', 'CANVAS', 'DOCUMENT'].includes(type)) break;
      add(parentKey, !!layout(parent) || type === 'GROUP');
      parentKey = parent.parentKey;
    }
  }
  return invalid || !targets.size ? null : Object.freeze([...targets.values()]);
}
