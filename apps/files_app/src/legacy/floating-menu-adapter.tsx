import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { FloatingMenu } from '../components/organisms/FloatingMenu';
import { floatingMenuStore, type FloatingMenuModel, type FloatingMenuCommands } from '../features/menus/floating-menu-store';

const roots = new WeakMap<HTMLElement, Root>();
export function renderFloatingMenu(container: HTMLElement, model: FloatingMenuModel) {
  let root = roots.get(container);
  if (!root) { root = createRoot(container); roots.set(container, root); }
  flushSync(() => { floatingMenuStore.getState().present(model); root.render(<FloatingMenu />); });
  container.dataset.renderer = 'react';
}
export function releaseFloatingMenu(container: HTMLElement) {
  const root = roots.get(container);
  if (!root) return;
  root.unmount(); roots.delete(container); floatingMenuStore.getState().clear(); delete container.dataset.renderer;
}
export function connectFloatingMenu(commands: FloatingMenuCommands) { floatingMenuStore.getState().connect(commands); }
