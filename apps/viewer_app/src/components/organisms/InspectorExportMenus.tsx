import type { CSSProperties, RefObject } from 'react';
import type { StoreApi } from 'zustand/vanilla';
import type { ExportState } from '../../features/inspector-export/store';
import type { ExportMenu, ExportSnapshot } from '../../features/inspector-export/types';
import { InspectorExportIcon } from '../atoms/InspectorExportIcon';
import { InspectorExportField } from '../molecules/InspectorExportField';
import { handleExportChoiceKeydown } from '../../features/inspector-export/keyboard';

export function InspectorExportMenus({ store, token, snapshot, menu, advancedStyle, choiceStyle, advancedRef, choiceRef, open, close, choose }: {
  store: StoreApi<ExportState>; token: string; snapshot: ExportSnapshot; menu: ExportMenu;
  advancedStyle: CSSProperties; choiceStyle: CSSProperties;
  advancedRef: RefObject<HTMLDivElement | null>; choiceRef: RefObject<HTMLDivElement | null>;
  open(menu: ExportMenu, element: HTMLElement): void; close(parent?: boolean): void; choose(value: string): void;
}) {
  const setting = snapshot.settings[menu.index];if (!setting) return null;
  const advanced = ['advanced', 'color-profile', 'resampling'].includes(menu.kind);
  const label = menu.kind === 'constraint' ? 'Export constraints for content scale or width/height dimensions'
    : menu.kind === 'format' ? 'Export file type' : menu.kind === 'color-profile' ? 'Color profile' : 'Image resampling';
  const selected = menu.kind === 'constraint' ? setting.constraintLabel : menu.kind === 'format' ? setting.format
    : menu.kind === 'color-profile' ? setting.colorProfile : setting.imageResampling;
  return <>
    {advanced && <div ref={advancedRef} className="design-flyout-popover design-dialog-popover design-export-advanced-popover"
      role="dialog" aria-label="Export" style={advancedStyle} onClick={event => event.stopPropagation()}
      onKeyDown={event => { event.stopPropagation();if (event.key === 'Escape') { event.preventDefault();close(); } }}>
      <div className="design-popover-header"><h2 className="design-popover-title">Export</h2>
        <button className="design-icon-button design-icon-button--ghost" type="button" aria-label="Close" title="Close"
          data-design-export-advanced-close="true" data-design-readonly-allowed="true" onClick={() => close()}><InspectorExportIcon name="close" /></button></div>
      <div className="design-popover-body"><div className="design-export-advanced-stack">
        <div className="design-export-advanced-row"><label className="design-export-advanced-label" htmlFor={`design-export-suffix-${menu.index}`}>Suffix</label>
          <InspectorExportField store={store} token={token} index={menu.index} setting={setting} editable={snapshot.editable} suffix /></div>
        {(['color-profile', 'resampling'] as const).map(kind => <div className="design-export-advanced-row" key={kind}>
          <span className="design-export-advanced-label">{kind === 'color-profile' ? 'Color profile' : 'Image resampling'}</span>
          <button className={`design-popover-select-button${menu.kind === kind ? ' is-open' : ''}`} type="button" role="combobox"
            aria-label={kind === 'color-profile' ? 'Color profile' : 'Image resampling'} aria-haspopup="listbox" aria-expanded={menu.kind === kind}
            data-design-readonly-allowed="true"
            data-design-menu-trigger={`export-${kind}-${menu.index}`} onClick={event => open({ kind, index: menu.index }, event.currentTarget)}>
            <span className="design-popover-select-button-label">{kind === 'color-profile' ? setting.colorProfile : setting.imageResampling}</span><InspectorExportIcon name="caretDown" /></button>
        </div>)}
        <div className="design-export-advanced-checkboxes">
          {(['ignoreOverlappingLayers', ...(snapshot.boundingBoxAvailable ? ['includeBoundingBox'] as const : [])] as const).map(field =>
            <label className="design-fill-export" key={field}><input type="checkbox" checked={setting[field]} disabled={!snapshot.editable}
              data-design-export-setting-checkbox={field} data-design-index={menu.index}
              onChange={event => store.getState().command(token, { kind: 'checkbox', index: menu.index, field, value: event.currentTarget.checked })} />
              <span className="design-fill-export-box" /><span>{field === 'ignoreOverlappingLayers' ? 'Ignore overlapping layers' : 'Include bounding box'}</span></label>)}
        </div>
      </div></div>
    </div>}
    {menu.kind !== 'advanced' && <div ref={choiceRef} className={`design-flyout-popover design-select-menu-popover design-export-${menu.kind}-menu`}
      role={menu.kind === 'constraint' ? 'menu' : 'listbox'} aria-label={label} style={choiceStyle} tabIndex={-1}
      onClick={event => event.stopPropagation()} onKeyDown={event => {
        event.stopPropagation();
        if (event.key === 'Escape' || event.key === 'Tab') { event.preventDefault();close(advanced);return; }
        handleExportChoiceKeydown(event, event.currentTarget, event.currentTarget.ownerDocument.activeElement);
      }}><div className="design-select-menu-list">
        {snapshot.choices[menu.kind].map(choice => <button key={choice.value} type="button" role={menu.kind === 'constraint' ? 'menuitemradio' : 'option'}
          className={`design-select-menu-option${choice.value === selected ? ' is-active' : ''}`} tabIndex={choice.value === selected ? 0 : -1}
          aria-selected={menu.kind === 'constraint' ? undefined : choice.value === selected} aria-checked={menu.kind === 'constraint' ? choice.value === selected : undefined}
          disabled={!snapshot.editable} data-design-menu-option={choice.value} data-design-property={menu.index} onClick={() => choose(choice.value)}>
          <span className="design-select-menu-option-check">{choice.value === selected && <InspectorExportIcon name="check" />}</span>
          <span className="design-select-menu-option-label">{choice.label}</span>
        </button>)}
      </div></div>}
  </>;
}
