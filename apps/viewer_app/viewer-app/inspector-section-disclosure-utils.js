export function inspectorSectionBodyId(sectionId) {
  return `design-section-body-${String(sectionId || '')}`;
}

export function findInspectorSectionDisclosure(root, sectionId) {
  return Array.from(
    root?.querySelectorAll?.('[data-action="toggle-design-section"][data-section-id]') || [],
  ).find((toggle) => toggle.dataset.sectionId === sectionId) || null;
}

export function activateInspectorSectionDisclosure({
  toggle,
  sectionsOpen,
  renderInspector,
  root,
}) {
  const sectionId = toggle?.dataset?.sectionId || '';
  const section = toggle?.closest?.('[data-design-section]') || null;
  if (!sectionId || !section || !sectionsOpen || typeof renderInspector !== 'function') {
    return false;
  }

  const restoreFocus = toggle.ownerDocument?.activeElement === toggle;
  sectionsOpen[sectionId] = section.dataset.open !== 'true';
  renderInspector();

  if (restoreFocus) {
    findInspectorSectionDisclosure(root, sectionId)?.focus();
  }
  return true;
}
