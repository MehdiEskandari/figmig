import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { FilesSidebar } from '../components/templates/FilesSidebar';
import { sidebarStore, type SidebarCommands, type SidebarModel } from '../features/sidebar/sidebar-store';

export function mountSidebar(container: HTMLElement) {
  const root = createRoot(container);
  flushSync(() => root.render(<FilesSidebar />));
  container.dataset.renderer = 'react';
}
export function updateSidebar(model: Partial<SidebarModel>) {
  // The remaining controller measures/focuses menu anchors synchronously.
  flushSync(() => sidebarStore.getState().update(model));
}
export function connectSidebar(commands: SidebarCommands) { sidebarStore.getState().connect(commands); }
