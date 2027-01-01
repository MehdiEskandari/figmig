import type { ImageVectorMode } from '../../features/image-dialog/types';
import { ImageDialogSubmit } from '../atoms/ImageDialogSubmit';
export function ImageVectorForm({ mode, colorCount, threshold, busy, onMode, onColors, onThreshold, onSubmit }: {
  mode: ImageVectorMode; colorCount: number; threshold: number; busy: boolean;
  onMode(value: string): void; onColors(value: number): void; onThreshold(value: number): void; onSubmit(): void;
}) {
  return <form className="image-tools-vector-form" data-image-toolbar-vector-form="true" onSubmit={event => { event.preventDefault(); onSubmit(); }}>
    <fieldset className="image-tools-vector-modes" disabled={busy}><legend>Recolor</legend>
      {([{ mode: 'full-color', label: 'Full color' }, { mode: 'grayscale', label: 'Grayscale' }, { mode: 'black-white', label: 'Black & white' }] as const).map(item =>
        <label key={item.mode}><input type="radio" name="image-vector-mode" value={item.mode} checked={mode === item.mode} onChange={() => onMode(item.mode)} /> <span>{item.label}</span></label>)}
    </fieldset>
    {mode === 'black-white'
      ? <label className="image-tools-vector-slider"><span>Threshold <output>{threshold}%</output></span><input type="range" min={0} max={100} step={1} value={threshold} data-image-toolbar-vector-threshold="true" disabled={busy} onChange={event => onThreshold(Number(event.target.value))} /></label>
      : <label className="image-tools-vector-slider"><span>{mode === 'grayscale' ? 'Number of grays' : 'Number of colors'} <output>{colorCount}</output></span><input type="range" min={2} max={16} step={1} value={colorCount} data-image-toolbar-vector-colors="true" disabled={busy} onChange={event => onColors(Number(event.target.value))} /></label>}
    <footer className="image-tools-dialog-footer"><span className="image-tools-dialog-note">The original image is replaced only after conversion completes.</span><ImageDialogSubmit kind="vectorize" busy={busy} /></footer>
  </form>;
}
