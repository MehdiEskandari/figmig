import type { GuideMenu, GuideRow } from '../../features/inspector-guides/types';
import { InspectorGuideIcon } from '../atoms/InspectorGuideIcon';

export function InspectorGuideRow({ row, index, editable, menu, open, command }:
  { row: GuideRow; index: number; editable: boolean; menu: GuideMenu | null;
    open(menu: GuideMenu, element: HTMLElement): void; command(kind: 'visibility' | 'remove', index: number): void }) {
  return <div className={`design-layout-guide-row${row.visible ? '' : ' is-hidden'}`} data-design-layout-guide-row={index}>
    <button className={`design-layout-guide-icon-button design-layout-guide-icon-button--settings${menu?.index === index && menu.kind !== 'styles' ? ' is-open' : ''}`}
      type="button" title="Layout guide settings" aria-label="Layout guide settings" data-design-menu-trigger={`layout-guide-settings-${index}`}
      data-design-readonly-allowed="true" aria-haspopup="dialog" aria-expanded={menu?.index === index && menu.kind === 'settings'} onClick={event => open({ kind: 'settings', index }, event.currentTarget)}>
      <InspectorGuideIcon name={row.type === 'COLUMNS' ? 'layoutGuideColumns' : row.type === 'ROWS' ? 'layoutGuideRows' : 'layoutGuideGrid'} />
    </button>
    <button className={`design-layout-guide-type-button${menu?.index === index && menu.kind === 'type' ? ' is-open' : ''}`}
      type="button" role="combobox" aria-expanded={menu?.index === index && menu.kind === 'type'} aria-haspopup="listbox" title={row.label}
      data-design-readonly-allowed="true" data-design-menu-trigger={`layout-guide-type-${index}`} onClick={event => open({ kind: 'type', index }, event.currentTarget)}>
      <span className="design-layout-guide-type-label">{row.label}</span><span className="design-layout-guide-type-caret"><InspectorGuideIcon name="caretDown" /></span>
    </button>
    <button className={`design-layout-guide-icon-button design-layout-guide-icon-button--visibility${row.visible ? '' : ' is-off'}`} type="button" title="Toggle visibility" aria-label="Toggle visibility"
      disabled={!editable} data-design-layout-guide-visibility={index} onClick={() => command('visibility', index)}><InspectorGuideIcon name={row.visible ? 'eye' : 'eyeDisabled'} /></button>
    <button className="design-layout-guide-icon-button design-layout-guide-icon-button--remove" type="button" title="Remove layout guide" aria-label="Remove layout guide" disabled={!editable}
      data-design-layout-guide-remove={index} onClick={() => command('remove', index)}><InspectorGuideIcon name="minus" /></button>
  </div>;
}
