import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useStore, type StoreApi } from 'zustand';
import type { ComponentInspectorState } from './store';
import type { ComponentConfiguration, ComponentMenu, ComponentProperty } from './types';
import { ComponentButton, ComponentField } from './components/ComponentField';
import { ComponentIcon } from './components/ComponentIcon';
import { ComponentPropertyRow } from './components/ComponentPropertyRow';

const propertyTypes = [['VARIANT', 'Variant'], ['TEXT', 'Text'], ['BOOLEAN', 'Boolean'], ['INSTANCE_SWAP', 'Instance swap'], ['SLOT', 'Slot']] as const;
function Configuration({ config, editable, commit }: { config: ComponentConfiguration; editable: boolean; commit(field: 'description' | 'link', value: string, text?: string): void }) {
  const editor = useRef<HTMLDivElement>(null), changed = useRef(false), canceled = useRef(false), composing = useRef(false);
  useLayoutEffect(() => { const element = editor.current; if (element && element.ownerDocument.activeElement !== element) {
    // Native source sanitizes the markup before it reaches this transient editor.
    element.innerHTML = config.html; changed.current = false;
  } }, [config]);
  return <>
    <div className="design-component-configuration-label">Description</div><div className="design-component-configuration-editor-shell">
      <div ref={editor} className="design-component-configuration-editor" contentEditable={editable} suppressContentEditableWarning role="textbox" aria-label="Description"
        onInput={() => { changed.current = true; }} onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }}
        onBlur={() => { if (changed.current && !canceled.current && !composing.current && editor.current) commit('description', editor.current.innerHTML, editor.current.innerText); changed.current = false; canceled.current = false; }}
        onKeyDown={event => { if (!event.nativeEvent.isComposing && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); canceled.current = true; changed.current = false; if (editor.current) editor.current.innerHTML = config.html; event.currentTarget.blur(); } }} />
      {!config.description && <span className="design-component-configuration-placeholder">How to use this component</span>}
    </div>
    <div className="design-component-configuration-toolbar" role="toolbar" aria-label="Description formatting">
      {([
        ['bold', 'Bold', 'componentConfigBold'], ['italic', 'Italic', 'componentConfigItalic'], ['strikeThrough', 'Strikethrough', 'componentConfigStrikethrough'],
        ['formatBlock', 'Header 1', 'componentConfigHeader'], ['insertUnorderedList', 'Bulleted list', 'componentConfigBulletedList'], ['insertOrderedList', 'Ordered list', 'componentConfigOrderedList'],
        ['createLink', 'Link', 'componentConfigLink'], ['formatCode', 'Code', 'componentConfigCode'], ['formatCodeBlock', 'Code block', 'componentConfigCodeBlock'],
      ] as const).map(([command, label, icon]) => <button key={command} className="design-component-configuration-tool" type="button" aria-label={label} title={label} disabled={!editable}
        onPointerDown={event => event.preventDefault()} onClick={() => {
          const target = editor.current; if (!target) return; target.focus({ preventScroll: true });
          if (command === 'formatCode') document.execCommand('formatBlock', false, 'code');
          else if (command === 'formatCodeBlock') document.execCommand('formatBlock', false, 'pre');
          else if (command === 'formatBlock') document.execCommand(command, false, 'h1');
          else if (command === 'createLink') { const link = window.prompt('Link URL'); if (link && /^(https?:|mailto:|#)/i.test(link.trim())) document.execCommand(command, false, link.trim()); }
          else document.execCommand(command, false); changed.current = true;
        }}><ComponentIcon name={icon} /></button>)}
    </div>
    <label className="design-component-configuration-link"><span>Link</span><ComponentField label="Link" value={config.link} disabled={!editable} commit={value => commit('link', value)} /></label>
  </>;
}

export function ComponentInspectorHost({ store }: { store: StoreApi<ComponentInspectorState> }) {
  const state = useStore(store, value => value), panel = useRef<HTMLDivElement>(null), flyout = useRef<HTMLDivElement>(null), returnTo = useRef<HTMLElement | null>(null);
  const [anchor, setAnchor] = useState<DOMRect | null>(null), [placement, setPlacement] = useState<CSSProperties>({}), [target, setTarget] = useState<ComponentConfiguration['target']>('component-set');
  const token = state.token, snapshot = state.snapshot, menu = state.menu;
  function close() { if (token) store.getState().close(token); const element = returnTo.current; if (element?.isConnected) element.focus({ preventScroll: true }); }
  function open(next: ComponentMenu, element: HTMLElement) { if (!token) return; returnTo.current = element; setAnchor(element.getBoundingClientRect()); setTarget('component-set'); store.getState().open(token, next); }
  useLayoutEffect(() => {
    if (!menu || !token) return; const doc = panel.current?.ownerDocument || document, win = doc.defaultView!;
    const place = () => { const inspector = doc.getElementById('inspector-body')?.getBoundingClientRect() || panel.current?.getBoundingClientRect();
      const width = menu.kind === 'configuration' || menu.kind === 'documentation' ? 320 : menu.kind === 'swap' || menu.kind === 'variables' ? 240 : menu.kind === 'values' || menu.kind === 'create' && !store.getState().draft ? 180 : 304;
      const height = flyout.current?.getBoundingClientRect().height || 200;
      setPlacement({ width, left: Math.max(8, Math.min(win.innerWidth - width - 8, menu.kind === 'values' || menu.kind === 'create' && !store.getState().draft ? (anchor?.right || win.innerWidth - 240) - width : (inspector?.left || win.innerWidth - 240) - width)),
        top: Math.max(8, Math.min(win.innerHeight - height - 8, menu.kind === 'configuration' ? inspector?.top || 81 : (anchor?.bottom || inspector?.top || 81) + 4)), maxHeight: win.innerHeight - 16, overflowY: 'auto' });
    };
    place(); const frame = win.requestAnimationFrame(() => { place(); flyout.current?.querySelector<HTMLElement>('input,textarea,[contenteditable="true"],[role="menuitem"],button')?.focus({ preventScroll: true }); });
    const outside = (event: PointerEvent) => { const element = event.target as Node; if (!flyout.current?.parentElement?.contains(element) && !returnTo.current?.contains(element)) close(); };
    doc.addEventListener('pointerdown', outside, true); win.addEventListener('resize', place);
    return () => { win.cancelAnimationFrame(frame); doc.removeEventListener('pointerdown', outside, true); win.removeEventListener('resize', place); };
  }, [token, menu?.kind, state.draft?.type, state.picker, store]);
  if (!token || !snapshot) return null;
  const editable = snapshot.editable, instance = snapshot.kind === 'instance', variant = snapshot.kind === 'variant', set = snapshot.kind === 'component-set';
  const currentProperty = menu && 'id' in menu ? [...snapshot.properties, ...snapshot.groups.flatMap(group => group.properties)].find(row => row.id === menu.id && (!('path' in menu) || row.path === menu.path)) : null;
  const command: ComponentInspectorState['command'] = (...args) => store.getState().command(...args);
  function property(row: ComponentProperty) { return <ComponentPropertyRow key={`${row.path}:${row.id}`} property={row} editable={editable} variant={variant} instance={instance}
    rename={value => command(token!, { kind: 'rename', id: row.id, value })} value={(value, checked = false) => command(token!, { kind: 'property', id: row.id, path: row.path, type: row.type, value, checked })}
    open={(kind, element) => open(kind === 'edit' ? { kind, id: row.id } : { kind, id: row.id, path: row.path }, element)} remove={() => command(token!, { kind: 'delete', id: row.id })} />; }
  const selectedConfiguration = snapshot.configurations.find(config => config.target === target) || snapshot.configurations[0];
  const closeButton = <ComponentButton label="Close" icon="close" onClick={close} />;
  let dialog = null;
  if (menu?.kind === 'create' && !state.draft) dialog = <div className="design-component-create-property-menu" role="menu" aria-label="Create property"><div className="design-component-create-property-title">Create property</div>
    {propertyTypes.map(([type, label]) => <button type="button" key={type} role="menuitem" disabled={!editable} onClick={() => store.getState().create(token, type)}><ComponentIcon name={type === 'VARIANT' ? 'componentPropVariant' : type === 'BOOLEAN' ? 'componentPropBoolean' : type === 'INSTANCE_SWAP' ? 'componentPropSwap' : 'componentPropText'} /><span>{label}</span></button>)}
    {!!snapshot.exposures.length && <><div className="design-component-create-property-divider" /><div className="design-component-create-property-title design-component-create-property-title--nested">Expose properties from</div><button type="button" role="menuitem" onClick={() => store.getState().open(token, { kind: 'exposure' })}>Nested instances</button></>}
  </div>;
  if (menu?.kind === 'create' && state.draft) { const draft = state.draft, change = (patch: Parameters<ComponentInspectorState['change']>[1]) => store.getState().change(token, patch);
    dialog = <div className={`design-component-property-create-dialog design-component-property-create-dialog--${draft.type.toLowerCase().replace('_', '-')}${draft.type === 'SLOT' ? ' design-component-property-slot-dialog' : ''}`} role="dialog" aria-label="Create property">
      <header className="design-component-property-create-header"><h2>Create property</h2>{closeButton}</header><form className="design-component-property-create-form" onSubmit={event => { event.preventDefault(); store.getState().submit(token); }}>
        <label className="design-component-property-create-row"><span>Name</span><input autoComplete="off" spellCheck={false} aria-label="Name" aria-invalid={!!state.error && state.error !== 'Pick an instance'} value={draft.name} onChange={event => change({ name: event.currentTarget.value })} /></label>
        {draft.type === 'BOOLEAN' ? <label className="design-component-property-create-row"><span>Value</span><span className="design-component-property-create-boolean"><input type="checkbox" aria-label="Value" checked={draft.value === true} onChange={event => change({ value: event.currentTarget.checked })} /><span>{draft.value ? 'True' : 'False'}</span></span></label>
          : draft.type === 'INSTANCE_SWAP' ? <div className="design-component-property-create-row"><span>Value</span><button className="design-component-property-instance-value" type="button" aria-haspopup="dialog" onClick={() => store.getState().pick(token, 'default')}>{snapshot.pages.flatMap(page => page.symbols).find(symbol => symbol.id === draft.symbolId)?.name || 'Pick instance'}<ComponentIcon name="caretDown" /></button></div>
            : draft.type !== 'SLOT' && <label className="design-component-property-create-row"><span>Value</span><input aria-label="Value" value={String(draft.value)} onChange={event => change({ value: event.currentTarget.value })} /></label>}
        {draft.type === 'SLOT' && <>
          <label className="design-convert-slot-field"><span>Description</span><textarea aria-label="Description" placeholder="How to use this slot" value={draft.description} onChange={event => change({ description: event.currentTarget.value })} /></label>
          <fieldset className="design-convert-slot-settings"><div className="design-convert-slot-settings-title">Settings</div>
            {([['minimumLayers', 'Minimum layers'], ['maximumLayers', 'Maximum layers']] as const).map(([field, label]) => <label className="design-convert-slot-number-row" key={field}><span>{label}</span><input type="number" min="0" step="1" placeholder="None" aria-label={label} value={draft[field]} onChange={event => change({ [field]: event.currentTarget.value })} /></label>)}
            {([['onlyPreferredInstances', 'Only allow preferred instances'], ['displayEmpty', 'By default, display empty slot'], ['fillCounterAxis', "By default, fill items on slot's counter axis"]] as const).map(([field, label]) => <label key={field} className="design-convert-slot-checkbox"><input type="checkbox" checked={draft[field]} onChange={event => change({ [field]: event.currentTarget.checked })} /><span>{label}</span></label>)}
          </fieldset>
        </>}
        {['SLOT', 'INSTANCE_SWAP'].includes(draft.type) && <div className="design-component-property-create-preferred"><span>Preferred instances</span><a href="/design/assets/help.html#components" target="_blank" rel="noreferrer">Learn more</a><ComponentButton label="Select preferred values" icon="plus" popup="dialog" expanded={!!state.picker} onClick={() => store.getState().pick(token, 'preferred')} /></div>}
        <div className="design-component-property-create-actions"><button type="submit" className="design-component-property-create-submit" disabled={!editable || !!state.error} title={state.error}>Create property</button></div>
      </form>
    </div>;
  }
  if (menu?.kind === 'exposure') dialog = <div className="design-component-nested-exposure-dialog" role="dialog" aria-label="Expose properties from"><header className="design-component-nested-exposure-header"><h2>Expose properties from</h2>{closeButton}</header><div className="design-component-nested-exposure-list">{snapshot.exposures.map(candidate => <label key={candidate.id} className="design-component-nested-exposure-row"><input type="checkbox" disabled={!editable} checked={candidate.checked} aria-checked={candidate.mixed ? 'mixed' : candidate.checked} ref={element => { if (element) element.indeterminate = candidate.mixed; }} onChange={event => command(token, { kind: 'expose', id: candidate.id, checked: event.currentTarget.checked })} /><span>{candidate.name}</span></label>)}</div></div>;
  if (menu?.kind === 'edit' && currentProperty) dialog = <div className="design-component-property-edit-dialog" role="dialog" aria-label={`Edit ${currentProperty.type.toLowerCase().replace('_', ' ')} property`}><header className="design-component-property-edit-header"><h2>Edit {currentProperty.type.toLowerCase().replace('_', ' ')} property</h2>{closeButton}</header><div className="design-component-property-edit-body"><label className="design-component-property-edit-name-row"><span>Name</span><ComponentField label="Name" value={currentProperty.name} disabled={!editable} commit={value => command(token, { kind: 'rename', id: currentProperty.id, value })} /></label>
    {currentProperty.type === 'VARIANT' && <><p className="design-component-property-edit-values-label">Values</p><div className="design-component-property-edit-values" role="grid">{currentProperty.variantValues.map(value => <div key={value.value} className="design-component-property-edit-value-row" role="row"><span className="design-component-property-edit-grabber" aria-hidden="true">≡</span><div className="design-component-property-edit-value-cell" role="gridcell" tabIndex={0}><div className="design-component-property-edit-value">{value.value}</div></div><div className="design-component-property-edit-select-cell" role="gridcell"><button type="button" aria-label={`Select ${value.count} ${value.count === 1 ? 'variant' : 'variants'}`} onClick={() => command(token, { kind: 'select-variants', id: currentProperty.id, value: value.value })}><ComponentIcon name="selectMatching" /></button></div></div>)}</div></>}
  </div></div>;
  if (menu?.kind === 'configuration' && selectedConfiguration) dialog = <div className={`design-component-configuration-popover${variant ? ' design-component-configuration-popover--variant' : ''}`} role="dialog" aria-label="Component configuration"><div className="design-component-configuration-header"><h2>Component configuration</h2>{closeButton}</div>
    {snapshot.configurations.length > 1 && <div className="design-component-configuration-target-shell"><div className="design-component-configuration-target-tabs" role="tablist">{snapshot.configurations.map(config => <button key={config.target} type="button" role="tab" aria-selected={selectedConfiguration.target === config.target} tabIndex={selectedConfiguration.target === config.target ? 0 : -1} onClick={() => setTarget(config.target)}><span aria-hidden="true">{config.name}</span><span>{config.name}</span></button>)}</div></div>}
    <Configuration key={selectedConfiguration.target} config={selectedConfiguration} editable={editable} commit={(field, value, text) => command(token, { kind: 'configuration', target: selectedConfiguration.target, field, value, text })} />
  </div>;
  if (menu?.kind === 'documentation') dialog = <div className="design-component-instance-documentation-dialog" role="dialog" aria-label="Component documentation"><div className="design-component-instance-documentation-header"><h2>Component documentation</h2>{closeButton}</div><div className="design-component-instance-documentation-body"><p>{snapshot.documentation?.description}</p>{snapshot.documentation?.link && <a href={snapshot.documentation.link} target="_blank" rel="noopener noreferrer nofollow">View documentation</a>}</div></div>;
  if (menu?.kind === 'values' && currentProperty) dialog = <div className="design-component-variant-menu" role="listbox" aria-label={`Edit property value for ${currentProperty.name}`}>
    {currentProperty.options.map(option => <button type="button" key={option.id} role="option" aria-selected={currentProperty.value === option.id} disabled={!editable} onClick={() => command(token, { kind: 'property', id: currentProperty.id, path: currentProperty.path, type: currentProperty.type, value: option.id, checked: false })}><span>{currentProperty.value === option.id ? '✓' : ''}</span>{option.name}</button>)}
  </div>;
  if (menu?.kind === 'variables' && currentProperty) dialog = <div className="design-variable-picker" role="dialog" aria-label="Apply variable"><header className="design-component-property-create-header"><h2>Apply variable</h2>{closeButton}</header><input type="search" role="searchbox" aria-label="Search variables" placeholder="Search" value={state.query} onChange={event => store.getState().search(token, event.currentTarget.value)} />
    <div role="listbox">{currentProperty.variables.filter(variable => variable.name.toLocaleLowerCase().includes(state.query.trim().toLocaleLowerCase())).map(variable => <button key={variable.id} type="button" role="option" aria-selected={currentProperty.variable === variable.id} disabled={!editable} onClick={() => command(token, { kind: 'variable', id: currentProperty.id, path: currentProperty.path, variableId: variable.id })}><span>{variable.name}</span><span>{variable.value}</span></button>)}</div>
    {currentProperty.variable && <button type="button" onClick={() => command(token, { kind: 'variable', id: currentProperty.id, path: currentProperty.path, variableId: '' })}>Detach variable</button>}
  </div>;
  if (menu?.kind === 'swap') dialog = <div className="design-instance-swap-dialog" role="dialog" aria-label="Swap instance"><header className="design-component-property-create-header"><h2>Swap instance</h2>{closeButton}</header><input type="search" role="searchbox" aria-label="Search" placeholder="Search" value={state.query} onChange={event => store.getState().search(token, event.currentTarget.value)} /><div className="design-instance-swap-family">{snapshot.swap.familyName}</div><div className="design-instance-swap-list" role="listbox">
    {snapshot.swap.candidates.filter(option => option.name.toLocaleLowerCase().includes(state.query.trim().toLocaleLowerCase())).map(option => <button key={option.id} type="button" role="option" aria-selected={option.active} disabled={!editable} onClick={() => command(token, { kind: 'swap', id: option.id })}><span className="design-instance-swap-thumbnail"><ComponentIcon name="createSymbol" /></span><span>{option.name}</span></button>)}
  </div></div>;
  const picker = state.picker && state.draft && <div className="design-flyout-popover design-slot-preferred-dialog" style={{ ...placement, left: Math.max(8, Number(placement.left || 8) - 248), width: 240, height: 441 }} role="dialog" aria-label={state.picker === 'preferred' ? 'Select instances' : 'Choose instance'}>
    <header className="design-slot-preferred-header"><h2>{state.picker === 'preferred' ? 'Select instances' : 'Choose instance'}</h2><ComponentButton label="Close" icon="close" onClick={() => store.getState().pick(token, null)} /></header><label className="design-slot-preferred-search"><ComponentIcon name="search" /><input type="search" aria-label="Search in this library" placeholder="Search in this library" value={state.query} onChange={event => store.getState().search(token, event.currentTarget.value)} /></label><div className="design-slot-preferred-controls"><button type="button" role="combobox" aria-label="Library" aria-expanded={false}>Created in this file<ComponentIcon name="caretDown" /></button></div>
    {state.page && <button type="button" className="design-component-property-picker-back" onClick={() => store.getState().selectPage(token, null)}>‹ {snapshot.pages.find(page => page.id === state.page)?.name}</button>}
    <div className={state.page ? 'design-instance-swap-list design-component-property-picker-symbols' : 'design-slot-preferred-list'}>
      {state.page ? snapshot.pages.find(page => page.id === state.page)?.symbols.filter(symbol => symbol.name.toLocaleLowerCase().includes(state.query.toLocaleLowerCase())).map(symbol => { const selected = state.picker === 'preferred' ? state.draft!.preferredSymbolIds.includes(symbol.id) : state.draft!.symbolId === symbol.id;
        return <button key={symbol.id} type="button" role={state.picker === 'preferred' ? 'checkbox' : 'option'} aria-checked={state.picker === 'preferred' ? selected : undefined} aria-selected={state.picker === 'default' ? selected : undefined} className={selected ? 'is-active' : ''} onClick={() => store.getState().choose(token, symbol.id)}><ComponentIcon name="createSymbol" /><span>{symbol.name}</span></button>; })
        : snapshot.pages.filter(page => !state.query || page.name.toLocaleLowerCase().includes(state.query.toLocaleLowerCase()) || page.symbols.some(symbol => symbol.name.toLocaleLowerCase().includes(state.query.toLocaleLowerCase()))).map(page => <button key={page.id} type="button" onClick={() => store.getState().selectPage(token, page.id)}><span>▱</span><span>{page.name}</span><span>›</span></button>)}
    </div>
  </div>;
  return <><div key={token} ref={panel} data-component-inspector-host="react">
    <section className={`design-section ${instance ? 'design-instance-header-section' : `design-component-header-section${variant ? ' design-component-header-section--variant' : set ? ' design-component-set-header-section' : ''}`}`} data-design-section={instance ? 'instance' : set ? 'componentSet' : 'component'}>
      <div className={instance ? 'design-instance-header-row' : 'design-component-header-row'}><span className="design-section-heading">
        {instance ? <button type="button" className="design-instance-header-button" title={snapshot.layerName} aria-label={snapshot.layerName} aria-haspopup="dialog" onClick={event => open({ kind: 'swap' }, event.currentTarget)}><span className="design-instance-header-title">{snapshot.title}</span><span className="design-instance-header-caret"><ComponentIcon name="caretDown" /></span></button>
          : <span className="design-component-header-title-shell"><ComponentField value={snapshot.title} label="Layer name" className="design-component-header-title-input" disabled={!editable} commit={value => command(token, { kind: 'title', value })} /></span>}
      </span><div className={instance ? 'design-instance-header-actions' : 'design-component-header-actions'}>
        {(instance || variant || set) && <ComponentButton label={snapshot.multiEdit ? 'Stop multi-editing' : 'Multi-edit variants'} icon="multiEditVariants" checked={snapshot.multiEdit} onClick={anchor => command(token, { kind: 'action', action: 'multi-edit' }, anchor)} />}
        {!set && !snapshot.multiEdit && <ComponentButton label="Select matching layers" icon="selectMatching" onClick={anchor => command(token, { kind: 'action', action: 'matching' }, anchor)} />}
        {!instance && !variant && <ComponentButton label="Add variant" icon="addVariant" disabled={!editable} onClick={anchor => command(token, { kind: 'action', action: 'add-variant' }, anchor)} />}
        {!instance && <ComponentButton label="Component configuration" icon="componentConfiguration" popup="dialog" expanded={menu?.kind === 'configuration'} onClick={anchor => open({ kind: 'configuration' }, anchor)} />}
        <ComponentButton label="More actions" icon="more" popup="menu" onClick={anchor => command(token, { kind: 'action', action: 'more' }, anchor)} />
      </div></div>
      {instance && <button className="design-instance-source-button" type="button" aria-label="Go to main component" onClick={() => command(token, { kind: 'action', action: 'main' })}><span className="design-instance-source-icon design-instance-source-icon--default"><ComponentIcon name="mainComponentDefault" /></span><span className="design-instance-source-icon design-instance-source-icon--hover"><ComponentIcon name="mainComponentHover" /></span><span>From this file</span></button>}
    </section>
    {!!snapshot.description && !instance && <div className="design-component-description-preview">{snapshot.description}</div>}
    {(snapshot.properties.length > 0 || snapshot.groups.length > 0 || snapshot.documentation || !instance) && <section className={`design-inspector-utility-section design-component-properties-section${instance ? ' design-instance-properties-section' : variant ? ' design-current-variant-section' : set ? ' design-component-set-properties-section' : ''}`} data-design-section={instance ? 'instanceProperties' : 'properties'}>
      {!instance && <div className="design-inspector-utility-title-row"><span className="design-inspector-utility-title">{variant ? 'Current variant' : 'Properties'}</span><span className="design-inspector-utility-actions">{variant ? <ComponentButton label="Select component" icon="selectInstance" onClick={() => command(token, { kind: 'action', action: 'select-set' })} /> : <ComponentButton label="Create property" icon="plus" disabled={!editable} popup="menu" expanded={menu?.kind === 'create'} onClick={anchor => open({ kind: 'create' }, anchor)} />}</span></div>}
      <div className="design-inspector-utility-body"><div className="design-component-properties-list">
        {snapshot.documentation && <button className="design-instance-documentation-preview" type="button" aria-label="Component documentation" aria-haspopup="dialog" onClick={event => open({ kind: 'documentation' }, event.currentTarget)}>{snapshot.documentation.description || 'View documentation'}</button>}
        {snapshot.properties.map(property)}{snapshot.groups.map(group => { const collapsed = state.collapsed[group.path] ?? group.collapsed; return <div key={group.path} className={`design-component-nested-property-group${collapsed ? ' is-collapsed' : ''}`} onPointerEnter={() => store.getState().hover(token, group.path)} onPointerLeave={() => store.getState().hover(token, null)}><button type="button" className="design-component-nested-property-header" aria-expanded={!collapsed} aria-label={`${collapsed ? 'Expand' : 'Collapse'} ${group.name} properties`} onClick={() => store.getState().toggle(token, group.path)}><span className="design-component-nested-property-caret">{collapsed ? '›' : '⌄'}</span><span className="design-component-nested-property-name">{group.name}</span></button>{!collapsed && <div className="design-component-nested-property-list">{group.properties.map(property)}</div>}</div>; })}
      </div></div>{snapshot.conflict && <div className="design-component-variant-conflict">Some variants have conflicting property values.</div>}
    </section>}
  </div>{dialog && createPortal(<div className="design-flyout-root" data-component-inspector-host="react" onClick={event => event.stopPropagation()} onPointerDown={event => event.stopPropagation()} onInput={event => event.stopPropagation()} onChange={event => event.stopPropagation()} onFocus={event => event.stopPropagation()} onBlur={event => event.stopPropagation()}
    onKeyDown={event => { event.stopPropagation(); if (event.nativeEvent.isComposing) return; if (event.key === 'Escape') { event.preventDefault(); if (state.picker) store.getState().pick(token, null); else close(); return; }
      const element = event.target as HTMLElement, tabs = element.closest('[role="tablist"]');
      if (tabs && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
        const items = [...tabs.querySelectorAll<HTMLButtonElement>('[role="tab"]')], index = items.indexOf(element as HTMLButtonElement);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (event.key === 'ArrowLeft' ? -1 : 1) + items.length) % items.length;
        event.preventDefault(); items[next]?.click(); items[next]?.focus({ preventScroll: true }); return;
      }
      if (element.matches('input[type="search"]') && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
        const dialog = element.closest('[role="dialog"]'), choices = [...(dialog?.querySelectorAll<HTMLButtonElement>('[role="listbox"] button:not([disabled]),.design-slot-preferred-list button') || [])];
        if (choices.length) { event.preventDefault(); choices[event.key === 'ArrowUp' ? choices.length - 1 : 0]?.focus({ preventScroll: true }); } return;
      }
      if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key) || element.matches('input,textarea,[contenteditable="true"]')) return;
      const container = (event.target as HTMLElement).closest('[role="listbox"],[role="menu"]') || flyout.current, items = [...(container?.querySelectorAll<HTMLElement>('button:not([disabled])') || [])]; if (!items.length) return;
      const index = items.indexOf(event.target as HTMLElement), next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (event.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length; event.preventDefault(); items[next]?.focus({ preventScroll: true });
    }}><div ref={flyout} className="design-flyout-popover" style={placement}>{dialog}</div>{picker}</div>, document.body)}</>;
}
