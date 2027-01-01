import type { AppearanceNumericTarget } from './types';
import type { AppearanceState } from './store';
type Key = { key: string; shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean; nativeEvent?: { isComposing?: boolean }; preventDefault(): void; stopPropagation(): void };
export function handleAppearanceFieldKey(event: Key, target: AppearanceNumericTarget, state: AppearanceState) {
  event.stopPropagation();
  if (event.nativeEvent?.isComposing || state.edit?.composing) return false;
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
    event.preventDefault();return state.execute({ kind: 'history', direction: event.shiftKey ? 'redo' : 'undo' });
  }
  if (event.metaKey || event.ctrlKey) return false;
  if (event.key === 'Escape' || event.key === 'Enter') {
    event.preventDefault();const completion = state.completeEdit(event.key === 'Escape');
    if (completion.canContinue) state.requestFocus(target === 'smoothing' ? 'smoothing-dialog' : 'canvas');return true;
  }
  if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    event.preventDefault();return state.step(target, event.key, event.shiftKey, event.altKey);
  }
  return false;
}
/** Keep default native button activation, but never let it reach canvas shortcuts. */
export function isolateAppearanceButtonKey(event: Key) {
  if (!event.metaKey && !event.ctrlKey && ['Enter', ' '].includes(event.key)) event.stopPropagation();
}
export function trapAppearanceTab(event: { key: string; shiftKey: boolean; preventDefault(): void }, root: HTMLElement, active: Element | null) {
  if (event.key !== 'Tab') return false;
  const controls = [...root.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),[tabindex="0"]')]
    .filter(element => !element.closest('[hidden]') && element.getAttribute('tabindex') !== '-1');
  if (!controls.length) { event.preventDefault();root.focus();return true; }
  const index = controls.indexOf(active as HTMLElement), next = event.shiftKey ? (index <= 0 ? controls.length - 1 : index - 1) : (index + 1) % controls.length;
  event.preventDefault();controls[next]!.focus();return true;
}
/** The Boolean picker cycles its own controls; rows use highlight without focus. */
export function trapAppearancePickerTab(event: { key: string; shiftKey: boolean; preventDefault(): void }, root: HTMLElement, state: AppearanceState) {
  if (event.key !== 'Tab' || state.readUi().menu?.kind !== 'visibility-variables') return false;
  event.preventDefault();
  const find = (key: string) => root.querySelector<HTMLElement>(`[data-inspector-appearance-focus="${key}"]`);
  const active = root.ownerDocument.activeElement as HTMLElement | null, key = active?.dataset.inspectorAppearanceFocus;
  if (state.sourceMenuOpen && key?.startsWith('source:')) {
    if (event.shiftKey) state.requestFocus('visibility-source');
    else {
      state.toggleSources();
      // The shared native picker asks for a New variable button that this
      // visibility route does not expose. Continue to its next real control.
      state.requestFocus(!state.query.trim() && state.catalog?.rows.length ? 'visibility-list' : 'visibility-close');
    }
    return true;
  }
  if (state.sourceMenuOpen && key === 'visibility-source') {
    state.requestFocus(event.shiftKey ? `source:${state.sourceIndex}` : 'visibility-search');return true;
  }
  const keys = ['visibility-search', 'visibility-source', ...(!state.query.trim() && state.catalog?.rows.length ? ['visibility-list'] : []), 'visibility-close'];
  const cycle = keys.filter(value => find(value));
  const index = cycle.indexOf(key || ''), next = event.shiftKey ? (index <= 0 ? cycle.length - 1 : index - 1) : (index + 1) % cycle.length;
  if (cycle[next]) state.requestFocus(cycle[next]);return true;
}
