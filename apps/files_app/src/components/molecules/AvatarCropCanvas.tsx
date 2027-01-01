import { useLayoutEffect, useRef } from 'react';
import { paintAvatar, type AvatarTransform } from '../../features/settings/avatar-image';

export function AvatarCropCanvas({ image, transform, busy, position }: { image: HTMLImageElement; transform: AvatarTransform; busy: boolean; position(x: number, y: number): void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; originX: number; originY: number } | null>(null);
  useLayoutEffect(() => { if (canvas.current) paintAvatar(canvas.current, image, transform); }, [image, transform.zoom, transform.x, transform.y]);
  return <canvas ref={canvas} className="files-avatar-editor-canvas" width={200} height={200} tabIndex={0} role="img" aria-label="Avatar crop. Drag to reposition, or use arrow keys."
    onPointerDown={event => {
      if (event.button !== 0 || busy) return;
      drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, originX: transform.x, originY: transform.y };
      event.currentTarget.setPointerCapture(event.pointerId); event.preventDefault();
    }} onPointerMove={event => {
      const current = drag.current; if (!current || current.id !== event.pointerId || busy) return;
      position(current.originX + event.clientX - current.x, current.originY + event.clientY - current.y);
    }} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} onLostPointerCapture={() => { drag.current = null; }}
    onKeyDown={event => {
      if (busy || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
      const step = event.shiftKey ? 10 : 1;
      position(transform.x + (event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0), transform.y + (event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0));
      event.preventDefault(); event.stopPropagation();
    }} />;
}
