import { createStore } from 'zustand/vanilla';
import { viewToggles, type ViewOptionsEngine, type ViewSnapshot, type ViewSubmenu, type ViewToggle, type PixelPreview, type ZoomAction } from './types';

const initialSnapshot = (): ViewSnapshot => ({ percent: 100, pixelPreview: 'disabled', toggles: Object.fromEntries(viewToggles.map(key => [key, false])) as ViewSnapshot['toggles'] });
interface ViewOptionsState {
  ready: boolean; open: boolean; submenu: ViewSubmenu; snapshot: ViewSnapshot;
  draft: string; editing: boolean; focus: { sequence: number; target: 'input' | 'trigger' };
  connect(engine: ViewOptionsEngine): void;
  publish(): void; toggleMenu(): void; close(options?: { focusTrigger?: boolean }): void;
  showSubmenu(name: ViewSubmenu): void;
  edit(value: string): void; setEditing(value: boolean): void; commit(): boolean;
  zoom(action: ZoomAction): void; toggle(option: ViewToggle): void; preview(mode: PixelPreview): void;
}
export function parseZoomDraft(value: string): number | null {
  const raw = value.trim().replace(/%$/, '').trim();
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw)) return null;
  const number = Number(raw);
  return Number.isFinite(number) ? number : null;
}
export function createViewOptionsStore() {
  let engine: ViewOptionsEngine | null = null;
  return createStore<ViewOptionsState>()((set, get) => {
    const focus = (target: 'input' | 'trigger') => ({ sequence: get().focus.sequence + 1, target });
    function publish() {
      if (!engine) return;
      const next = engine.snapshot(), previous = get().snapshot;
      if (next.percent === previous.percent && next.pixelPreview === previous.pixelPreview && viewToggles.every(key => next.toggles[key] === previous.toggles[key])) return;
      set({ snapshot: { ...next, toggles: { ...next.toggles } }, ...(!get().editing ? { draft: `${next.percent}%` } : {}) });
    }
    return {
      ready: false, open: false, submenu: '', snapshot: initialSnapshot(), draft: '100%', editing: false, focus: { sequence: 0, target: 'input' },
      connect(next) { engine = next; set({ ready: true, open: false, submenu: '', editing: false }); publish(); set({ draft: `${get().snapshot.percent}%` }); },
      publish,
      toggleMenu() {
        if (!engine) return;
        if (get().open) { get().close(); return; }
        engine.closeOtherMenus(); publish();
        set({ open: true, submenu: '', draft: `${get().snapshot.percent}%`, focus: focus('input') });
      },
      close(options = {}) {
        if (!get().open && !options.focusTrigger) return;
        set({ open: false, submenu: '', editing: false, draft: `${get().snapshot.percent}%`, ...(options.focusTrigger ? { focus: focus('trigger') } : {}) });
      },
      showSubmenu(submenu) { if (get().open && submenu !== get().submenu) set({ submenu }); },
      edit(draft) { set({ draft }); }, setEditing(editing) { set({ editing }); },
      commit() {
        if (!engine) return false;
        const percent = parseZoomDraft(get().draft);
        if (percent === null) { set({ draft: `${get().snapshot.percent}%`, focus: focus('input') }); return false; }
        engine.setPercent(percent); publish(); get().close({ focusTrigger: true }); return true;
      },
      zoom(action) { if (engine) { engine.zoom(action); publish(); get().close({ focusTrigger: true }); } },
      toggle(option) { if (engine) { engine.toggle(option); publish(); } },
      preview(mode) { if (engine) { engine.preview(mode); publish(); } },
    };
  });
}
export const viewOptionsStore = createViewOptionsStore();
