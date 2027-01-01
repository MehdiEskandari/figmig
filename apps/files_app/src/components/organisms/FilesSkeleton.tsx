import type { CSSProperties } from 'react';
import { LoadingCollection } from '@figmig/ui';

const rows = [[74, 44], [52, 38], [48, 40], [70, 45], [62, 36], [46, 39], [58, 37], [55, 42]] as const;

export function FilesSkeleton() {
  return <LoadingCollection label="Loading files" statusClassName="visually-hidden">
    {rows.map(([title, meta], index) => <article className="files-skeleton-card" aria-hidden="true" key={index}>
      <div className="files-skeleton-thumb" />
      <div className="files-skeleton-meta">
        <span className="files-skeleton-icon" />
        <span className="files-skeleton-copy">
          <span className="files-skeleton-line files-skeleton-line--title" style={{ '--files-skeleton-title-width': `${title}%` } as CSSProperties} />
          <span className="files-skeleton-line files-skeleton-line--meta" style={{ '--files-skeleton-meta-width': `${meta}%` } as CSSProperties} />
        </span>
      </div>
      <span className="files-skeleton-line files-skeleton-actions" />
    </article>)}
  </LoadingCollection>;
}
