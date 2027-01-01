import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from 'zustand';
import { inspectorTypographyStore, typographyPickerMenuId } from '../../features/inspector-typography/store';
import { InspectorTypographyField } from '../atoms/InspectorTypographyField';
import { InspectorTypographyIcon } from '../atoms/InspectorTypographyIcon';
import { InspectorTypographyAlignment } from '../molecules/InspectorTypographyAlignment';
import { InspectorTypographyFonts } from '../molecules/InspectorTypographyFonts';
import { InspectorTypographySettings } from '../molecules/InspectorTypographySettings';
import { InspectorTypographyVariables } from '../molecules/InspectorTypographyVariables';
import { InspectorTypographyStyles } from '../molecules/InspectorTypographyStyles';

export function InspectorTypographySection() {
  const snapshot = useStore(inspectorTypographyStore, state => state.snapshot),
    scope = useStore(inspectorTypographyStore, state => state.scope),
    scrub = useStore(inspectorTypographyStore, state => state.scrub),
    fonts = useStore(inspectorTypographyStore, state => state.fonts),
    variables = useStore(inspectorTypographyStore, state => state.variables),
    styles = useStore(inspectorTypographyStore, state => state.styles),
    settingsMenu = useStore(inspectorTypographyStore, state => state.settings);
  useEffect(() => () => inspectorTypographyStore.getState().cancelInteractions(), []);
  useEffect(() => {
    if (!scrub) return;
    const move = (event: PointerEvent) => {
      if (inspectorTypographyStore.getState().moveScrub(event.pointerId, event.clientX, event.shiftKey, event.altKey)) event.preventDefault();
    };
    const end = (event: PointerEvent) => inspectorTypographyStore.getState().finishScrub(event.pointerId, event.type === 'pointercancel');
    const blur = () => inspectorTypographyStore.getState().finishScrub(undefined, true);
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && inspectorTypographyStore.getState().finishScrub(undefined, true)) {
        event.preventDefault(); event.stopImmediatePropagation();
      }
    };
    window.addEventListener('pointermove', move, { passive: false }); window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end); window.addEventListener('blur', blur); window.addEventListener('keydown', key, true);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end); window.removeEventListener('blur', blur); window.removeEventListener('keydown', key, true); };
  }, [scrub]);
  const presentation = snapshot?.presentation;
  if (!presentation || !scope?.available) return null;
  const enabled = scope.editable, mixed = presentation.variant === 'mixed', style = presentation.variant === 'single' ? presentation.style : null;
  const menu = (id: string, label: string, className: string, content: React.ReactNode, disabled = false) =>
    <button type="button" className={`${className}${snapshot?.menuId === id || styles?.trigger === id || settingsMenu && id === 'typography-type-settings' || variables && id === typographyPickerMenuId(variables.property) || fonts && id === `typography-font-${fonts.kind === 'family' ? 'family' : 'style'}` ? ' is-open' : ''}`}
      title={label} aria-label={label} data-design-menu-trigger={id}
      role={['typography-font-family', 'typography-font-style', 'typography-font-style-variable'].includes(id) ? 'combobox' : undefined}
      aria-haspopup={id === 'typography-font-style' ? 'listbox' : 'dialog'}
      aria-expanded={snapshot?.menuId === id || styles?.trigger === id || !!settingsMenu && id === 'typography-type-settings' || !!variables && id === typographyPickerMenuId(variables.property) || !!fonts && id === `typography-font-${fonts.kind === 'family' ? 'family' : 'style'}`} disabled={disabled}
      onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}
      onClick={event => {
        const state = inspectorTypographyStore.getState();
        if (id === 'typography-font-family' || id === 'typography-font-style' || id === 'typography-font-style-variable' || id === 'typography-type-settings' || id === 'typography-apply-styles' || id === 'typography-style-pill') {
          const rect = event.currentTarget.getBoundingClientRect(), inspector = event.currentTarget.closest('.inspector-body')?.getBoundingClientRect();
          const anchor = { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, inspectorLeft: inspector?.left ?? rect.left };
          if (id === 'typography-apply-styles' || id === 'typography-style-pill') state.openStyles(id, anchor);
          else if (id === 'typography-type-settings') state.openSettings(anchor);
          else if (id === 'typography-font-style-variable') state.openVariables('fontStyle', anchor);
          else state.openFonts(id === 'typography-font-family' ? 'family' : 'style', anchor);
        } else state.execute({ kind: 'menu', id });
      }}>{content}</button>;
  const settings = menu('typography-type-settings', 'Type settings', 'design-icon-button design-icon-button--ghost', <InspectorTypographyIcon name="typeSettings" />);
  return <section className="design-section" data-open="true" data-design-section="typography" data-inspector-typography-root>
    <div className="design-section-toggle"><div className="design-section-toggle-button"><h2 className="design-section-heading"><span className="design-section-title">Typography</span></h2></div>
      <span className="design-section-trailing">{!style && <span className="design-section-actions">{menu('typography-apply-styles', 'Typography, Apply styles', 'design-fill-header-action', <InspectorTypographyIcon name="fillStylesVariables" />)}
        {mixed && <button type="button" className="design-icon-button design-icon-button--ghost" aria-label="Add" title="Add" disabled={!enabled}
          onClick={() => inspectorTypographyStore.getState().execute({ kind: 'replace-mixed' })}><InspectorTypographyIcon name="plus" /></button>}
      </span>}</span>
    </div>
    <div className="design-section-body" id="inspector-react-typography-body"><div className={`design-typography${mixed ? ' design-typography--mixed-text' : ''}`}>
      {mixed ? <div className="design-typography-mixed-helper">Click + to replace mixed content</div> : style ?
        <div className="design-typography-row design-typography-row--style-ref">
          {menu('typography-style-pill', style.name, 'design-typography-style-ref-button', <>
            <span className="design-typography-style-ref-icon" role="img" aria-label={style.name}><span className="design-typography-style-ref-preview">Ag</span></span>
            <span className="design-typography-style-ref-name">{style.name}</span><span className="design-typography-style-ref-metric"> · {style.metric}{style.range ? ` (${style.range})` : ''}</span></>)}
          <button type="button" className="design-typography-detach-style" aria-label="Detach style" title="Detach style" disabled={!enabled}
            onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}
            onClick={() => inspectorTypographyStore.getState().execute({ kind: 'detach-style' })}><InspectorTypographyIcon name="detachStyle" /></button>
        </div> : presentation.variant === 'single' && <>
          <div className="design-typography-row design-typography-row--font">
            {menu('typography-font-family', 'Font family', `design-typography-font-button${presentation.missingFont ? ' is-missing-font' : ''}`, <span className={`design-typography-font-input${presentation.missingFont ? ' has-font-badge' : ''}`}>
              {presentation.missingFont && <span className="design-typography-font-badge" aria-hidden="true"><InspectorTypographyIcon name="fontFamilyPicker" /></span>}
              <span className="design-typography-font-text">{presentation.family}</span><span className="design-typography-font-caret" aria-hidden="true"><InspectorTypographyIcon name="caretDown" /></span>
            </span>)}<span className="design-typography-row-spacer" aria-hidden="true" />
          </div>
          <div className="design-typography-row design-typography-row--style">
            {menu(presentation.fontStyleBindingId ? 'typography-font-style-variable' : 'typography-font-style', 'Font style', 'design-typography-style-button', <>
              <span className="design-typography-style-text">{presentation.fontStyle}</span><span className="design-typography-font-caret" aria-hidden="true"><InspectorTypographyIcon name="caretDown" /></span>
            </>, presentation.missingFont)}
            <InspectorTypographyField field={presentation.fields.fontSize} /><span className="design-typography-row-spacer" aria-hidden="true" />
          </div>
        </>}
      {!style && <div className="design-typography-row design-typography-row--metrics">
        <InspectorTypographyField field={presentation.fields.lineHeight} /><InspectorTypographyField field={presentation.fields.letterSpacing} />
        <span className="design-typography-row-spacer" aria-hidden="true" />
      </div>}
      <InspectorTypographyAlignment presentation={presentation} enabled={enabled} settings={settings} />
    </div></div>
    {fonts && createPortal(<InspectorTypographyFonts />, document.body)}
    {settingsMenu && createPortal(<InspectorTypographySettings />, document.body)}
    {variables && createPortal(<InspectorTypographyVariables />, document.body)}
    {styles && createPortal(<InspectorTypographyStyles />, document.body)}
  </section>;
}
