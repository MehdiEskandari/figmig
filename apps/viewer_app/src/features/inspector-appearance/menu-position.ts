import type { AppearanceVisibilityCatalog } from './types';
import type { AppearanceOpenMenu } from './ui-types';
export function appearancePopoverPosition(menu: AppearanceOpenMenu, viewport: { width: number; height: number; inspectorLeft: number }, catalog: AppearanceVisibilityCatalog | null = null, query = '') {
  const { descriptor, anchor, snapshot } = menu, clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, Math.max(min, max)));
  let left = anchor.left, top = anchor.bottom, width = 200, height = 200, contentHeight = 0;
  if (descriptor.kind === 'blend' && snapshot?.kind === 'blend') {
    const rows = snapshot.groups.flat(), selected = Math.max(0, rows.findIndex(row => row.selected));
    contentHeight = 16 + rows.length * 24 + (snapshot.groups.length - 1) * 17;
    let offset = 8, index = 0;
    for (const group of snapshot.groups) { if (selected < index + group.length) { offset += (selected - index) * 24;break; } offset += group.length * 24 + 17;index += group.length; }
    if (descriptor.source === 'header') { width = 118;height = Math.min(571, Math.max(1, anchor.top - 16));left = anchor.right - width;top = anchor.top - 4 - height; }
    else { width = 120;left = anchor.left;top = Math.max(8, anchor.top + 4 - offset);height = Math.min(contentHeight, viewport.height - top - 8); }
  } else if (descriptor.kind === 'smoothing') { width = 240;height = 92;left = viewport.inspectorLeft - width;top = anchor.top - 4; }
  else if (descriptor.kind === 'visibility-variables') {
    let count = 0, collection = '', folder = '';
    for (const row of catalog?.rows || []) {
      const newCollection = collection !== row.collectionId;
      if (newCollection && !query.trim()) count++;
      if (row.folder && (newCollection || folder !== row.folder)) count++;
      collection = row.collectionId;folder = row.folder || '';count++;
    }
    const listHeight = catalog?.rows.length ? Math.min(304, Math.max(64, count * 32 + 32)) : 80;
    width = 216;height = Math.min(83 + listHeight, Math.max(147, viewport.height - 24));left = viewport.width - width;top = Math.round(anchor.bottom + 4);
  }
  else if (descriptor.kind === 'variable-mode-main' && snapshot?.kind === 'variable-mode-main') { width = 200;height = 40 + snapshot.collections.length * 24;left = anchor.right + 57 - width;top = Math.round(anchor.bottom + 6); }
  else if (descriptor.kind === 'variable-mode' && snapshot?.kind === 'variable-mode') {
    width = descriptor.source === 'main' ? 216 : 127;height = 81 + snapshot.modes.length * 24;
    if (descriptor.source === 'main') { left = anchor.right + 57 - 200 - width - 4;top = anchor.bottom + 30; }
    else { left = anchor.right + 8 - width;top = anchor.top - 73 - snapshot.activeIndex * 24; }
  }
  const edge = descriptor.kind === 'smoothing' || descriptor.kind === 'visibility-variables' ? 12 : 8;
  width = Math.min(width, Math.max(1, viewport.width - edge * 2));height = Math.min(height, Math.max(1, viewport.height - edge * 2));
  const horizontalEdge = descriptor.kind === 'visibility-variables' ? 0 : edge;
  return { left: clamp(left, horizontalEdge, viewport.width - width - horizontalEdge - (descriptor.kind === 'blend' && descriptor.source === 'row' ? 16 : 0)),
    top: clamp(top, edge, viewport.height - height - edge), width, height, contentHeight };
}
