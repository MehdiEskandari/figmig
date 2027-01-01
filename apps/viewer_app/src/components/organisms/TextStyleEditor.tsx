import { useEffect, useLayoutEffect, useRef, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from 'zustand';
import { textStyleEditorStore, textStyleTypographyStore } from '../../features/text-style-editor/store';
import { TypographyControlsProvider } from '../../features/inspector-typography/context';
import { InspectorTypographyField } from '../atoms/InspectorTypographyField';
import { InspectorTypographyIcon } from '../atoms/InspectorTypographyIcon';
import { InspectorTypographyFonts } from '../molecules/InspectorTypographyFonts';
import { InspectorTypographySettings } from '../molecules/InspectorTypographySettings';
import { InspectorTypographyVariables } from '../molecules/InspectorTypographyVariables';

function MetadataField({ field, label }: { field: 'name' | 'description'; label: string }) {
  const view = useStore(textStyleEditorStore, state => state.view), scope = useStore(textStyleEditorStore, state => state.scope),
    edit = useStore(textStyleEditorStore, state => state.edit);
  if (!view) return null;
  const props = { 'aria-label': label, 'data-text-style-definition-field': field, value: edit?.field === field ? edit.value : view[field],
    disabled: !scope?.editable, autoComplete: 'off', spellCheck: false,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => textStyleEditorStore.getState().draft(field, event.currentTarget.value, edit?.composing),
    onCompositionStart: () => textStyleEditorStore.getState().draft(field, edit?.field === field ? edit.value : view[field], true),
    onCompositionEnd: (event: React.CompositionEvent<HTMLInputElement | HTMLTextAreaElement>) => textStyleEditorStore.getState().draft(field, event.currentTarget.value, false),
    onBlur: () => textStyleEditorStore.getState().finish(),
    onKeyDown: (event: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (event.nativeEvent.isComposing) return;
      if (event.key === 'Escape') { event.preventDefault(); textStyleEditorStore.getState().cancel(); }
      else if (event.key === 'Enter' && (field === 'name' || event.metaKey || event.ctrlKey)) { event.preventDefault(); event.stopPropagation(); textStyleEditorStore.getState().finish(); }
    } };
  return <label><span>{label}</span>{field === 'description' ? <textarea rows={1} placeholder="What's it for?" {...props} /> : <input type="text" placeholder="New text style" {...props} />}</label>;
}
export function TextStyleEditor() {
  const view = useStore(textStyleEditorStore, state => state.view), scope = useStore(textStyleEditorStore, state => state.scope),
    snapshot = useStore(textStyleTypographyStore, state => state.snapshot), fonts = useStore(textStyleTypographyStore, state => state.fonts),
    settings = useStore(textStyleTypographyStore, state => state.settings), variables = useStore(textStyleTypographyStore, state => state.variables),
    root = useRef<HTMLDivElement>(null), drag = useRef<{ id: number; x: number; y: number; left: number; top: number } | null>(null);
  const identity = scope?.selectionKey;
  useLayoutEffect(() => { root.current?.querySelector<HTMLInputElement>('[data-text-style-definition-field="name"]')?.focus({ preventScroll: true }); }, [identity]);
  useEffect(() => {
    if (!view) return;
    const outside = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || root.current?.contains(event.target) || event.target.closest('[data-typography-owner="definition"]')) return;
      if (textStyleEditorStore.getState().view?.variableCreationOpen && event.target.closest('[data-design-menu-popover="variable-binding-create"]')) return;
      textStyleEditorStore.getState().close(false);
    };
    const resize = () => {
      const live = textStyleEditorStore.getState().view;
      if (live) textStyleEditorStore.getState().move(Math.max(8, Math.min(live.left, window.innerWidth - 312)), Math.max(8, Math.min(live.top, window.innerHeight - 415)));
    };
    document.addEventListener('pointerdown', outside, true); window.addEventListener('resize', resize);
    return () => { document.removeEventListener('pointerdown', outside, true); window.removeEventListener('resize', resize); };
  }, [identity]);
  const presentation = snapshot?.presentation;
  if (!scope?.available || !view || presentation?.variant !== 'single') return null;
  const anchor = (element: HTMLElement) => { const rect = element.getBoundingClientRect(); return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, inspectorLeft: root.current?.getBoundingClientRect().left ?? rect.left }; };
  const controls = { store: textStyleTypographyStore, selector: '[data-inspector-text-style-editor-root]', definition: true };
  return createPortal(<TypographyControlsProvider value={controls}>
    <div ref={root} className="design-text-style-editor design-text-style-editor--react" role="dialog" tabIndex={-1} aria-label="Edit text style"
      data-inspector-text-style-editor-root="true" data-design-text-style-editor={view.id} data-typography-owner="definition"
      style={{ left: view.left, top: view.top }} onKeyDown={event => {
        if (event.key === 'Escape' && !event.nativeEvent.isComposing) { event.preventDefault(); textStyleEditorStore.getState().close(); }
        event.stopPropagation();
      }}>
      <header className="design-text-style-editor-head" onPointerDown={event => {
        if (event.button || (event.target as Element).closest('button')) return;
        textStyleEditorStore.getState().finish(); textStyleTypographyStore.getState().finishEdit();
        drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, left: view.left, top: view.top };
        event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId);
      }} onPointerMove={event => { const active = drag.current; if (!active || active.id !== event.pointerId) return;
        textStyleEditorStore.getState().move(Math.max(8, Math.min(active.left + event.clientX - active.x, window.innerWidth - 312)),
          Math.max(8, Math.min(active.top + event.clientY - active.y, window.innerHeight - 415)));
      }} onPointerUp={() => { drag.current = null; }} onLostPointerCapture={() => { drag.current = null; }}>
        <h2>Edit text style</h2><div className="design-text-style-editor-head-actions">
          <button type="button" aria-label="Delete style" title="Delete style" disabled={!scope.editable} onClick={() => textStyleEditorStore.getState().remove()}><InspectorTypographyIcon name="minus" /></button>
          <button type="button" aria-label="Close" title="Close" onClick={() => textStyleEditorStore.getState().close()}><InspectorTypographyIcon name="close" /></button>
        </div>
      </header>
      <div className="design-text-style-editor-preview" aria-hidden="true"><span style={view.preview as CSSProperties}>{view.name || 'Text style'}</span></div>
      <div className="design-text-style-editor-meta"><MetadataField field="name" label="Name" /><MetadataField field="description" label="Description" /></div>
      <section className="design-text-style-editor-properties" aria-label="Properties"><h2>Properties</h2>
        <div className="design-text-style-editor-family"><button type="button" role="combobox" aria-label="Font family" aria-haspopup="dialog"
          data-design-menu-trigger="typography-font-family" aria-expanded={fonts?.kind === 'family'} onClick={event => textStyleTypographyStore.getState().openFonts('family', anchor(event.currentTarget))}>{presentation.family}</button></div>
        <div className="design-text-style-editor-font-row"><button className="design-text-style-editor-font-style" type="button" role="combobox" aria-label="Font style"
          data-design-menu-trigger={presentation.fontStyleBindingId ? 'typography-font-style-variable' : 'typography-font-style'} aria-haspopup="listbox" aria-expanded={fonts?.kind === 'style' || variables?.property === 'fontStyle'}
          onClick={event => presentation.fontStyleBindingId ? textStyleTypographyStore.getState().openVariables('fontStyle', anchor(event.currentTarget)) : textStyleTypographyStore.getState().openFonts('style', anchor(event.currentTarget))}>{presentation.fontStyle}</button>
          <InspectorTypographyField field={presentation.fields.fontSize} /></div>
        <div className="design-text-style-editor-metrics"><InspectorTypographyField field={presentation.fields.lineHeight} /><InspectorTypographyField field={presentation.fields.letterSpacing} />
          <button type="button" aria-label="Type details" title="Type details" aria-haspopup="dialog" data-design-menu-trigger="typography-type-settings"
            aria-expanded={!!settings} onClick={event => textStyleTypographyStore.getState().openSettings(anchor(event.currentTarget))}><InspectorTypographyIcon name="typeSettings" /></button></div>
      </section>
    </div>
    {fonts && <InspectorTypographyFonts />}{settings && <InspectorTypographySettings />}{variables && <InspectorTypographyVariables />}
  </TypographyControlsProvider>, document.body);
}
