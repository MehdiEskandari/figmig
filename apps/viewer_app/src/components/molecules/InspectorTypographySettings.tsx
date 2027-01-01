import { useTypographyControls } from '../../features/inspector-typography/context';
import { useEffect, useLayoutEffect, useRef, type CSSProperties } from 'react';
import { useStore } from 'zustand';
import type { TypographySettingsChoice, TypographySettingsPresentation, TypographySettingsProperty, TypographySettingsTab } from '../../features/inspector-typography/types';
import { InspectorTypographyIcon } from '../atoms/InspectorTypographyIcon';
import { InspectorTypographySettingField, InspectorTypographySettingRange } from '../atoms/InspectorTypographySettingField';

type Option = readonly [value: string, icon: string, label: string, disabled?: boolean];
const ALIGN: readonly Option[] = [['LEFT', 'textLeft', 'Text align left'], ['CENTER', 'textCenter', 'Text align center'], ['RIGHT', 'textRight', 'Text align right'], ['JUSTIFY', 'textJustify', 'Text align justified']];
const DECORATION: readonly Option[] = [['NONE', 'decorationNone', 'None'], ['UNDERLINE', 'decorationUnderline', 'Underline'], ['STRIKETHROUGH', 'decorationStrikethrough', 'Strikethrough']];
const CASE: readonly Option[] = [['ORIGINAL', 'caseAsTyped', 'As typed'], ['UPPER', 'caseUpper', 'Uppercase'], ['LOWER', 'caseLower', 'Lowercase'], ['TITLE', 'caseTitle', 'Title case'], ['SMALL_CAPS', 'caseSmallCaps', "Font doesn't support small caps", true]];
const LIST: readonly Option[] = [['NONE', 'decorationNone', 'No list'], ['BULLETED', 'listBulleted', 'Bulleted list'], ['NUMBERED', 'listNumbered', 'Numbered list']];
const TRUNCATION: readonly Option[] = [['NONE', 'decorationNone', 'No truncation'], ['TRUNCATE', 'truncateEnd', 'Truncation enabled']];
const POSITION: readonly Option[] = [['SUBSCRIPT', 'positionSubscript', 'Subscript'], ['NORMAL', 'positionNormal', 'Normal'], ['SUPERSCRIPT', 'positionSuperscript', 'Superscript']];
const TOGGLE: readonly Option[] = [['DISABLED', 'decorationNone', 'Disabled'], ['ENABLED', 'featureEnabled', 'Enabled']];
const STYLISTIC = [['Stylistic alternates', 'salt'], ['Open digits', 'ss01'], ['Disambiguation', 'ss02'], ['r curves into round neighbors', 'ss03'], ['Disambiguation without slashed zero', 'ss04']] as const;
const VARIANTS = [['Alternate one', 'cv01'], ['Open four', 'cv02'], ['Open six', 'cv03'], ['Open nine', 'cv04'], ['Lower-case L with tail', 'cv05'], ['r with curved tail', 'cv06'], ['Alternate German double s', 'cv07'], ['Upper-case i with serif', 'cv08'], ['Flat-top three', 'cv09'], ['Captital G with spur', 'cv10'], ['Single-storey a', 'cv11']] as const;

function Row({ label, items, action, property, value, disabled = false, trailing = false, className = '' }: { label: string; items: readonly Option[]; action: string; property?: string; value: string; disabled?: boolean; trailing?: boolean; className?: string }) {
  const { store: inspectorTypographyStore } = useTypographyControls();
  const editable = useStore(inspectorTypographyStore, state => state.scope?.editable), sequence = useStore(inspectorTypographyStore, state => state.settings?.sequence);
  const choice = (next: string) => inspectorTypographyStore.getState().chooseSetting({ action, property, value: next }, sequence);
  return <div className={`design-type-settings-row${trailing ? ' has-trailing' : ''}${className ? ` ${className}` : ''}`}>
    <span className="design-type-settings-label">{label}</span>
    <div className="design-type-settings-control" role="radiogroup" aria-label={label} aria-readonly={!editable || disabled || undefined} aria-disabled={!editable || disabled || undefined}
      onKeyDown={event => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key) || disabled || !editable) return;
        const enabled = items.filter(item => !item[3]), buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
        const index = Math.max(0, enabled.findIndex(item => item[0] === value));
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? enabled.length - 1 : (index + (['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : -1) + enabled.length) % enabled.length;
        if (!enabled[next]) return;
        event.preventDefault(); event.stopPropagation(); if (choice(enabled[next][0])) buttons[next]?.focus({ preventScroll: true });
      }}>
      {items.map(([token, icon, title, unavailable]) => <button key={token} type="button" className={`design-type-settings-choice${value === token && !unavailable ? ' is-active' : ''}`}
        role="radio" aria-label={title} title={title} aria-checked={value === token && !unavailable} disabled={!editable || disabled || unavailable}
        onClick={() => choice(token)}><InspectorTypographyIcon name={icon} /></button>)}
    </div>
    {trailing && <button type="button" className="design-type-settings-drill-in" title="Underline details" aria-label="Underline details"
      onClick={() => { if (inspectorTypographyStore.getState().settings?.sequence === sequence) inspectorTypographyStore.getState().settingsPath('underline'); }}><InspectorTypographyIcon name="caretRight" size={16} /></button>}
  </div>;
}
function Field({ view, property, label }: { view: TypographySettingsPresentation; property: TypographySettingsProperty; label: string }) {
  return <label className="design-type-settings-row design-type-settings-row--field"><span className="design-type-settings-label">{label}</span>
    <span className="design-type-settings-field-shell"><InspectorTypographySettingField field={view.fields[property]} label={label} /></span></label>;
}
function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return <fieldset className="design-type-settings-feature-section" aria-label={label}><legend className="design-type-settings-feature-title">{label}</legend>{children}</fieldset>;
}
function Details({ view }: { view: TypographySettingsPresentation }) {
  const { store: inspectorTypographyStore } = useTypographyControls();
  const toggle = (label: string, property: string, toggleProperty = false) => <Row key={property} label={label} items={TOGGLE} action={toggleProperty ? 'set-text-toggle' : 'set-text-feature'} property={property}
    value={(toggleProperty ? view.toggles : view.features)[property] ? 'ENABLED' : 'DISABLED'} className={`design-type-settings-row--feature-toggle${label === 'Disambiguation without slashed zero' ? ' is-multiline' : ''}`} />;
  return <div className="design-type-settings-tabpanel design-type-settings-tabpanel--details" role="tabpanel" aria-label="Details">
    <Section label="Indentation">{toggle('Hanging punctuation', 'hangingPunctuation', true)}{toggle('Hanging lists', 'hangingList', true)}<Field view={view} property="paragraphIndent" label="Paragraph indent" /></Section>
    <Section label="Letter case"><Row label="Case" items={CASE} action="set-text-case" value={view.textCase} />{toggle('Case-sensitive forms', 'case')}{toggle('Capital spacing', 'cpsp')}</Section>
    <Section label="Numbers"><Row label="Style" items={[['DEFAULT', 'decorationNone', 'Font default'], ['PROPORTIONAL_LINING', 'numberProportional', 'Proportional uppercase/lining'], ['TABULAR_LINING', 'numberTabular', 'Monospace uppercase/lining']]} action="set-text-number-style" value={view.numberStyle} />
      <Row label="Position" items={POSITION} action="set-text-position" value={view.position} />{toggle('Fractions', 'frac')}{toggle('Slashed zero', 'zero')}</Section>
    <Section label="Letterforms">{toggle('Rare ligatures', 'dlig')}{toggle('Contextual alternates', 'calt')}{toggle('Ordinals', 'ordn')}</Section>
    <Section label="Stylistic sets">{STYLISTIC.map(([label, tag]) => toggle(label, tag))}</Section>
    <Section label="Character variants">{VARIANTS.map(([label, tag]) => toggle(label, tag))}</Section>
    <Section label="Horizontal spacing">{toggle('Kerning pairs', 'kern')}</Section>
    <Section label="More features">{toggle('Fraction denominators', 'dnom')}{toggle('Fraction numerators', 'numr')}{toggle('Scientific inferiors', 'sinf')}</Section>
    {view.paragraphUpgrade && <div className="design-type-settings-update-banner"><span>Update for improved paragraph spacing options.</span><button type="button" onClick={() => inspectorTypographyStore.getState().settingsPath('root')}>Update</button></div>}
  </div>;
}
function Axis({ view, property, label, min, max, step, ticks = [] }: { view: TypographySettingsPresentation; property: 'fontWeight' | 'fontSlant'; label: string; min: number; max: number; step: number; ticks?: readonly number[] }) {
  const { store: inspectorTypographyStore } = useTypographyControls();
  const field = view.fields[property], progress = ((field.value ?? min) - min) / (max - min) * 100;
  return <div className="design-variable-axis"><label className="design-variable-axis-header"><span className="design-variable-axis-label">{label}</span>
    <span className="design-variable-axis-field-shell"><InspectorTypographySettingField field={field} label={label} className="design-variable-axis-field" /></span></label>
    <div className="design-variable-axis-range-row"><span className="design-variable-axis-range-shell" style={{ '--design-variable-axis-progress': `${progress}%`, '--design-variable-axis-fill': `${16 + progress * 2}px`, '--design-variable-axis-thumb-left': `${8 + progress * 2}px` } as CSSProperties}>
      <InspectorTypographySettingRange field={field} label={label} min={min} max={max} step={step} className="design-variable-axis-range" />
      {ticks.map((tick, index) => <span key={tick} className={`design-variable-axis-tick${index === 3 ? ' is-default' : ''}`} style={{ left: `${(tick - min) / (max - min) * 100}%` }} aria-hidden="true" />)}
      <span className="design-variable-axis-thumb" aria-hidden="true" /></span></div></div>;
}
function Underline({ view }: { view: TypographySettingsPresentation }) {
  const { store: inspectorTypographyStore } = useTypographyControls();
  const editable = useStore(inspectorTypographyStore, state => state.scope?.editable), colorInput = useRef<HTMLInputElement>(null), sequence = useStore(inspectorTypographyStore, state => state.settings?.sequence);
  const disabled = view.decoration !== 'UNDERLINE', choose = (choice: TypographySettingsChoice) => inspectorTypographyStore.getState().chooseSetting(choice, sequence);
  return <div className="design-type-settings-tabpanel design-type-settings-tabpanel--underline" role="tabpanel" aria-label="Underline">
    <div className="design-type-settings-panel design-type-settings-underline-panel">
      <Row label="Decoration" items={DECORATION} action="set-text-decoration" value={view.decoration} />
      <Row label="Style" items={[['SOLID', 'decorationUnderline', 'Solid'], ['DOTTED', 'underlineDotted', 'Dotted'], ['WAVY', 'underlineWavy', 'Wavy']]} action="set-text-decoration-style" value={view.underline.style} disabled={disabled} />
      {(['textDecorationThickness', 'textDecorationOffset'] as const).map(property => {
        const field = view.fields[property], label = property === 'textDecorationThickness' ? 'Thickness' : 'Underline offset';
        return <span key={property} style={{ display: 'contents' }}><label className={`design-underline-metric-row${disabled ? ' is-disabled' : ''}`}>
          <span className="design-type-settings-label">{property === 'textDecorationThickness' ? 'Thickness' : 'Offset'}</span><span className="design-type-settings-field-shell">
            <InspectorTypographySettingField field={disabled ? { ...field, editorValue: '0%' } : field} label={label} /></span></label>
          <div className="design-underline-range-row"><span className="design-underline-range-shell" style={{ '--design-underline-range-progress': `${disabled ? 0 : Math.min(10, Math.max(0, field.value ?? 0)) * 10}%` } as CSSProperties}>
            <InspectorTypographySettingRange field={field} label={label} min={0} max={10} step={0.1} className="design-underline-range" /></span></div></span>;
      })}
      <div className={`design-underline-skip-row${disabled ? ' is-disabled' : ''}`}><span className="design-type-settings-label">Skip ink</span>
        <div className="design-underline-skip-control" role="radiogroup" aria-label="Skip ink" aria-disabled={disabled || !editable || undefined}>
          {(['OFF', 'ON'] as const).map(value => <button key={value} type="button" className={`design-underline-skip-choice${!disabled && view.underline.skipInk === (value === 'ON') ? ' is-active' : ''}`} role="radio"
            aria-label={`Skip ink ${value.toLowerCase()}`} aria-checked={!disabled && view.underline.skipInk === (value === 'ON')} disabled={disabled || !editable}
            onClick={() => choose({ action: 'set-text-decoration-skip-ink', value })}><InspectorTypographyIcon name={value === 'ON' ? 'skipInkOn' : 'skipInkOff'} /></button>)}
        </div></div>
      <div className={`design-underline-color-block${disabled ? ' is-disabled' : ''}`}><div className="design-underline-color-label-row"><span className="design-type-settings-label">Color</span></div>
        <button type="button" className="design-underline-color-control" title={view.underline.title} aria-label={view.underline.ariaLabel} disabled={disabled || !editable} onClick={() => colorInput.current?.click()}>
          <span className="design-underline-color-swatch" style={{ background: view.underline.color }} aria-hidden="true" /><span className="design-underline-color-label">{view.underline.label}</span></button>
        <input ref={colorInput} type="color" className="design-underline-color-input" value={view.underline.color} tabIndex={-1} aria-hidden="true" disabled={disabled || !editable}
          onChange={event => choose({ action: 'set-text-decoration-color', value: event.currentTarget.value })} />
      </div>
    </div></div>;
}

/** Retained tabs, fields and drill-in state; no legacy HTML or node records. */
export function InspectorTypographySettings() {
  const { store: inspectorTypographyStore, selector: typographyOwnerSelector, definition: definitionOwner } = useTypographyControls();
  const menu = useStore(inspectorTypographyStore, state => state.settings), view = useStore(inspectorTypographyStore, state => state.snapshot?.settings),
    root = useRef<HTMLDivElement>(null), body = useRef<HTMLDivElement>(null);
  const sequence = menu?.sequence;
  useLayoutEffect(() => { root.current?.focus({ preventScroll: true }); }, [sequence]);
  useLayoutEffect(() => { if (body.current) body.current.scrollTop = 0; }, [menu?.tab, menu?.path]);
  useEffect(() => {
    if (!menu) return;
    const outside = (event: Event) => {
      const target = event.target, path = event.composedPath();
      // A drill-in can unmount its button before the click reaches document.
      return !path.includes(root.current as EventTarget) && !(target instanceof Node && root.current?.contains(target))
        && !path.some(item => item instanceof Element && item.matches(`${typographyOwnerSelector} [data-design-menu-trigger="typography-type-settings"]`));
    };
    const owned = () => inspectorTypographyStore.getState().settings?.sequence === menu.sequence;
    // Let the outside target's authoritative selection/command owner retire its
    // preview before blur can commit. A plain outside click commits afterward.
    const down = (event: PointerEvent) => { if (owned() && outside(event)) inspectorTypographyStore.getState().deferSettingsBlur(); };
    const click = (event: MouseEvent) => {
      if (!owned() || !outside(event)) return;
      const state = inspectorTypographyStore.getState();
      if (!state.settingsCurrent(menu.sequence)) state.cancelInteractions(); else state.closeSettings();
    };
    const resize = () => { if (owned()) inspectorTypographyStore.getState().closeSettings(); },
      blur = () => { const state = inspectorTypographyStore.getState();
        if (owned() && (state.edit || state.settingsBlurDeferred)) state.cancelInteractions(); };
    document.addEventListener('pointerdown', down, true); document.addEventListener('click', click); document.addEventListener('contextmenu', click);
    window.addEventListener('resize', resize); window.addEventListener('blur', blur); window.addEventListener('pointercancel', blur);
    return () => { document.removeEventListener('pointerdown', down, true); document.removeEventListener('click', click); document.removeEventListener('contextmenu', click);
      window.removeEventListener('resize', resize); window.removeEventListener('blur', blur); window.removeEventListener('pointercancel', blur); };
  }, [sequence]);
  if (!menu || !view) return null;
  const clamp = (value: number, max: number) => Math.max(12, Math.min(value, Math.max(12, max)));
  const underline = menu.path === 'underline', left = clamp(menu.anchor.inspectorLeft - 240, window.innerWidth - 252), top = Math.max(12, clamp(menu.anchor.top - 8, window.innerHeight - 518) - 4);
  const close = () => { const state = inspectorTypographyStore.getState(); if (state.settings?.sequence !== menu.sequence) return;
    if (!state.settingsCurrent(menu.sequence)) { state.cancelInteractions(); return; }
    state.closeSettings(menu.sequence); document.querySelector<HTMLElement>(`${typographyOwnerSelector} [data-design-menu-trigger="typography-type-settings"]`)?.focus({ preventScroll: true }); };
  return <div ref={root} className={`design-flyout-popover design-dialog-popover design-type-settings-popover ${view.linked ? 'is-linked' : 'is-detached'}${underline ? ' is-underline' : ''}`}
    style={{ width: 240, height: 506, left, top, zIndex: definitionOwner ? 128 : 48 }} role="dialog" tabIndex={-1} aria-label={underline ? 'Basics/Underline' : 'Type settings'}
    data-design-menu-popover="typography-type-settings" data-inspector-typography-settings-root="true" data-typography-owner={definitionOwner ? 'definition' : 'selection'} data-design-type-settings-mode={view.linked ? 'linked' : 'detached'} data-design-type-settings-path={menu.path}
    onKeyDown={event => { if (event.key === 'Escape' && !event.nativeEvent.isComposing) { event.preventDefault(); event.stopPropagation(); close(); } }}>
    <div className="design-popover-header design-type-settings-header">
      {underline ? <><button type="button" className="design-type-settings-back" aria-label="Back" title="Back" onClick={() => inspectorTypographyStore.getState().settingsPath('root')}><InspectorTypographyIcon name="back" /></button>
        <h2 className="design-type-settings-breadcrumb"><span>Basics</span><span>/</span><strong>Underline</strong></h2></>
        : view.linked ? <h2 className="design-popover-title">Type settings</h2> : <><h2 className="inspector-visually-hidden">Type settings</h2>
          <div className="design-type-settings-tabs" role="tablist" aria-label="Type settings tabs" onKeyDown={event => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            const tabs: TypographySettingsTab[] = ['basics', 'details', 'variable'], index = tabs.indexOf(menu.tab), next = event.key === 'Home' ? 0 : event.key === 'End' ? 2 : (index + (event.key === 'ArrowRight' ? 1 : -1) + 3) % 3;
            event.preventDefault(); event.stopPropagation(); inspectorTypographyStore.getState().settingsTab(tabs[next]!); event.currentTarget.querySelectorAll<HTMLButtonElement>('button')[next]?.focus({ preventScroll: true });
          }}>{(['basics', 'details', 'variable'] as const).map(tab => <button key={tab} type="button" className={`design-type-settings-tab${tab === menu.tab ? ' is-active' : ''}`} role="tab" aria-selected={tab === menu.tab} tabIndex={tab === menu.tab ? 0 : -1}
            onClick={() => inspectorTypographyStore.getState().settingsTab(tab)}>{tab[0]!.toUpperCase() + tab.slice(1)}</button>)}</div></>}
      <button type="button" className="design-type-settings-close" aria-label="Close" title="Close" onClick={close}><InspectorTypographyIcon name="close" /></button>
    </div>
    <div ref={body} className="design-type-settings-body"><div className={`design-type-settings-preview${underline ? ' design-type-settings-preview--underline' : ''}`} style={underline ? view.preview as CSSProperties : undefined} aria-hidden="true">
      {underline ? <img className="design-type-settings-preview-svg" src="./assets/typography-underline-preview.svg" alt="" /> : <span>Preview</span>}</div>
      {underline ? <Underline view={view} /> : !view.linked && menu.tab === 'details' ? <Details view={view} /> : !view.linked && menu.tab === 'variable'
        ? <div className="design-type-settings-tabpanel design-type-settings-tabpanel--variable" role="tabpanel" aria-label="Variable"><Axis view={view} property="fontSlant" label="Slant" min={-10} max={0} step={0.1} />
          <Axis view={view} property="fontWeight" label="Weight" min={100} max={900} step={1} ticks={[100, 200, 300, 400, 500, 600, 700, 800, 900]} /></div>
        : <div className={`design-type-settings-tabpanel design-type-settings-tabpanel--${view.linked ? 'linked' : 'basics'}`} role="tabpanel" aria-label="Basics">
          <div className="design-type-settings-panel">{!definitionOwner && <Row label="Alignment" items={ALIGN} action="set-text-align" property="textAlignHorizontal" value={view.alignment} />}
            <Row label="Decoration" items={DECORATION} action="set-text-decoration" value={view.decoration} disabled={view.linked} trailing />
            {!view.linked && <Row label="Case" items={CASE} action="set-text-case" value={view.textCase} />}</div>
          <div className="design-type-settings-panel design-type-settings-panel--spaced">
            {!view.linked && <Row label="Vertical trim" items={[['OFF', 'verticalTrimStandard', 'Standard'], ['TRIM', 'verticalTrimCap', 'Cap height to baseline']]} action="set-text-vertical-trim" value={view.verticalTrim} />}
            {definitionOwner ? <Field view={view} property="listSpacing" label="List spacing" /> : <Row label="List style" items={LIST} action="set-text-list-style" value={view.listStyle} disabled={view.linked} />}
            {!view.linked && <Field view={view} property="paragraphSpacing" label="Paragraph spacing" />}
            {!definitionOwner && <Row label="Truncate text" items={TRUNCATION} action="set-text-truncation" value={view.truncation} disabled={view.linked} />}
          </div>{view.linked && <div className="design-type-settings-panel design-type-settings-panel--position"><Row label="Position" items={POSITION} action="set-text-position" value={view.position} disabled /></div>}
        </div>}
    </div>
  </div>;
}
