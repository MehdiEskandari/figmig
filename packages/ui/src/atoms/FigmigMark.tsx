/** Figmig's concentric rings, scaled from the original 288px mark. */
export function FigmigMark({ size = 24, tile = false }: { size?: number; tile?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" data-figmig-mark="">
      {tile && <rect width="24" height="24" rx="5" fill="#000" />}
      <g stroke={tile ? '#fff' : 'currentColor'}>
        <circle cx="12" cy="12" r="7.17" strokeWidth="1.66" />
        <circle cx="12" cy="12" r="3.74" strokeWidth="2.29" />
      </g>
    </svg>
  );
}
