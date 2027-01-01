import { createFileSelectionStore, type FileSelectionHost } from './file-selection-store';
import { fileOrderStore } from '../file-order/controller';
import { withConfirmedOrder } from '../documents/presentation-order';
interface Host extends FileSelectionHost {
  menu(id: string, anchor: HTMLElement, point?: { x: number; y: number }): void;
  filterTag(tag: string): void;
}
let host: Host | null = null;
export const fileSelectionStore = createFileSelectionStore({
  context: () => {
    const ctx = host?.context() || { key: '', active: false, loading: true, ids: [] };
    return { ...ctx, ids: withConfirmedOrder(ctx.ids.map(id => ({ id })), fileOrderStore.getState().order).map(row => row.id) };
  },
  changed: () => host?.changed(), open: id => host?.open(id),
});
export function connectFileSelection(next: Host) { host = next; }
export const fileCardCommands = {
  open: (id: string) => host?.open(id),
  menu: (id: string, anchor: HTMLElement, point?: { x: number; y: number }) => host?.menu(id, anchor, point),
  filterTag: (tag: string) => host?.filterTag(tag),
};
