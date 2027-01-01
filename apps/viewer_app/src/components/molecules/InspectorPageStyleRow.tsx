import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { PageStyleRow } from '../../features/inspector-page/catalog-types';
import { PaintEditorIcon } from '../../features/paint-editor/components/atoms/PaintEditorIcon';
import { InspectorPageStyleIcon } from '../atoms/InspectorPageStyleIcon';
import { isolateInspectorButtonKey } from '../../features/inspector-frame/policy';

function Rename({ row, save, cancel }: { row: PageStyleRow; save(name: string): void; cancel(): void }) {
  const [draft, setDraft] = useState(row.name), finished = useRef(false);
  useLayoutEffect(() => { setDraft(row.name);finished.current = false; }, [row.id, row.name]);
  const commit = () => { if (!finished.current) { finished.current = true;save(draft); } };
  return <input className="design-page-style-input" type="text" value={draft} data-design-style-rename-input={row.id} aria-label="Rename style"
    onChange={event => { event.stopPropagation();setDraft(event.currentTarget.value); }} onClick={event => event.stopPropagation()}
    onBlur={commit} onKeyDown={event => { event.stopPropagation();
      if (event.nativeEvent.isComposing) return;
      if (event.key === 'Enter') { event.preventDefault();commit(); }
      else if (event.key === 'Escape') { event.preventDefault();finished.current = true;cancel(); }
    }} />;
}

export function InspectorPageStyleRow({ row, expanded, selected, renaming, editable, activate, toggle, edit, rename, cancelRename }: {
  row: PageStyleRow; expanded: boolean; selected: boolean; renaming: boolean; editable: boolean;
  activate(): void; toggle(): void; edit(anchor: HTMLElement): void; rename(name: string): void; cancelRename(): void;
}) {
  const folder = !!row.folderKey, text = !folder && row.kind === 'text';
  return <div className={`design-page-style-row${renaming ? ' is-renaming' : ''}${expanded ? ' is-expanded' : ''}${folder ? '' : ' is-leaf'}${row.meta || row.identityMeta ? ' has-meta' : ''}${selected ? ' is-selected' : ''}`}
    role={folder || text ? 'treeitem' : 'button'} tabIndex={0} aria-expanded={folder ? expanded : undefined} aria-selected={text ? selected : undefined}
    aria-label={row.identityMeta ? row.accessibleName : undefined} style={{ '--page-style-depth': row.depth } as CSSProperties}
    data-design-page-style-row={row.id} data-design-page-style-kind={row.kind} data-design-page-style-name={row.fullName}
    data-design-page-style-folder={row.folderKey || undefined} onClick={event => { event.stopPropagation();if (!folder) activate(); }}
    onKeyDown={event => {
      if (event.target !== event.currentTarget || event.metaKey || event.ctrlKey || event.altKey || event.nativeEvent.isComposing) return;
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault();event.stopPropagation();if (folder) toggle();else activate(); }
    }}>
    <InspectorPageStyleIcon row={row} expanded={expanded} toggle={toggle} />
    {renaming ? <Rename row={row} save={rename} cancel={cancelRename} /> : <>
      <span className="design-page-style-name">{row.name}</span>
      {[row.meta, row.identityMeta].filter(Boolean).map((meta, index) => <span key={index} className="design-page-style-meta">{'· ' + meta}</span>)}
    </>}
    {selected && <button className="design-page-text-style-edit" type="button" title="Edit style" aria-label="Edit style" disabled={!editable}
      data-design-page-text-style-edit={row.id} data-design-style-picker-action="edit-text-style" data-design-style-id={row.id}
      onKeyDown={isolateInspectorButtonKey} onClick={event => { event.stopPropagation();edit(event.currentTarget); }}><PaintEditorIcon name="variableEditSliders" /></button>}
  </div>;
}
