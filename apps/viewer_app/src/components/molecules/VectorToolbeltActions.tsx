import type { VectorToolbeltKind } from '../../features/vector-toolbelt/types';
import { VectorToolbeltIcon } from '../atoms/VectorToolbeltIcon';
export function VectorToolbeltActions({kind, canConfirm, onCancel, onConfirm}: {kind: VectorToolbeltKind; canConfirm: boolean; onCancel(): void; onConfirm(): void}) {
  return <><button className="vector-simplify-cancel" type="button" {...{[`data-vector-${kind}-cancel`]: ''}} onClick={onCancel}>Cancel</button>
    <button className="vector-simplify-confirm" type="button" aria-label={`Apply ${kind}`} {...{[`data-vector-${kind}-confirm`]: ''}} disabled={!canConfirm} onClick={onConfirm}><VectorToolbeltIcon kind="apply"/></button></>;
}
