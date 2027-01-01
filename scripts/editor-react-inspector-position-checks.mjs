import {captureInspectorPosition} from './editor-react-inspector-position-capture.mjs';
export async function checkInspectorPosition({page,checks,shot,expectReact=true}){await captureInspectorPosition({page,checks,shot,expectReact});}
export const INSPECTOR_POSITION_PENDING_BROWSER_CASES=Object.freeze([
 'Native16 reference qualifies missing constraints flyout/stale blur defects; strict React source behavior is exercised, final cleanup and production acceptance remain pending',
 'Beyond the verified local Pen and one document/Pen mixed selection: other local-object kinds, larger mixed selections, nested group affine rotation and remaining alignment/distribution variants',
 'Trusted IME composition, pointercancel/window blur, readonly actor changes and document/source replacement during an active preview',
 'Vector-point mode has a separate strict mounted helper in the full suite; loose selection/list spacing remains a separate Layout surface',
 'Variable-bound Layout/Text numeric fields have separate owners; no Position binding picker exists in the current native renderer',
]);
