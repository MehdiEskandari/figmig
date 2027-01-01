import { computeAutoLayoutReflow } from './auto-layout-reflow-utils.js';

const AUTO_LAYOUT_CONTAINER_FIELDS = [
  'width',
  'height',
  'minWidth',
  'maxWidth',
  'minHeight',
  'maxHeight',
  'itemSpacing',
  'counterAxisSpacing',
  'gridColumnGap',
  'gridRowGap',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
];

const AUTO_LAYOUT_PARTICIPANT_FIELDS = [
  'width',
  'height',
  'minWidth',
  'maxWidth',
  'minHeight',
  'maxHeight',
  'layoutGrow',
  'layoutSizingHorizontal',
  'layoutSizingVertical',
  'layoutPositioning',
  'positioning',
  'visible',
];

function autoLayoutIsActive(record) {
  return ['HORIZONTAL', 'VERTICAL', 'GRID', 'WRAP'].includes(
    String(record?.layoutMode || record?.stackMode || '').trim().toUpperCase(),
  );
}

function valuesDiffer(left, right) {
  if (left === right) return false;
  const leftNumber = Number(left);
  const rightNumber = Number(right);
  if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber)) {
    return Math.abs(leftNumber - rightNumber) > 0.001;
  }
  return String(left ?? '') !== String(right ?? '');
}

function fieldsDiffer(before, after, fields) {
  return fields.some((field) => valuesDiffer(before?.[field], after?.[field]));
}

export function materializedVariableLayoutImpact(before, after, parent = null) {
  const rootIds = [];
  if (
    after?.id
    && autoLayoutIsActive(after)
    && fieldsDiffer(before, after, AUTO_LAYOUT_CONTAINER_FIELDS)
  ) {
    rootIds.push(String(after.id));
  }
  if (
    parent?.id
    && autoLayoutIsActive(parent)
    && fieldsDiffer(before, after, AUTO_LAYOUT_PARTICIPANT_FIELDS)
  ) {
    rootIds.push(String(parent.id));
  }
  return rootIds;
}

function recordDepth(record, recordById) {
  let depth = 0;
  let cursor = record;
  const seen = new Set();
  while (cursor?.parentId && !seen.has(String(cursor.parentId))) {
    seen.add(String(cursor.parentId));
    cursor = recordById.get(String(cursor.parentId));
    if (cursor) depth += 1;
  }
  return depth;
}

export function reflowMaterializedVariableLayouts(records, rootIds, options = {}) {
  if (!Array.isArray(records) || !records.length || !rootIds?.size) {
    return records;
  }
  const recordById = new Map(
    records
      .filter((record) => record?.id)
      .map((record) => [String(record.id), record]),
  );
  const childIdsByParentId = new Map();
  records.forEach((record) => {
    const parentId = String(record?.parentId || '');
    if (!parentId || !record?.id || !recordById.has(parentId)) return;
    childIdsByParentId.set(parentId, [
      ...(childIdsByParentId.get(parentId) || []),
      String(record.id),
    ]);
  });
  const orderedRootIds = Array.from(rootIds)
    .map(String)
    .filter((rootId) => recordById.has(rootId))
    .sort((left, right) => (
      recordDepth(recordById.get(right), recordById)
      - recordDepth(recordById.get(left), recordById)
    ));
  if (!orderedRootIds.length) {
    return records;
  }
  const clone = options.clone || ((record) => ({ ...record }));
  const round = options.round || ((value) => Math.round(value * 100) / 100);
  orderedRootIds.forEach((rootId) => {
    const rootDraft = recordById.get(rootId);
    const result = computeAutoLayoutReflow({
      rootKey: rootId,
      rootDraft,
      getRecord: (recordId) => recordById.get(String(recordId)) || null,
      getChildKeys: (recordId) => childIdsByParentId.get(String(recordId)) || [],
      resolveLayout: (record) => record,
      isVisible: (record) => record?.visible !== false,
      reflowDescendants: false,
      includeAncestors: false,
      clone,
      round,
    });
    result.drafts.forEach((record, recordId) => {
      recordById.set(String(recordId), record);
    });
  });
  return records.map((record) => recordById.get(String(record?.id || '')) || record);
}
