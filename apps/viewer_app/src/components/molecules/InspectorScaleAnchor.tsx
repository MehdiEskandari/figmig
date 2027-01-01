import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export function InspectorScaleAnchor({ id, label, checked, choose, token, tooltipEpoch }: {
  id: number; label: string; checked: boolean; choose(anchor: HTMLElement): void; token: string; tooltipEpoch: number;
}) {
  const ref = useRef<HTMLLabelElement>(null), timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [tip, setTip] = useState<{ left: number; top: number } | null>(null), tipRef = useRef<HTMLDivElement>(null);
  const clear = () => { if (timer.current) clearTimeout(timer.current);timer.current = null;setTip(null); };
  useEffect(() => { clear();return () => { if (timer.current) clearTimeout(timer.current); }; }, [token, tooltipEpoch]);
  useEffect(() => { if (tip && tipRef.current && ref.current) {
    const anchor = ref.current.getBoundingClientRect(), bounds = tipRef.current.getBoundingClientRect();
    const left = Math.min(Math.max(anchor.left + anchor.width / 2 - bounds.width / 2, 8), Math.max(window.innerWidth - bounds.width - 8, 8));
    if (left !== tip.left) setTip({ left, top: anchor.bottom + 11 });
  } }, [tip]);
  return <label ref={ref} className="design-scale-anchor" aria-label={label}
    onPointerEnter={() => { clear();timer.current = setTimeout(() => { timer.current = null;if (!ref.current?.isConnected || !ref.current.matches(':hover')) return;
      const rect = ref.current.getBoundingClientRect();setTip({ left: rect.left, top: rect.bottom + 11 }); }, 300); }}
    onPointerLeave={clear}>
    <input type="radio" name="scale-tool-anchor" value={id} data-scale-tool-anchor={id} checked={checked}
      onKeyDown={event => event.stopPropagation()} onChange={event => { event.stopPropagation();choose(event.currentTarget); }} />
    <span className="design-scale-anchor-marker" aria-hidden="true" />
    {tip && createPortal(<div className="scale-tool-tooltip-root"><div ref={tipRef} className="design-scale-anchor-tooltip-portal" role="tooltip"
      style={{ left: Math.round(tip.left * 100) / 100, top: Math.round(tip.top * 100) / 100 }}>{label}</div></div>, document.body)}
  </label>;
}
