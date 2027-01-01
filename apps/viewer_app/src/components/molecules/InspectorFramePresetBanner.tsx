import type { FramePresetGroup } from '../../features/inspector-frame-presets/types';
import { InspectorFramePresetIcon } from '../atoms/InspectorFramePresetIcon';
import { isolateInspectorButtonKey } from '../../features/inspector-frame/policy';

export function InspectorFramePresetBanner({ group, dismiss, companion }: {
  group: FramePresetGroup; dismiss(): void; companion(anchor: HTMLElement): void;
}) {
  const banner = group.banner; if (!banner) return null;
  return <li className="frame-preset-banner-item" role="presentation"><div className="frame-preset-banner">
    <div className="frame-preset-banner-icon"><InspectorFramePresetIcon name={banner.icon} /></div>
    <div className="frame-preset-banner-content"><div className="frame-preset-banner-message" role="status" aria-relevant="all">
      <span className="frame-preset-banner-title">{banner.title}</span><span>{banner.message}</span>
    </div><button className="frame-preset-banner-cta" type="button" data-frame-preset-banner-cta={group.id}
      onKeyDown={isolateInspectorButtonKey} onClick={event => { event.stopPropagation(); companion(event.currentTarget); }}>{banner.cta}</button></div>
    <button className="frame-preset-banner-dismiss" type="button" aria-label="Dismiss" data-frame-preset-banner-dismiss={group.id}
      onKeyDown={isolateInspectorButtonKey} onClick={event => { event.stopPropagation(); dismiss(); }}><InspectorFramePresetIcon name="dismiss" /></button>
  </div></li>;
}
