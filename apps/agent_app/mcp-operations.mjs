import { z } from 'zod';

const simple = [
  'rename_selection', 'set_text', 'set_opacity', 'set_visibility',
  'set_fill', 'set_position', 'set_size',
];
const structural = ['patch_node', 'create_node', 'delete_node', 'duplicate_node', 'reparent_node'];
export const operationTypes = [...simple, ...structural];
const coordinate = z.number().finite().min(-1_000_000).max(1_000_000);
const length = z.number().finite().positive().max(100_000);
const id = z.string().max(300);

export const operationsSchema = z.array(z.strictObject({
  type: z.enum(operationTypes),
  targetId: id.optional().describe('Layer id, or an earlier new:ref in the same batch. Simple edits default to the selection.'),
  parentId: id.optional(),
  ref: id.optional().describe('Unique new:slug for a new or duplicated node.'),
  value: z.union([z.string().max(20_000), z.number().finite(), z.boolean()]).optional(),
  payload: z.union([z.string().max(1_000_000), z.record(z.string(), z.unknown())]).optional()
    .describe('Layer properties for patch_node, create_node or duplicate_node, as an object or JSON object string.'),
  index: z.number().int().min(-1).max(10_000).optional(),
  x: coordinate.optional(), y: coordinate.optional(),
  width: length.optional(), height: length.optional(),
})).min(1).max(96);

export function normalizeMcpOperations(operations, selectionId) {
  const refs = new Set();
  let imageCount = 0, imageBytes = 0;
  const isSimple = simple.includes(operations[0].type);
  return operations.map((input, i) => {
    const action = { ...input };
    const { type, ref, targetId, parentId, value } = action;
    const require = (condition, message) => {
      if (!condition) throw new Error(`Operation ${i + 1} (${type}): ${message}`);
    };
    require(simple.includes(type) === isSimple, 'Send selection edits and structural edits as separate batches.');
    if (isSimple) {
      require(!targetId || targetId === selectionId, 'Use patch_node for a child of the selection.');
      action.targetId = selectionId;
      if (type === 'set_position') require(input.x != null && input.y != null, 'Provide both x and y.');
      else if (type === 'set_size') require(input.width != null && input.height != null, 'Provide both width and height.');
      else {
        require(value != null, 'Provide value.');
        if (type === 'set_opacity') {
          const raw = String(value).trim();
          require(/^(?:\d+(?:\.\d+)?|\.\d+)%?$/.test(raw) && parseFloat(raw) <= 100, 'Use an opacity in 0–1 or a percentage up to 100%.');
        } else if (type === 'set_visibility') {
          require(/^(true|false|visible|hidden|show|shown|hide|0|1)$/i.test(String(value).trim()), 'Use true or false.');
        } else {
          require(typeof value === 'string' && (type === 'set_text' || value.trim()), 'Provide a string value.');
        }
        action.value = String(value);
      }
    } else {
      if (type !== 'create_node') require(targetId?.trim(), 'Provide targetId.');
      if (type === 'reparent_node') require(parentId?.trim(), 'Provide parentId.');
      for (const id of [targetId, parentId]) {
        if (id?.startsWith('new:')) require(refs.has(id), 'Reference a node created earlier in this batch.');
      }
      if (type === 'create_node' || type === 'duplicate_node') {
        require(/^new:[a-z0-9][a-z0-9_-]{0,79}$/i.test(ref || '') && !refs.has(ref), 'Provide a unique new:slug ref.');
        refs.add(ref);
      }
    }
    if (action.payload != null && action.payload !== '') {
      require(['create_node', 'patch_node', 'duplicate_node'].includes(type), 'This action does not accept a payload.');
      let fields = action.payload;
      if (typeof fields === 'string') {
        try { fields = JSON.parse(fields); } catch { require(false, 'Invalid JSON payload.'); }
      }
      require(fields && typeof fields === 'object' && !Array.isArray(fields), 'Payload must be an object.');
      action.payload = JSON.stringify(fields);
      const paints = Array.isArray(fields.fills) ? fields.fills : [fields.fill];
      require(paints.length <= 8, 'Supply at most eight fills.');
      let imageChars = 0;
      for (const paint of paints) {
        if (paint?.type !== 'IMAGE') continue;
        require(type === 'create_node' || type === 'patch_node', 'Use create_node or patch_node for image fills.');
        const match = typeof paint.dataUrl === 'string' &&
          /^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(paint.dataUrl);
        require(match && match[1].length % 4 === 0, 'Supply a base64 JPEG, PNG or WebP data URL.');
        imageChars += paint.dataUrl.length;
        imageBytes += Buffer.byteLength(match[1], 'base64');
        require(++imageCount <= 8 && imageBytes <= 700 * 1024, 'Limit the batch to eight images and 700 KiB.');
      }
      require(action.payload.length <= 1_000_000 && action.payload.length - imageChars <= 100_000,
        'Limit layer properties to 100,000 characters and embedded raster data to 700 KiB.');
    }
    if (type === 'create_node' || type === 'patch_node') require(action.payload, 'Provide a layer payload.');
    return action;
  });
}
