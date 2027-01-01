import type { StoreApi } from 'zustand';
import type { EffectsState } from '../../features/inspector-effects/store';
import type { EffectRow, EffectsMenu } from '../../features/inspector-effects/types';
import { InspectorEffectsIcon, type InspectorEffectsIconName } from '../atoms/InspectorEffectsIcon';

export function InspectorEffectsRow({ store, token, row, index, editable, mixed, draggable, menu, open }: {
  store: StoreApi<EffectsState>; token: string; row: EffectRow; index: number; editable: boolean; mixed: boolean; draggable: boolean;
  menu: EffectsMenu | null; open(menu: EffectsMenu, element: HTMLElement): void;
}) {
  return <div className={`design-layer-card design-effect-card${draggable ? ' is-draggable' : ''}`}
    draggable={draggable} data-layer-collection={draggable ? 'effects' : undefined} data-layer-index={draggable ? index : undefined}>
    <div className={`design-effect-row${row.visible ? '' : ' is-hidden'}`}>
      <button className="design-effect-button" type="button" title={row.label} aria-label={`Effect settings: ${row.label}`}
        data-design-menu-trigger={`effect-settings-${index}`} data-design-readonly-allowed="true"
        aria-haspopup="dialog" aria-expanded={menu?.index === index} onClick={event => open({ kind: 'settings', index }, event.currentTarget)}>
        <span className="design-effect-button-icon" aria-hidden="true"><InspectorEffectsIcon name={row.type as InspectorEffectsIconName} /></span>
        <span className="design-effect-button-label">{row.label}</span>
      </button>
      {!mixed && <>
        <button className={`design-effect-action design-effect-action--visibility${row.visible ? '' : ' is-off'}`} type="button"
          title={row.visible ? 'Hide effect' : 'Show effect'} role="checkbox" aria-label="Toggle visibility" aria-checked={row.visible}
          data-design-effect-visibility={index} disabled={!editable} onClick={() => store.getState().command(token, { kind: 'visibility', index })}>
          <InspectorEffectsIcon name={row.visible ? 'eye' : 'eyeDisabled'} />
        </button>
        <button className="design-effect-action design-effect-action--remove" type="button" title="Remove" aria-label="Remove"
          data-design-effect-remove={index} disabled={!editable} onClick={() => store.getState().command(token, { kind: 'remove', index })}>
          <InspectorEffectsIcon name="minus" />
        </button>
      </>}
    </div>
  </div>;
}
