/** Presentation boundary: no credentials, API clients, or mutable global state. */
export interface FileCardModel {
  id: string;
  title: string;
  edited: string;
  thumb: string;
  type?: string;
  fit?: string;
  background?: string;
  padding?: number;
  starred?: boolean;
  tags?: readonly string[];
}

export interface FileCollectionModel {
  cards: readonly FileCardModel[];
  viewMode: 'grid' | 'list';
  draggableIds: readonly string[];
  renameId: string;
  loading: boolean;
  emptyMessage: string;
}
