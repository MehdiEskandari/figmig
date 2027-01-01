import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  activateInspectorSectionDisclosure,
  findInspectorSectionDisclosure,
  inspectorSectionBodyId,
} from './inspector-section-disclosure-utils.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.resolve(here, '..', 'viewer-app.js'), 'utf8');

function disclosure(sectionId, open, ownerDocument) {
  return {
    dataset: { sectionId },
    ownerDocument,
    focusCalls: 0,
    closest(selector) {
      return selector === '[data-design-section]'
        ? { dataset: { open: open ? 'true' : 'false' } }
        : null;
    },
    focus() {
      this.focusCalls += 1;
    },
  };
}

test('inspector disclosure exposes a stable controlled-region id', () => {
  assert.equal(inspectorSectionBodyId('effects'), 'design-section-body-effects');
  assert.match(
    viewerSource,
    /data-action="toggle-design-section"[\s\S]*aria-expanded="\$\{isOpen \? 'true' : 'false'\}"[\s\S]*aria-controls="\$\{escapeHtml\(bodyId\)\}"/,
  );
  assert.match(
    viewerSource,
    /class="design-section-body" id="\$\{escapeHtml\(bodyId\)\}"/,
  );
});

test('Enter and Space remain native button clicks handled by the shared click owner', () => {
  assert.match(
    viewerSource,
    /<\$\{isFixedOpen \? 'div' : 'button'\}[\s\S]*type="button" data-action="toggle-design-section"/,
  );
  assert.match(
    viewerSource,
    /el\.inspectorBody\.addEventListener\('click',[\s\S]*activateInspectorSectionDisclosure\(\{/,
  );
  assert.doesNotMatch(
    viewerSource,
    /addEventListener\('keydown',[\s\S]{0,500}toggle-design-section/,
  );
});

test('inspector disclosure collapse and expand restore focus after each rerender', () => {
  const ownerDocument = { activeElement: null };
  const original = disclosure('effects', true, ownerDocument);
  const collapsedReplacement = disclosure('effects', false, ownerDocument);
  const expandedReplacement = disclosure('effects', true, ownerDocument);
  let renderedToggle = collapsedReplacement;
  const root = {
    querySelectorAll() {
      return [renderedToggle];
    },
  };
  const sectionsOpen = {};
  let renderCalls = 0;
  ownerDocument.activeElement = original;

  assert.equal(activateInspectorSectionDisclosure({
    toggle: original,
    sectionsOpen,
    renderInspector() {
      renderCalls += 1;
    },
    root,
  }), true);
  assert.equal(sectionsOpen.effects, false);
  assert.equal(renderCalls, 1);
  assert.equal(collapsedReplacement.focusCalls, 1);
  assert.equal(findInspectorSectionDisclosure(root, 'effects'), collapsedReplacement);

  ownerDocument.activeElement = collapsedReplacement;
  renderedToggle = expandedReplacement;
  assert.equal(activateInspectorSectionDisclosure({
    toggle: collapsedReplacement,
    sectionsOpen,
    renderInspector() {
      renderCalls += 1;
    },
    root,
  }), true);
  assert.equal(sectionsOpen.effects, true);
  assert.equal(renderCalls, 2);
  assert.equal(expandedReplacement.focusCalls, 1);
});

test('inspector disclosure does not steal focus from another control', () => {
  const ownerDocument = { activeElement: { id: 'outside-control' } };
  const original = disclosure('constraints', false, ownerDocument);
  const replacement = disclosure('constraints', true, ownerDocument);
  const sectionsOpen = {};

  assert.equal(activateInspectorSectionDisclosure({
    toggle: original,
    sectionsOpen,
    renderInspector() {},
    root: { querySelectorAll: () => [replacement] },
  }), true);
  assert.equal(sectionsOpen.constraints, true);
  assert.equal(replacement.focusCalls, 0);
});
