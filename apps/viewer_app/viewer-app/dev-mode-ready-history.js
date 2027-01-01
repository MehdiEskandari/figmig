export const DEV_MODE_READY_HISTORY_KEYS = [
  'devModeReady',
  'devModeCompleted',
  'readyForDevelopment',
  'readyForDevelopmentCompleted',
  'readyForDev',
  'readyForDevCompleted',
  'devReady',
  'devCompleted',
  'devModeStatus',
  'devStatus',
  'handoffStatus',
  'developmentStatus',
];

export function devModeReadyHistoryFields(node) {
  const fields = {};
  if (!node) {
    return fields;
  }
  DEV_MODE_READY_HISTORY_KEYS.forEach((key) => {
    if (Object.prototype.hasOwnProperty.call(node, key) && typeof node[key] !== 'undefined') {
      fields[key] = node[key];
    }
  });
  return fields;
}
