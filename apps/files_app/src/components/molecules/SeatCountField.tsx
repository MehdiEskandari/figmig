import { Button, Input } from '@figmig/ui';
export function SeatCountField({ id = 'seat-dialog-count', value, busy, edit, step }: { id?: string; value: string; busy: boolean; edit(value: string): void; step(delta: number): void }) {
  return <div className="project-settings-field"><label htmlFor={id}>Number of seats</label><div className="seat-count-control">
    <Button className="project-settings-button project-settings-button--secondary" data-seats-step="-1" aria-label="Decrease" disabled={busy || Number(value) <= 1} onClick={() => step(-1)}>−</Button>
    <Input id={id} className="project-settings-input" type="number" min={1} max={1000} step={1} required value={value} data-seats-count-input="" aria-label="Seat count" readOnly={busy} onChange={event => edit(event.target.value)} />
    <Button className="project-settings-button project-settings-button--secondary" data-seats-step="+1" aria-label="Increase" disabled={busy || Number(value) >= 1000} onClick={() => step(1)}>+</Button>
  </div></div>;
}
