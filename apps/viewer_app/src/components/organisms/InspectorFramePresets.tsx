import { useStore, type StoreApi } from 'zustand';
import type { FramePresetState } from '../../features/inspector-frame-presets/store';
import { InspectorFramePresetIcon } from '../atoms/InspectorFramePresetIcon';
import { InspectorFramePresetRow } from '../molecules/InspectorFramePresetRow';
import { InspectorFramePresetBanner } from '../molecules/InspectorFramePresetBanner';
import { isolateInspectorButtonKey } from '../../features/inspector-frame/policy';

export function InspectorFramePresets({ store }: { store: StoreApi<FramePresetState> }) {
  const state = useStore(store, value => value), { token, snapshot } = state;
  if (!token || !snapshot) return null;
  return <div className="frame-preset-browser" data-inspector-frame-presets-root="true"
    onKeyDown={event => { if (!event.metaKey && !event.ctrlKey && !event.altKey && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) event.stopPropagation(); }}>
    <div className="frame-preset-panel-title-row"><div className="frame-preset-panel-title">Frame</div></div>
    {snapshot.groups.map(group => {
      const expanded = state.expanded === group.id;
      return <section className="frame-preset-group" key={group.id}><h3 className="frame-preset-group-heading">
        <button className="frame-preset-group-toggle" type="button" aria-expanded={expanded} data-frame-preset-toggle={group.id}
          onKeyDown={isolateInspectorButtonKey} onClick={event => { event.stopPropagation(); store.getState().toggle(token, group.id); }}>
          <span className="frame-preset-group-toggle-inner"><span className="frame-preset-group-caret" aria-hidden="true"><InspectorFramePresetIcon name="caret" /></span>
            <span className="frame-preset-group-label">{group.title}</span></span>
        </button></h3>
        {expanded && <div className="frame-preset-group-body"><ol className="frame-preset-list" role="list">
          {group.items.map(item => <InspectorFramePresetRow key={item.key} item={item} editable={snapshot.editable}
            insert={anchor => store.getState().command(token, { kind: 'insert', key: item.key }, anchor)} />)}
          {!state.dismissed && <InspectorFramePresetBanner group={group} dismiss={() => store.getState().dismiss(token)}
            companion={anchor => store.getState().command(token, { kind: 'companion', groupId: group.id }, anchor)} />}
        </ol></div>}
      </section>;
    })}
  </div>;
}
