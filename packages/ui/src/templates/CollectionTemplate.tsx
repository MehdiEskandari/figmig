import type { ReactNode } from 'react';

interface CollectionTemplateProps {
  loading: boolean;
  empty: boolean;
  loadingContent: ReactNode;
  emptyContent: ReactNode;
  children: ReactNode;
}

/** Slots preserve the consuming app's grid/list DOM without extra wrappers. */
export function CollectionTemplate({ loading, empty, loadingContent, emptyContent, children }: CollectionTemplateProps) {
  if (loading) return loadingContent;
  if (empty) return emptyContent;
  return children;
}
