import type { FramePreset } from '../../features/inspector-frame-presets/types';
import { isolateInspectorButtonKey } from '../../features/inspector-frame/policy';

export function InspectorFramePresetRow({ item, editable, insert }: {
  item: FramePreset; editable: boolean; insert(anchor: HTMLElement): void;
}) {
  return <li className="frame-preset-list-item"><button className="frame-preset-row" type="button"
    disabled={!editable} data-frame-preset-create={item.key} onKeyDown={isolateInspectorButtonKey}
    onClick={event => { event.stopPropagation(); insert(event.currentTarget); }}>
    <span className="frame-preset-row-name">{item.label}</span>
    <span className="frame-preset-row-size">{item.width}<span aria-hidden="true">{'\u200a×\u200a'}</span>{item.height}</span>
  </button></li>;
}
