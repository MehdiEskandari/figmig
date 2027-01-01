import type { PageSnapshot } from '../../features/inspector-page/types';
import { InspectorPaintIcon } from '../atoms/InspectorPaintSwatch';
import { isolateInspectorButtonKey } from '../../features/inspector-frame/policy';

export function InspectorPageBackground({ snapshot, open, toggle }: { snapshot: PageSnapshot; open(anchor: HTMLElement): void; toggle(): void }) {
  const visibility = snapshot.backgroundVisible ? 'Hide page background' : 'Show page background';
  return <div className="design-page-color-row">
    <button className={`design-fill-value-button${snapshot.backgroundOpen ? ' is-active' : ''}`} type="button"
      data-design-paint-editor-open="true" data-design-collection="pageBackground" data-design-index="0"
      aria-haspopup="dialog" aria-expanded={snapshot.backgroundOpen} title="Edit page background" aria-label="Edit page background" disabled={!snapshot.editable}
      onKeyDown={isolateInspectorButtonKey} onClick={event => { event.stopPropagation();open(event.currentTarget); }}>
      <span className="design-fill-swatch" style={{ background: snapshot.background }} />
      <span className="design-fill-value-hex">{snapshot.hex}</span>
      <span className="design-fill-value-separator" aria-hidden="true" />
      <span className="design-fill-value-opacity">{snapshot.opacity}</span><span className="design-fill-value-percent">%</span>
    </button>
    <button className={`design-icon-button design-icon-button--ghost${snapshot.backgroundVisible ? '' : ' is-off'}`} type="button"
      title={visibility} aria-label={visibility} data-design-page-background-visibility="true" disabled={!snapshot.editable}
      onKeyDown={isolateInspectorButtonKey} onClick={event => { event.stopPropagation();toggle(); }}><InspectorPaintIcon name={snapshot.backgroundVisible ? 'paintEye' : 'paintEyeDisabled'} /></button>
  </div>;
}
