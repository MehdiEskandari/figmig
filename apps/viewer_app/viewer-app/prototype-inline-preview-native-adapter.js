import { createPlayerNativeAuthority } from './prototype-player-native-adapter.js';
import { copyPrototypeInlinePreviewSnapshot } from './prototype-inline-preview-presentation.js';

export function captureInlinePreviewCommand(value) {
  return value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 1
    && ['previous', 'next', 'restart', 'retry', 'present', 'close'].includes(value.kind)
    ? Object.freeze({ kind: value.kind }) : null;
}
export function inlinePreviewCommandAllowed(snapshot, command) {
  return snapshot?.available === true && snapshot.open === true && snapshot.controls[command.kind] === true;
}
/** Same private protocol with independently supplied exact opening/iframe-window native sources. */
export function createPrototypeInlinePreviewNativeAdapter(ports) {
  return createPlayerNativeAuthority(ports, { copySnapshot: copyPrototypeInlinePreviewSnapshot,
    captureCommand: captureInlinePreviewCommand, commandAllowed: inlinePreviewCommandAllowed, prefix: 'preview' });
}
