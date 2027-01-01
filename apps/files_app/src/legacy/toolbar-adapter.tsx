import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { toolbarStore, type ToolbarModel, type ToolbarCommands } from '../features/toolbar/toolbar-store';
import { FilesToolbar } from '../components/templates/FilesToolbar';
import { HelpControl } from '../components/molecules/HelpControl';

export function mountToolbar(container: HTMLElement) {
  const root = createRoot(container);
  flushSync(() => root.render(<FilesToolbar />));
  container.dataset.renderer = 'react';
}
export function updateToolbar(model: Partial<ToolbarModel>) { flushSync(() => toolbarStore.getState().update(model)); }
export function connectToolbar(commands: ToolbarCommands) { toolbarStore.getState().connect(commands); }
export function mountHelpControl(container: HTMLElement) {
  const root = createRoot(container);
  flushSync(() => root.render(<HelpControl />));
  container.dataset.renderer = 'react';
}
