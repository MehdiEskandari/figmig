import assert from 'node:assert/strict';
import test from 'node:test';

import { DEV_MODE_READY_HISTORY_KEYS, devModeReadyHistoryFields } from './dev-mode-ready-history.js';

test('dev-mode history keys are intentionally scoped', () => {
  assert.equal(DEV_MODE_READY_HISTORY_KEYS.includes('devModeReady'), true);
  assert.equal(DEV_MODE_READY_HISTORY_KEYS.includes('readyForDevelopment'), true);
  assert.equal(DEV_MODE_READY_HISTORY_KEYS.includes('devModeStatus'), true);
});

test('dev-mode history fields selects and copies defined keys', () => {
  const source = {
    id: 'node-1',
    devModeReady: true,
    randomField: 'ignored',
    devStatus: 'READY',
    handoffStatus: 'DONE',
    developmentStatus: 'PASS',
  };
  const fields = devModeReadyHistoryFields(source);
  assert.deepEqual(fields, {
    devModeReady: true,
    devStatus: 'READY',
    handoffStatus: 'DONE',
    developmentStatus: 'PASS',
  });
});

test('dev-mode history fields returns empty when source is missing', () => {
  assert.deepEqual(devModeReadyHistoryFields(null), {});
  assert.deepEqual(devModeReadyHistoryFields(undefined), {});
});
