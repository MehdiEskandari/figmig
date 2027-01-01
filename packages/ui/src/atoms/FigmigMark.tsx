/** Figmig mark. The standalone loader uses the same paths before React mounts. */
export function FigmigMark({ size = 24, tile = false, className }: {
  size?: number;
  tile?: boolean;
  className?: string;
}) {
  const ink = tile ? '#fff' : 'currentColor';
  return (
    <svg className={className} width={size} height={size} viewBox="-152.5 -57.5 720 720" fill="none" aria-hidden="true" data-figmig-mark="">
      {tile && <rect x="-152.5" y="-57.5" width="720" height="720" rx="157.5" fill="#06070a" />}
      <g stroke={ink}>
        <path pathLength="1" d="M112.5 17.5H302.5a95 95 0 0 1 0 190h-190a95 95 0 0 1 0-190Z" strokeWidth="35" />
        <path pathLength="1" d="M207.5 207.5v190h-95a95 95 0 0 1 0-190Z" strokeWidth="35" />
        <path pathLength="1" d="M228.75 302.5a73.75 73.75 0 1 1 147.5 0a73.75 73.75 0 1 1-147.5 0Z" strokeWidth="77.5" />
        <path pathLength="1" d="M192.25 412.75v79.75a79.75 79.75 0 1 1-79.75-79.75Z" strokeWidth="65.5" />
      </g>
      <g fill={ink}>
        <rect x="64.5" y="77.5" width="282" height="70" rx="35" />
        <rect x="64.5" y="267.5" width="95" height="70" rx="35" />
      </g>
    </svg>
  );
}
