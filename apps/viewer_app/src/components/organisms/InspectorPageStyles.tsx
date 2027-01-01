import type { PageCatalogCommand, PageStyleGroup } from '../../features/inspector-page/catalog-types';
import { PaintEditorIcon } from '../../features/paint-editor/components/atoms/PaintEditorIcon';
import { InspectorPageStyleRow } from '../molecules/InspectorPageStyleRow';
import { isolateInspectorButtonKey } from '../../features/inspector-frame/policy';

export function InspectorPageStyles({ groups, expanded, selected, renaming, editable, command, toggle, select }: {
  groups: readonly PageStyleGroup[]; expanded: readonly string[]; selected: string; renaming: string; editable: boolean;
  command(command: PageCatalogCommand, anchor?: HTMLElement): void; toggle(folderKey: string): void; select(styleId: string): void;
}) {
  return <section className="design-page-section" data-design-page-section="styles" data-inspector-page-styles="react">
    <div className="design-page-section-header"><span className="design-page-section-label">Styles</span>
      <span className="design-page-section-action"><button className="design-icon-button design-icon-button--ghost" type="button" title="Styles action"
        data-design-page-utility-action="add-page-style" onKeyDown={isolateInspectorButtonKey} onClick={event => {
          event.stopPropagation();event.currentTarget.closest('section')?.querySelector<HTMLElement>('[data-design-page-style-create]')?.focus();command({ kind: 'style-help' });
        }}><PaintEditorIcon name="plus" /></button></span>
    </div>
    <div className="design-page-style-list">{groups.map(group => <div className="design-page-style-group" key={group.kind}>
      <div className="design-page-style-heading"><span>{group.title}</span>
        <button className="design-page-style-heading-action" type="button" title={`Create ${group.title}`} aria-label={`Create ${group.title}`} disabled={!editable}
          data-design-page-style-create={group.kind} onKeyDown={isolateInspectorButtonKey}
          onClick={event => { event.stopPropagation();command({ kind: 'style-create', styleKind: group.kind }, event.currentTarget); }}><PaintEditorIcon name="plus" /></button>
      </div>
      {!!group.rows.length && <div className="design-page-style-tree" role="tree">{group.rows.filter(row => row.ancestors.every(key => expanded.includes(key))).map(row =>
        <InspectorPageStyleRow key={row.id} row={row} expanded={!!row.folderKey && expanded.includes(row.folderKey)} selected={!row.folderKey && row.kind === 'text' && selected === row.id}
          renaming={renaming === row.id} editable={editable} toggle={() => toggle(row.folderKey)}
          activate={() => row.kind === 'text' ? select(row.id) : command({ kind: 'style-activate', styleId: row.id })}
          edit={anchor => command({ kind: 'style-edit', styleId: row.id }, anchor)}
          rename={name => command({ kind: 'style-rename', styleId: row.id, name })} cancelRename={() => command({ kind: 'style-cancel-rename', styleId: row.id })} />
      )}</div>}
    </div>)}
      {groups.every(group => !group.rows.length) && <div className="design-note" style={{ padding: '0 16px 12px' }}>Create styles from a selected layer using the plus buttons.</div>}
    </div>
  </section>;
}
