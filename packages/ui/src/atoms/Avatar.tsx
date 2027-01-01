import { useState } from 'react';

export interface AvatarProps {
  src: string;
  letter: string;
  background: string;
  color: string;
  className?: string;
  fontSize?: string;
}

export function Avatar({ src, letter, background, color, className, fontSize = '0.85em' }: AvatarProps) {
  const [failedSource, setFailedSource] = useState<string | null>(null);
  if (src && src !== failedSource) {
    return <img className={className} src={src} alt="" referrerPolicy="no-referrer"
      onError={() => setFailedSource(src)} onLoad={(event) => {
        if (event.currentTarget.naturalWidth <= 2 || event.currentTarget.naturalHeight <= 2) setFailedSource(src);
      }} />;
  }
  return <span className={className} data-avatar-fallback="true" aria-hidden="true"
    style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background, color,
      fontWeight: 600, borderRadius: '50%', fontSize, lineHeight: 1 }}>{letter}</span>;
}
