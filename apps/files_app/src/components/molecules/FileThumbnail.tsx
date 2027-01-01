import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { FileCardModel } from '../../features/documents/types';

export function FileThumbnail({ card, list, children }: { card: FileCardModel; list: boolean; children: ReactNode }) {
  const image = useRef<HTMLImageElement>(null);
  const [loading, setLoading] = useState(false);
  useLayoutEffect(() => { setLoading(!image.current?.complete); }, [card.thumb]);
  return <div className={`file-thumb${list ? ' file-thumb--list' : ''} ${card.fit === 'contain' ? 'is-contain' : 'is-cover'}`}
    style={{ background: card.background, padding: card.padding || undefined, position: 'relative' }}>
    <img ref={image} src={card.thumb} alt={card.title} loading="lazy" referrerPolicy="no-referrer"
      className={loading ? 'is-loading' : undefined} onLoad={() => setLoading(false)} onError={() => setLoading(false)} />
    {children}
  </div>;
}
