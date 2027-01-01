import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
function between(start, end) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from);
  assert.ok(from >= 0 && to > from, `Installed native boundary: ${start}`);
  return source.slice(from, to);
}
const continuitySource = between(
  '    function inspectorReconcileElementPath(',
  '    function scheduleInspectorMutationPreviewReconcile(',
);
// DOM ports only: these model connection, replacement blur, focus and selection
// range. All continuity policy and identity matching execute installed source.
function harness() {
  const document = { activeElement: null, body: null, documentElement: null };
  const scroll = { scrollTop: 240 };
  class Element {
    constructor(tag, attrs = {}, children = []) {
      this.tagName = tag.toUpperCase();
      this.attributes = { ...attrs };
      this.children = [];
      this.parentElement = null;
      this.focusCalls = [];
      this.value = '';
      this.textContent = '';
      for (const child of children) this.append(child);
    }
    append(child) { child.parentElement = this; this.children.push(child); return child; }
    contains(child) { return child === this || this.children.some(entry => entry.contains(child)); }
    get isConnected() { return document.documentElement?.contains(this) === true; }
    getAttribute(name) { return Object.hasOwn(this.attributes, name) ? this.attributes[name] : null; }
    hasAttribute(name) { return Object.hasOwn(this.attributes, name); }
    matches(selectors) {
      return selectors.split(',').some(value => {
        const selector = value.trim();
        if (/^[a-z]+$/i.test(selector)) return this.tagName.toLowerCase() === selector.toLowerCase();
        const attribute = /^\[([^=\]]+)(?:="([^"]*)")?\]$/.exec(selector);
        assert.ok(attribute, `Harness must explicitly support native selector ${selector}`);
        return this.hasAttribute(attribute[1])
          && (attribute[2] === undefined || this.getAttribute(attribute[1]) === attribute[2]);
      });
    }
    querySelectorAll(selector) {
      return this.children.flatMap(child => [
        ...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector),
      ]);
    }
    focus(options) {
      document.activeElement = this;
      this.focusCalls.push(options);
      // Simulate a browser focus scroll adjustment so the final restoration is
      // tested independently of the first scroll assignment.
      scroll.scrollTop = 0;
    }
    setSelectionRange(start, end, direction) {
      this.selectionStart = start;
      this.selectionEnd = end;
      this.selectionDirection = direction;
    }
    replaceWith(next) {
      const parent = this.parentElement;
      assert.ok(parent);
      parent.children[parent.children.indexOf(this)] = next;
      next.parentElement = parent;
      this.parentElement = null;
      if (this.contains(document.activeElement)) document.activeElement = document.body;
    }
  }
  document.documentElement = new Element('html');
  document.body = document.documentElement.append(new Element('body'));
  document.activeElement = document.body;
  const inspectorBody = document.body.append(new Element('aside'));
  const outside = document.body.append(new Element('button', { 'data-help-control': 'true' }));
  const audit = { scrollRestores: 0, focusRestores: 0 };
  const native = Function('el', 'document', 'inspectorPipelineAudit', `${continuitySource}
    return { capture: captureInspectorReconcileContinuity, restore: restoreInspectorReconcileContinuity };`)(
    { inspectorBody, inspectorScroll: scroll }, document, audit,
  );
  const element = (tag, attrs, children) => new Element(tag, attrs, children);
  const input = (property = 'fontSize') => element('input', {
    type: 'text', 'data-design-property': property, 'data-design-input': 'true',
  });
  const section = (...children) => element('section', {}, children);
  const mount = control => inspectorBody.append(section(control));
  const focus = control => { control.focus(); scroll.scrollTop = 240; };
  return {
    native, document, audit, scroll, inspectorBody, outside,
    element, input, section, mount, focus,
  };
}

test('native reconciliation leaves React Fill reorder focus to its mounted feature owner', () => {
  const h = harness(), control = h.element('button', { 'data-inspector-fill-reorder': 'true' });
  const section = h.mount(control);h.focus(control);
  const continuity = h.native.capture();
  assert.equal(continuity.focusPath, null);
  const next = h.element('button', { 'data-inspector-fill-reorder': 'true' });
  section.replaceWith(h.section(next));h.outside.focus();h.native.restore(continuity);
  assert.equal(h.document.activeElement, h.outside);assert.equal(next.focusCalls.length, 0);
  assert.equal(h.audit.focusRestores, 0);assert.equal(h.scroll.scrollTop, 240);
});

test('native text continuity retains input selection, clamping, direction and scroll semantics', () => {
  const h = harness(), old = h.input();
  old.value = '123456';
  old.setSelectionRange(2, 6, 'backward');
  const section = h.mount(old);
  h.focus(old);
  const continuity = h.native.capture();
  const wrong = h.input('lineHeight'), next = h.input();
  next.value = '1234';
  section.replaceWith(h.section(wrong, next));
  // Retain established native text-input restoration after synchronous render.
  h.outside.focus();
  h.native.restore(continuity);
  assert.equal(h.document.activeElement, next);
  assert.deepEqual(next.focusCalls, [{ preventScroll: true }]);
  assert.deepEqual([next.selectionStart, next.selectionEnd, next.selectionDirection], [2, 4, 'backward']);
  assert.equal(wrong.focusCalls.length, 0);
  assert.equal(h.scroll.scrollTop, 240);
  assert.deepEqual(h.audit, { scrollRestores: 1, focusRestores: 1 });
});

test('native reconciliation leaves an initially outside-focused control alone while restoring scroll', () => {
  const h = harness();
  h.mount(h.input());
  h.focus(h.outside);
  const continuity = h.native.capture();
  h.scroll.scrollTop = 1;
  h.native.restore(continuity);
  assert.equal(h.document.activeElement, h.outside);
  assert.equal(h.outside.focusCalls.length, 1);
  assert.equal(h.scroll.scrollTop, 240);
  assert.equal(h.audit.focusRestores, 0);
});
