import { useRef } from 'react';
import { useStore, type StoreApi } from 'zustand';
import type { ScaleState } from '../../features/inspector-scale/store';
import { InspectorScaleIcon } from '../atoms/InspectorScaleIcon';
import { InspectorScaleField } from '../atoms/InspectorScaleField';
import { InspectorScaleAnchor } from '../molecules/InspectorScaleAnchor';
import { InspectorScaleMenu } from '../molecules/InspectorScaleMenu';
import { isolateInspectorButtonKey } from '../../features/inspector-frame/policy';

export function InspectorScale({ store }: { store: StoreApi<ScaleState> }) {
  const state = useStore(store, value => value), { snapshot, token } = state, trigger = useRef<HTMLButtonElement>(null);
  if (!snapshot || !token) return null;
  const open = () => { if (trigger.current) store.getState().openMenu(token, trigger.current); };
  return <section className="design-scale-section" data-design-scale-panel="true" data-inspector-scale-root="true">
    <div className="design-scale-title-row"><h2>Scale</h2>
      <button className="design-scale-close" type="button" aria-label="Close" data-scale-tool-close="true" onKeyDown={isolateInspectorButtonKey}
        onClick={event => { event.stopPropagation();store.getState().command(token, { kind: 'close' }, event.currentTarget); }}><InspectorScaleIcon name="close" /></button>
    </div>
    <fieldset className="design-scale-dimensions-row">
      <label className="design-scale-dimension-field" aria-label="Width"><span>W</span><InspectorScaleField store={store} field="width" /></label>
      <label className="design-scale-dimension-field" aria-label="Height"><span>H</span><InspectorScaleField store={store} field="height" /></label>
      <span aria-hidden="true" />
    </fieldset>
    <div className="design-scale-controls-row"><div className="design-scale-factor-group" role="group" aria-label="Scale">
      <span className="design-scale-factor-shell"><InspectorScaleIcon name="scale" /><InspectorScaleField store={store} field="factor" openMenu={open} /></span>
      <button ref={trigger} className="design-scale-factor-menu" type="button" aria-label="Scale options" aria-haspopup="menu" aria-expanded={!!state.menu}
        data-design-menu-trigger="scale-tool-factor" onKeyDown={event => { isolateInspectorButtonKey(event);
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault();event.stopPropagation();open(); } }}
        onClick={event => { event.stopPropagation();open(); }}><InspectorScaleIcon name="caret" /></button>
    </div><fieldset className="design-scale-anchor-grid" aria-label="Scale anchor">
      {snapshot.anchors.map(anchor => <InspectorScaleAnchor key={anchor.id} {...anchor} token={token} tooltipEpoch={state.tooltipEpoch} checked={snapshot.anchorIndex === anchor.id}
        choose={element => store.getState().command(token, { kind: 'anchor', index: anchor.id }, element)} />)}
    </fieldset></div>
    <InspectorScaleMenu store={store} trigger={trigger} />
  </section>;
}
