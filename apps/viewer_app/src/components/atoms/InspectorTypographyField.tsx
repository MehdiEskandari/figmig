import { useTypographyControls } from '../../features/inspector-typography/context';
import { useStore } from 'zustand';
import { installTypographyScrub } from '../../features/inspector-typography/pointer-gesture';
import { sameTypographyScope } from '../../features/inspector-typography/store';
import type { TypographyMetricField } from '../../features/inspector-typography/types';
import { InspectorTypographyIcon } from './InspectorTypographyIcon';

export function InspectorTypographyField({ field }: { field: TypographyMetricField }) {
  const { store: inspectorTypographyStore, definition: definitionOwner } = useTypographyControls();
  const edit = useStore(inspectorTypographyStore, state => state.edit),
    variables = useStore(inspectorTypographyStore, state => state.variables),
    scope = useStore(inspectorTypographyStore, state => state.scope);
  const editing = edit?.property === field.property ? edit : null,
    size = field.property === 'fontSize', enabled = scope?.editable === true,
    label = size ? 'Font size' : field.property === 'lineHeight' ? 'Line height' : 'Letter spacing';
  const currentEdit = () => {
    const state = inspectorTypographyStore.getState();
    return sameTypographyScope(scope, state.scope) && state.edit?.property === field.property && !state.scrub ? state : null;
  };
  return <div className={`design-field design-field--persistent-editor ${size ? 'design-typography-font-size-field' : 'design-typography-compact-field'}${editing ? ' is-inline-editing' : ''}`}>
    <span className="inspector-visually-hidden">{label}</span>
    <div className="design-input">
      {!size && <span className={`design-typography-input-icon${enabled ? ' is-scrubbable' : ''}`}
        aria-hidden="true" onPointerDown={event => {
          if (event.button !== 0 || !inspectorTypographyStore.getState().beginScrub(field.property, event.pointerId, event.clientX)) return;
          event.preventDefault(); event.stopPropagation();
          installTypographyScrub(inspectorTypographyStore, window);
          try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* Window listeners own the fallback. */ }
        }} onLostPointerCapture={event => inspectorTypographyStore.getState().finishScrub(event.pointerId, true)}>
        <InspectorTypographyIcon name={field.property === 'lineHeight' ? 'typeLineHeight' : 'typeLetterSpacing'} />
      </span>}
      <input className="design-inline-editor" type="text" data-inspector-typography-field={field.property}
        aria-label={label} value={editing?.draft ?? field.editorValue} placeholder={field.display === 'Mixed' ? 'Mixed' : undefined} aria-invalid={editing?.invalid || undefined}
        autoComplete="off" spellCheck={false} disabled={!enabled}
        onFocus={() => {
          const state = inspectorTypographyStore.getState();
          if (sameTypographyScope(scope, state.scope)) state.beginEdit(field.property);
        }}
        onChange={event => {
          const state = inspectorTypographyStore.getState();
          if (!sameTypographyScope(scope, state.scope) || (state.edit && !currentEdit())) return;
          if (state.beginEdit(field.property)) state.setDraft(event.currentTarget.value, state.edit?.composing);
        }}
        onCompositionStart={() => currentEdit()?.setComposing(true)}
        onCompositionEnd={event => currentEdit()?.setDraft(event.currentTarget.value, false)}
        onBlur={() => currentEdit()?.finishEdit()}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          const state = inspectorTypographyStore.getState(), key = event.key.toLowerCase();
          if (!sameTypographyScope(scope, state.scope) || (state.edit && !currentEdit())) return;
          if ((event.metaKey || event.ctrlKey) && !event.altKey && ['z', 'y'].includes(key)) {
            if (state.execute({ kind: 'history', direction: key === 'y' || event.shiftKey ? 'redo' : 'undo' })) {
              event.preventDefault(); event.stopPropagation();
            }
            return;
          }
          if (event.metaKey || event.ctrlKey) return;
          if (state.step(field.property, event.key, event.shiftKey)) { event.preventDefault(); event.stopPropagation(); return; }
          if (event.key === 'Enter' || event.key === 'Escape') {
            event.preventDefault();
            if (!(event.key === 'Escape' && definitionOwner)) event.stopPropagation();
            if (event.key === 'Escape') state.cancelEdit(); else state.finishEdit();
            if (event.key === 'Escape') event.currentTarget.blur(); else event.currentTarget.select();
          }
        }} />
      {size && <span className="design-typography-font-size-caret" aria-hidden="true">{definitionOwner ? 'px' : <InspectorTypographyIcon name="caretDown" />}</span>}
      {field.binding && <button type="button" className={`design-typography-metric-variable-button${field.binding.active ? ' is-bound' : ''}${variables?.property === field.property ? ' is-open' : ''}`}
        aria-label="Apply variable" title={`${label}, Apply variable`} aria-haspopup="dialog" aria-expanded={variables?.property === field.property} tabIndex={-1} data-design-menu-trigger={field.binding.menuId}
        onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}
        onClick={event => {
          const rect = event.currentTarget.getBoundingClientRect(), inspector = event.currentTarget.closest(definitionOwner ? '[data-inspector-text-style-editor-root]' : '.inspector-body')?.getBoundingClientRect();
          const state = inspectorTypographyStore.getState();
          if (sameTypographyScope(scope, state.scope)) state.openVariables(field.property,
            { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, inspectorLeft: inspector?.left ?? rect.left });
        }}>
        <InspectorTypographyIcon name="metricVariable" />
      </button>}
    </div>
  </div>;
}
