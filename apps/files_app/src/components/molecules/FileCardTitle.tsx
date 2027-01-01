import { useLayoutEffect, useRef } from 'react';
import { useStore } from 'zustand';
import { Input } from '@figmig/ui';
import { fileMetadataStore } from '../../features/file-metadata/controller';
interface FileCardTitleProps { id: string; title: string; list: boolean; renaming: boolean; titleClassName?: string }
export function FileCardTitle({ id, title, list, renaming, titleClassName }: FileCardTitleProps) {
  const input = useRef<HTMLInputElement>(null);
  const rename = useStore(fileMetadataStore, state => state.rename);
  const active = renaming && rename.id === id;
  useLayoutEffect(() => { if (active) { input.current?.focus({ preventScroll: true }); input.current?.select(); } }, [active]);
  const className = titleClassName || `file-title${list ? ' file-title--list' : ''}`;
  if (!active) return <h2 className={className} title={title}>{title}</h2>;
  const errorId = `file-rename-error-${id}`;
  return <h2 className={`${className} file-title--renaming`} title="Rename file">
    <span className="visually-hidden">Rename file</span>
    <Input ref={input} className="file-title-rename-input" type="text" value={rename.draft} readOnly={rename.busy || rename.denied}
      data-card-rename-input={id} aria-label={`Rename file ${title}`} aria-busy={rename.busy} aria-invalid={!!rename.error} aria-describedby={rename.error ? errorId : undefined} autoComplete="off" spellCheck
      onClick={event => event.stopPropagation()} onChange={event => fileMetadataStore.getState().editRename(event.currentTarget.value)}
      onBlur={event => { event.stopPropagation(); if (!fileMetadataStore.getState().rename.error) void fileMetadataStore.getState().submitRename(); }}
      onKeyDown={event => {
        event.stopPropagation();
        if (event.key === 'Enter') { event.preventDefault(); void fileMetadataStore.getState().submitRename(); }
        else if (event.key === 'Escape') { event.preventDefault(); fileMetadataStore.getState().cancelRename(); }
      }} />
    {rename.error && <span id={errorId} role="alert" className="file-rename-error">{rename.error}</span>}
  </h2>;
}
