import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { ContextMenu } from '../components/organisms/ContextMenu';
import { contextMenuStore, type ContextMenuCommands, type ContextMenuModel } from '../features/menus/context-menu-store';

const roots = new WeakMap<HTMLElement, Root>();
export function renderContextMenu(container: HTMLElement, model: ContextMenuModel) {
  let root = roots.get(container);
  if (!root) { root = createRoot(container); roots.set(container, root); }
  flushSync(() => { contextMenuStore.getState().present(model); root.render(<ContextMenu />); });
  container.dataset.renderer = 'react';
}
export function releaseContextMenu(container: HTMLElement) {
  const root = roots.get(container);
  if (!root) return;
  root.unmount(); roots.delete(container); contextMenuStore.getState().clear(); delete container.dataset.renderer;
}
export function connectContextMenu(commands: ContextMenuCommands) { contextMenuStore.getState().connect(commands); }
