import type { CSSProperties, ReactNode } from 'react';
import type { EffectStyleRow } from '../../features/effect-styles/types';
import { InspectorEffectsIcon } from '../atoms/InspectorEffectsIcon';
import { EffectStyleIcon } from '../atoms/EffectStyleIcon';

export function EffectStyleCatalog({ rows, query, editable, apply, edit }: { rows: readonly EffectStyleRow[]; query: string; editable: boolean; apply(id: string): void; edit(id: string, anchor: HTMLElement): void }) {
  type Branch = { folders: Map<string, Branch>; rows: (EffectStyleRow & { label: string })[] };
  const root: Branch = { folders: new Map(), rows: [] }, search = query.trim().toLowerCase();
  for (const row of rows) {
    if (search && !row.name.toLowerCase().includes(search)) continue;
    const parts = row.name.split('/').map(part => part.trim()).filter(Boolean);let branch = root;
    for (const part of parts.slice(0, -1)) { if (!branch.folders.has(part)) branch.folders.set(part, { folders: new Map(), rows: [] });branch = branch.folders.get(part)!; }
    branch.rows.push({ ...row, label: parts.at(-1) || row.name });
  }
  const style = (depth: number) => ({ '--style-depth': depth } as CSSProperties);
  const show = (row: HTMLElement) => {
    const tooltip = row.querySelector<HTMLElement>('[role="tooltip"]');if (!tooltip) return;
    tooltip.classList.add('is-visible');const rect = row.getBoundingClientRect(), tip = tooltip.getBoundingClientRect(), win = row.ownerDocument.defaultView!;
    const clamp = (value: number, max: number) => Math.max(8, Math.min(value, Math.max(8, max)));
    tooltip.style.left = `${clamp(rect.left - tip.width - 8 < 8 ? rect.right + 8 : rect.left - tip.width - 8, win.innerWidth - tip.width - 8)}px`;
    tooltip.style.top = `${clamp(rect.top + (rect.height - tip.height) / 2, win.innerHeight - tip.height - 8)}px`;
  };
  const hide = (row: HTMLElement) => { const tooltip = row.querySelector<HTMLElement>('[role="tooltip"]');tooltip?.classList.remove('is-visible');tooltip?.style.removeProperty('left');tooltip?.style.removeProperty('top'); };
  const render = (branch: Branch, depth = 0): ReactNode => <>
    {branch.rows.sort((a, b) => a.sortPosition < b.sortPosition ? -1 : a.sortPosition > b.sortPosition ? 1 : a.name.localeCompare(b.name)).map(row => {
      const id = `react-effect-style-description-${row.id.replace(/[^a-zA-Z0-9_-]+/g, '-')}`;
      return <div key={row.id} className={`design-effect-style-row${row.active ? ' is-active' : ''}`} role="row" aria-selected={row.active} style={style(depth)} data-design-effect-style-id={row.id}
        data-effect-style-description-row={row.description ? 'true' : undefined}
        onMouseEnter={event => show(event.currentTarget)} onMouseLeave={event => hide(event.currentTarget)}
        onFocus={event => show(event.currentTarget)} onBlur={event => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) hide(event.currentTarget); }}>
        <button className="design-effect-style-row-main" type="button" role="rowheader" data-design-menu-option="true" data-design-action="apply-document-style" data-design-value={row.id}
          aria-describedby={row.description ? id : undefined} disabled={!editable} onClick={() => apply(row.id)}>
          <span className="design-style-picker-prefix" aria-hidden="true"><InspectorEffectsIcon name="effectConsumedStyle" /></span><span className="design-style-picker-name">{row.label}</span>
        </button>
        <button className="design-effect-style-row-edit" type="button" aria-label="Edit style" title="Edit style" aria-haspopup="dialog" data-design-style-picker-action="edit-effect-style" data-design-style-id={row.id}
          aria-describedby={row.description ? id : undefined} onClick={event => edit(row.id, event.currentTarget)}><EffectStyleIcon name="sliders" /></button>
        {row.description && <div className="design-effect-style-description-tooltip" id={id} role="tooltip" data-effect-style-description-tooltip="true">{row.description}</div>}
      </div>;
    })}
    {[...branch.folders].sort(([a], [b]) => a.localeCompare(b)).map(([name, folder]) => <div key={name} style={{ display: 'contents' }}><div className="design-effect-style-folder" style={style(depth)}>{name}</div>{render(folder, depth + 1)}</div>)}
  </>;
  return <div className="design-text-styles-grid design-effect-styles-grid" role="grid" aria-label="Effect styles">
    {root.rows.length || root.folders.size ? <div className="design-style-picker-list">{render(root)}</div> : search ? <div className="design-text-styles-empty">No styles match this search.</div> : null}
  </div>;
}
