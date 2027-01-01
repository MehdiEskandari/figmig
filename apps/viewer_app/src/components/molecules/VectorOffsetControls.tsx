import type { VectorOffsetJoin, VectorToolbeltDescriptor } from '../../features/vector-toolbelt/types';
import { VectorToolbeltIcon } from '../atoms/VectorToolbeltIcon';
export function VectorOffsetControls({active, numberDraft, onNumber, onSettle, onValue, onJoin}: {
  active: VectorToolbeltDescriptor; numberDraft: string; onNumber(value: string): void; onSettle(): void; onValue(value: number): void; onJoin(value: VectorOffsetJoin): void;
}) {
  return <><span className="vector-simplify-label">Offset</span><span className="vector-simplify-divider" aria-hidden="true"/>
    <span className="vector-offset-amount-group">
      <input className="vector-offset-number" type="number" min={active.range.min} max={active.range.max} step={active.range.step} value={numberDraft} aria-label="Amount" data-vector-offset-number="" onChange={event => onNumber(event.target.value)} onBlur={onSettle}/>
      <input className="vector-offset-range" type="range" min={active.range.min} max={active.range.max} step={active.range.step} value={active.value} aria-label="Offset" data-vector-offset-range="" onChange={event => onValue(Number(event.target.value))}/>
    </span>
    <fieldset className="vector-offset-joins" aria-label="Join type"><legend>Join type</legend>
      {(['miter', 'round'] as const).map(join => <label className="vector-offset-join" title={join === 'miter' ? 'Square' : 'Round'} key={join}>
        <input type="radio" name="vector-offset-join" value={join} checked={active.join === join} aria-label={join === 'miter' ? 'Square' : 'Round'} data-vector-offset-join="" onChange={() => onJoin(join)}/><VectorToolbeltIcon kind={join}/>
      </label>)}
    </fieldset></>;
}
