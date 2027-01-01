import type { CSSProperties, RefObject } from 'react';
import type { StoreApi } from 'zustand';
import type { EffectStylesState, EffectStyleForm as Form } from '../../features/effect-styles/store';
import type { EffectStylesSnapshot } from '../../features/effect-styles/types';
import { InspectorEffectsIcon, type InspectorEffectsIconName } from '../atoms/InspectorEffectsIcon';

export function EffectStyleForm({ store, form, snapshot, style, formRef, close, settings, added }: {
  store: StoreApi<EffectStylesState>; form: Form; snapshot: EffectStylesSnapshot; style: CSSProperties;
  formRef: RefObject<HTMLDivElement | null>; close(): void; settings(index: number, anchor: HTMLElement): void; added(index: number, shader: boolean): void;
}) {
  const create = form.kind === 'create', rows = create ? snapshot.rows : snapshot.editor?.rows || [];
  const command = (action: 'add' | 'remove' | 'visibility', index?: number, type?: string) => store.getState().command(create
    ? { kind: 'property', action, index, type } : { kind: 'edit-property', action, index, styleId: form.styleId });
  const metadata = (field: 'name' | 'description') => ({
    value: form[field], onChange: (event: { currentTarget: HTMLInputElement | HTMLTextAreaElement }) => store.getState().draft(field, event.currentTarget.value),
    onBlur: () => { if (!create) store.getState().commitField(field); },
    onKeyDown: (event: React.KeyboardEvent) => {
      if (event.nativeEvent.isComposing || event.key !== 'Enter' || field === 'description' && !event.metaKey && !event.ctrlKey) return;
      event.preventDefault();event.stopPropagation();if (!create) store.getState().commitField(field);
    },
  });
  return <div ref={formRef} className={`design-text-style-editor ${create ? 'design-effect-style-create' : 'design-effect-style-editor'}`} role="dialog" aria-label={create ? 'Create new effect style' : 'Edit effect style'}
    data-effect-style-create-dialog={create ? '' : undefined} data-design-effect-style-editor={create ? undefined : form.styleId} tabIndex={-1} style={{ ...style, maxHeight: 'calc(100vh - 24px)' }}>
    <header className="design-text-style-editor-head"><h2>{create ? 'Create new effect style' : 'Edit effect style'}</h2><div className="design-text-style-editor-head-actions">
      {!create && <button type="button" aria-label="Delete style" title="Delete style" disabled={!snapshot.editable} data-effect-style-editor-action="delete" onClick={() => store.getState().command({ kind: 'delete', styleId: form.styleId })}><InspectorEffectsIcon name="minus" /></button>}
      <button type="button" aria-label="Close" title="Close" onClick={close}><InspectorEffectsIcon name="close" /></button>
    </div></header>
    {create && <div className="design-effect-style-create-preview" role="img" aria-label="Effect preview"><svg xmlns="http://www.w3.org/2000/svg" width="304" height="152" viewBox="0 0 304 152" dangerouslySetInnerHTML={{ __html: snapshot.preview }} /></div>}
    <div className={create ? 'design-effect-style-create-content' : undefined} style={create ? undefined : { display: 'contents' }}>
      <div className="design-text-style-editor-meta">
        <label><span>Name</span><input aria-label="Name" placeholder="New effect style" data-effect-style-create-field={create ? 'name' : undefined} data-effect-style-editor-field={create ? undefined : 'name'} autoComplete="off" disabled={!snapshot.editable} {...metadata('name')} /></label>
        <label><span>Description</span><textarea aria-label="Description" placeholder="What's it for?" rows={1} data-effect-style-create-field={create ? 'description' : undefined} data-effect-style-editor-field={create ? undefined : 'description'} disabled={!snapshot.editable} {...metadata('description')} /></label>
      </div>
      {(!create || form.expanded) && <section className={create ? 'design-effect-style-create-properties' : 'design-effect-style-editor-properties'}>
        <div className={create ? 'design-effect-style-create-properties-head' : 'design-effect-style-editor-properties-head'}><h2>Properties</h2>
          <button type="button" aria-label="Add effect" title="Add effect" disabled={!snapshot.editable || create && !snapshot.common} aria-haspopup={create ? 'menu' : undefined} aria-expanded={create ? form.addOpen : undefined}
            data-effect-style-create-action={create ? 'add' : undefined} data-effect-style-editor-action={create ? undefined : 'add'} onClick={() => create ? store.getState().addMenu() : command('add')}><InspectorEffectsIcon name="plus" /></button>
        </div><div className={create ? undefined : 'design-effect-style-editor-list'} role="grid" aria-label="Effect properties">
          {rows.map((row, index) => ({ row, index })).sort((a, b) => create ? b.index - a.index : a.index - b.index).map(({ row, index }) => <div className={`${create ? 'design-effect-style-create-row' : 'design-effect-style-editor-row'}${row.visible ? '' : ' is-hidden'}`} role="row" key={index}>
            {create ? <button className="design-effect-button" type="button" aria-label={row.label} aria-haspopup="dialog" data-design-menu-trigger={`effect-settings-${index}`} disabled={!snapshot.editable} onClick={event => settings(index, event.currentTarget)}>
              <span className="design-effect-button-icon" aria-hidden="true"><InspectorEffectsIcon name={row.type as InspectorEffectsIconName} /></span><span className="design-effect-button-label">{row.label}</span>
            </button> : <span className="design-effect-style-editor-kind" role="rowheader">{row.label}</span>}
            {create ? <button type="button" role="checkbox" aria-checked={row.visible} aria-label="Toggle visibility" disabled={!snapshot.editable} data-effect-style-create-action="toggle" data-effect-style-create-index={index}
              onClick={() => command('visibility', index)}><InspectorEffectsIcon name={row.visible ? 'eye' : 'eyeDisabled'} /></button>
              : <label className="design-effect-style-editor-visibility" title={row.visible ? 'Hide effect' : 'Show effect'}><input type="checkbox" aria-label="Toggle visibility" checked={row.visible}
                disabled={!snapshot.editable} data-effect-style-editor-action="toggle" data-effect-style-editor-index={index} onChange={() => command('visibility', index)} /><span aria-hidden="true"><InspectorEffectsIcon name={row.visible ? 'eye' : 'eyeDisabled'} /></span></label>}
            <button type="button" aria-label="Remove" title="Remove" disabled={!snapshot.editable} data-effect-style-create-action={create ? 'remove' : undefined} data-effect-style-create-index={create ? index : undefined}
              data-effect-style-editor-action={create ? undefined : 'remove'} data-effect-style-editor-index={create ? undefined : index} onClick={() => command('remove', index)}><InspectorEffectsIcon name="minus" /></button>
          </div>)}
          {!rows.length && !create && <div className="design-effect-style-editor-empty">No effects</div>}
        </div>
      </section>}
    </div>
    {create && <footer><button type="button" className="design-effect-style-create-options" data-effect-style-create-action="options" onClick={() => store.getState().options()}>{form.expanded ? 'Hide options' : 'Show more options'}</button>
      <button type="button" className="design-effect-style-create-submit" data-effect-style-create-action="create" disabled={!snapshot.canCreate} onClick={() => store.getState().command({ kind: 'create', name: form.name, description: form.description })}>Create style</button>
    </footer>}
    {create && form.expanded && form.addOpen && <div className="design-effect-style-create-add-menu" role="menu" aria-label="Effect type">{snapshot.types.map((type, i) =>
      <button type="button" role="menuitem" tabIndex={i ? -1 : 0} key={type.value} data-effect-style-create-add-type={type.value} onClick={() => {
        if (type.value === 'SHADER') { store.getState().addMenu();const index = store.getState().snapshot!.rows.length - 1;if (index >= 0) added(index, true); }
        else if (command('add', undefined, type.value)) added(store.getState().snapshot!.rows.length - 1, false);
      }}><span aria-hidden="true"><InspectorEffectsIcon name={type.value as InspectorEffectsIconName} /></span>{type.label}</button>)}</div>}
  </div>;
}
