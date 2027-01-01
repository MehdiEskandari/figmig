import type { KeyboardEvent } from 'react';
import type { PaintEditorSnapshot } from '../../presentation-types';
import type { PaintEditorPosition } from '../types';
import { PaintButton } from '../atoms/PaintEditorControls';
import { PaintEditorIcon } from '../atoms/PaintEditorIcon';

export interface ShaderGalleryCallbacks {
  query(value: string): void;
  preset(id: string): void;
  action(kind: 'create' | 'agents' | 'upgrade'): void;
  close(): void;
  key(event: KeyboardEvent<HTMLElement>): boolean;
}
/** Shared presentation only. Each entrance keeps its own captured native
 * command authority; an Effect preset must never become a CUSTOM paint. */
export function ShaderGallery({ shader, interactive, effect, position, callbacks }: {
  shader: PaintEditorSnapshot['shader']; interactive: boolean; effect: boolean;
  position: PaintEditorPosition; callbacks: ShaderGalleryCallbacks;
}) {
  if (!shader.open) return null;
  return <section className={`design-shader-fill-picker${effect ? ' design-shader-effect-picker' : ''}`}
    style={{ left: position.left, top: position.top, maxHeight: position.availableHeight }} role="dialog" aria-label={shader.title}
    data-paint-editor-renderer-supported={shader.rendererSupported}
    onKeyDown={event => { event.stopPropagation();if (!event.nativeEvent.isComposing && callbacks.key(event)) event.preventDefault(); }}>
    <header className="design-shader-fill-head"><h2>{shader.title}</h2><strong>Beta</strong><span className="design-shader-fill-head-spacer" />
      <PaintButton aria-label="Create with agents" enabled={interactive} data-paint-editor-capability={shader.agentsAction} onClick={() => callbacks.action('agents')} />
      <PaintButton aria-label="Close" icon="close" onClick={callbacks.close} />
    </header>
    <label className="design-shader-fill-search"><span aria-hidden="true"><PaintEditorIcon name="search" /></span>
      <input type="text" role="searchbox" aria-label="Search" value={shader.query} placeholder="Search" autoComplete="off" spellCheck={false} readOnly={!interactive}
        onChange={event => { if (interactive) callbacks.query(event.currentTarget.value); }}
        onKeyDown={event => { event.stopPropagation();if (!event.nativeEvent.isComposing && ['Escape', 'Tab'].includes(event.key) && callbacks.key(event)) event.preventDefault(); }} />
    </label>
    <div className="design-shader-fill-scroll"><h3>Created by you</h3>
      {shader.createVisible && <div className="design-shader-fill-grid design-shader-fill-grid--created">
        <PaintButton className="design-shader-fill-tile is-create" enabled={interactive} data-paint-editor-capability={shader.createAction} onClick={() => callbacks.action('create')}>
          <span className="design-shader-fill-preview"><span><PaintEditorIcon name="plus" /></span></span><span className="design-shader-fill-name">Create new <strong>AI</strong></span>
        </PaintButton>
      </div>}
      <div className="design-shader-fill-grid design-shader-fill-grid--presets">{shader.presets.map(preset =>
        <PaintButton key={preset.id} className="design-shader-fill-tile" enabled={preset.enabled} onClick={() => callbacks.preset(preset.id)}>
          <span className="design-shader-fill-preview" style={{ background: preset.preview, backgroundSize: preset.previewSize || undefined }} /><span className="design-shader-fill-name">{preset.name}</span>
        </PaintButton>)}</div>
      {shader.emptyText && <div className="design-shader-fill-empty">{shader.emptyText}</div>}
    </div>
  </section>;
}
export function ShaderUpgrade({ open, interactive, callbacks }: { open: boolean; interactive: boolean; callbacks: ShaderGalleryCallbacks }) {
  if (!open) return null;
  return <section className="design-shader-upgrade-overlay" role="dialog" aria-label="Figmig shader presets"
    onKeyDown={event => { event.stopPropagation();if (!event.nativeEvent.isComposing && callbacks.key(event)) event.preventDefault(); }}>
    <div className="design-shader-upgrade-card"><PaintButton className="design-shader-upgrade-close" aria-label="Close" icon="close" onClick={callbacks.close} />
      <img src="/favicon.svg" alt="Figmig" draggable={false} />
      <div className="design-shader-upgrade-copy"><h1>Shader presets in Figmig</h1><p>Choose a preset from the gallery to style your selection. This version of Figmig cannot create custom shaders.</p></div>
      <div className="design-shader-upgrade-actions"><PaintButton enabled={interactive} onClick={() => callbacks.action('upgrade')}>How to apply a preset</PaintButton><a href="/design/assets/help.html#agents" target="_blank" rel="noreferrer">Learn more</a><p>Your current selection stays unchanged.</p></div>
    </div>
  </section>;
}
