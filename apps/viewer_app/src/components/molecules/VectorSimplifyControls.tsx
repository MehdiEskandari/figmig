import { VectorToolbeltIcon } from '../atoms/VectorToolbeltIcon';
export function VectorSimplifyControls({value, onValue}: {value: number; onValue(value: number): void}) {
  return <><span className="vector-simplify-label">Simplify</span>
    <span className="vector-simplify-detail-icon" aria-hidden="true"><VectorToolbeltIcon kind="simple"/></span>
    <input className="vector-simplify-range" type="range" min="-2" max="3" step="0.1" value={value} aria-label="Threshold" data-vector-simplify-threshold="" onChange={event => onValue(Number(event.target.value))}/>
    <span className="vector-simplify-detail-icon" aria-hidden="true"><VectorToolbeltIcon kind="detailed"/></span></>;
}
