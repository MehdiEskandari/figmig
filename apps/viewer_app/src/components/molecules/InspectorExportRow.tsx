import type { StoreApi } from 'zustand/vanilla';
import type { ExportState } from '../../features/inspector-export/store';
import type { ExportMenu, ExportSetting } from '../../features/inspector-export/types';
import { InspectorExportIcon } from '../atoms/InspectorExportIcon';
import { InspectorExportField } from './InspectorExportField';
export function InspectorExportRow({ store, token, index, setting, editable, menu, open }: {
  store: StoreApi<ExportState>; token: string; index: number; setting: ExportSetting; editable: boolean;
  menu: ExportMenu | null; open(menu: ExportMenu, element: HTMLElement): void;
}) {
  const expanded = (kind: ExportMenu['kind']) => menu?.index === index && (menu.kind === kind || kind === 'advanced' && ['color-profile', 'resampling'].includes(menu.kind));
  return <div className="design-export-row">
    <div className="design-export-split-field">
      <InspectorExportField store={store} token={token} index={index} setting={setting} editable={editable}
        options={element => open({ kind: 'constraint', index }, element.closest('.design-export-split-field')?.querySelector<HTMLElement>('[data-design-menu-trigger]') || element)} />
      <button className={`design-export-split-trigger${expanded('constraint') ? ' is-open' : ''}`} type="button"
        aria-label="Select an option" title="Select an option" data-design-menu-trigger={`export-constraint-${index}`}
        data-design-readonly-allowed="true"
        aria-haspopup="menu" aria-expanded={expanded('constraint')} disabled={!setting.scalable}
        onClick={event => open({ kind: 'constraint', index }, event.currentTarget)}><InspectorExportIcon name="caretDown" /></button>
    </div>
    <button className={`design-export-format-button${expanded('format') ? ' is-open' : ''}`} type="button" role="combobox"
      aria-label="Export file type" title="Export file type" aria-haspopup="listbox" aria-expanded={expanded('format')}
      data-design-menu-trigger={`export-format-${index}`} data-design-readonly-allowed="true" onClick={event => open({ kind: 'format', index }, event.currentTarget)}>
      <span className="design-export-format-button-label">{setting.format}</span><InspectorExportIcon name="caretDown" />
    </button>
    <div className="design-export-row-actions">
      <button className={`design-icon-button design-icon-button--ghost${expanded('advanced') ? ' is-open' : ''}`} type="button"
        aria-label="Advanced export settings" title="Advanced export settings" aria-haspopup="dialog" aria-expanded={expanded('advanced')}
        data-design-readonly-allowed="true"
        data-design-menu-trigger={`export-advanced-${index}`} onClick={event => open({ kind: 'advanced', index }, event.currentTarget)}><InspectorExportIcon name="more" /></button>
      <button className="design-icon-button design-icon-button--ghost" type="button" aria-label="Remove" title="Remove"
        data-design-export-remove={index} disabled={!editable} onClick={() => store.getState().command(token, { kind: 'remove', index })}><InspectorExportIcon name="minus" /></button>
    </div>
  </div>;
}
