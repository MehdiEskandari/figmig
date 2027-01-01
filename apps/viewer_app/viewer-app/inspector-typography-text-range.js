import { textStyleSegments } from './text-style-run-utils.js';

const signature = value => { try { return JSON.stringify(value); } catch { return null; } };

/** Private native lifetime. A range is never identified by its public offsets
 * alone. Only an explicit owned editor replacement keeps its presentation key. */
export function createInspectorTypographyTextRangeOwner({ readRange, readTextarea, readEditor, writeEditor }) {
  let current = null, sequence = 0, composing = null;
  function read() {
    const range = readRange(), textarea = readTextarea();
    if (!range || !textarea || textarea.isConnected === false || composing === textarea
      || textarea.selectionStart !== range.start || textarea.selectionEnd !== range.end
      || textarea.value !== String(range.editor.text || '')) {
      current = null;return null;
    }
    const fingerprint = signature(range.editor);
    if (!fingerprint) { current = null;return null; }
    if (current?.editor === range.editor && current.signature === fingerprint && current.textarea === textarea
      && current.nodeId === range.node.id && current.start === range.start && current.end === range.end
      && current.textLength === range.textLength) return current;
    current = { key: `typography-range:${++sequence}`, editor: range.editor, signature: fingerprint, textarea,
      nodeId: range.node.id, start: range.start, end: range.end, textLength: range.textLength };
    return current;
  }
  function replace(owner, previous, next) {
    if (!owner || read() !== owner || owner.editor !== previous || readEditor() !== previous || !next
      || next.documentNodeId !== previous.documentNodeId || next.text !== previous.text
      || next.selectionStart !== previous.selectionStart || next.selectionEnd !== previous.selectionEnd) return false;
    const fingerprint = signature(next);if (!fingerprint) return false;
    owner.editor = next;owner.signature = fingerprint;
    writeEditor(next);
    return read() === owner;
  }
  return Object.freeze({ read, current: owner => !!owner && read() === owner, replace,
    key() { const owner = read();return owner?.key || (composing ? `typography-composition:${sequence}` : ''); },
    composing: () => !!composing && composing === readTextarea(),
    composition(textarea, active) {
      if (!textarea || readTextarea() !== textarea || textarea.isConnected === false) return false;
      if (active ? composing === textarea : composing !== textarea) return false;
      current = null;sequence++;composing = active ? textarea : null;return true;
    },
    invalidate() { current = null;sequence++; },
  });
}

/** Use exactly the native run segmentation and preserve paragraph-owned
 * fields. The result is detached presentation data, never a mutation target. */
export function projectInspectorTypographyTextRange(range, { read, settings }) {
  if (!range) return null;
  const text = String(range.editor.text || '');
  const samples = textStyleSegments(text, range.editor.textStyleRuns)
    .filter(segment => segment.end > range.start && segment.start < range.end)
    .map(segment => ({ ...range.node, ...segment.style }));
  if (!samples.length) return null;
  const views = samples.map(read), details = samples.map(settings);
  if (views.some(view => !view || view.variant !== 'single') || details.some(view => !view)) return null;
  const same = values => values.every(value => signature(value) === signature(values[0]));
  const first = views[0], firstSettings = details[0];
  const fields = Object.fromEntries(Object.entries(first.fields).map(([property, field]) => [property,
    same(views.map(view => view.fields[property].editorValue)) ? field : Object.freeze({ ...field,
      display: 'Mixed', editorValue: '', value: null, binding: null })]));
  const settingsFields = Object.fromEntries(Object.entries(firstSettings.fields).map(([property, field]) => [property,
    same(details.map(view => view.fields[property].editorValue)) ? field : Object.freeze({ ...field,
      editorValue: '', value: null, mixed: true })]));
  return Object.freeze({
    presentation: Object.freeze({ ...first,
      family: same(views.map(view => view.family)) ? first.family : 'Mixed',
      missingFont: views.some(view => view.missingFont),
      fontStyle: same(views.map(view => view.fontStyle)) ? first.fontStyle : 'Mixed',
      fontStyleBindingId: same(views.map(view => view.fontStyleBindingId)) ? first.fontStyleBindingId : '',
      fields: Object.freeze(fields) }),
    settings: Object.freeze({ ...firstSettings, fields: Object.freeze(settingsFields),
      decoration: same(details.map(view => view.decoration)) ? firstSettings.decoration : 'MIXED',
      textCase: same(details.map(view => view.textCase)) ? firstSettings.textCase : 'MIXED' }),
  });
}
