import type {CSSProperties} from 'react';
import type {InlinePreviewUiProps} from '../../features/prototype-player/types';
import {PlayerActionButton} from '../atoms/PlayerActionButton';
import {PlayerIcon} from '../atoms/PlayerIcon';

/** The iframe is an unkeyed fixed child. Harmless frame, geometry and version
 * publications retain its DOM/Window identity; native opening/retry owns src. */
export function PrototypeInlinePreview({snapshot:s,ui,actions,pending}:InlinePreviewUiProps){
  const g=s.geometry,style:CSSProperties&Record<string,string|number|undefined>={};
  if(g){style['--prototype-inline-preview-device-width']=`${g.dialogWidth}px`;style['--prototype-inline-preview-device-height']=`${g.dialogHeight}px`;
    if(g.mode==='preset'&&g.sourceImageRect&&g.contentRect){
      style['--prototype-inline-preview-frame-x']=`${g.sourceImageRect.x}px`;style['--prototype-inline-preview-frame-y']=`${g.sourceImageRect.y}px`;
      style['--prototype-inline-preview-frame-width']=`${g.sourceImageRect.width}px`;style['--prototype-inline-preview-frame-height']=`${g.sourceImageRect.height}px`;
      style['--prototype-inline-preview-content-x']=`${g.contentRect.x}px`;style['--prototype-inline-preview-content-y']=`${g.contentRect.y}px`;
      style['--prototype-inline-preview-content-width']=`${g.contentRect.width}px`;style['--prototype-inline-preview-content-height']=`${g.contentRect.height}px`;
    }
  }
  if(ui.left!==null)style.left=ui.left;if(ui.top!==null)style.top=ui.top;
  if(ui.width!==null)style.width=ui.width;if(ui.height!==null)style.height=ui.height;
  const disabled=pending||!s.available||!s.open,ready=s.load.phase==='ready';
  // Native Preview keeps these buttons in its Tab loop while an unavailable
  // action is denied by the captured command, not by removing the focus target.
  const navigationDisabled=!s.available||!s.open;
  const framed=g?.mode==='preset'&&!!g.sourceImageRect&&!!g.contentRect&&!!g.frameHref;
  return <section className={`prototype-inline-preview${ui.dragging?' is-dragging':''}`} id="prototype-inline-preview" role="dialog" aria-label={s.open?`Preview ${s.name}`:'Prototype preview'} aria-modal="false"
    hidden={!s.open} data-prototype-inline-preview-react="true" data-prototype-flow-node-id={s.open?s.nodeId:undefined}
    data-prototype-preview-load-state={s.load.phase} data-prototype-device-preview-mode={g?.mode} style={style}
    data-prototype-inline-preview-dragging={ui.dragging?'true':undefined} data-prototype-inline-preview-resizing={ui.resizing?'true':undefined}>
    <header className="prototype-inline-preview__toolbar" id="prototype-inline-preview-toolbar" role="toolbar" aria-label="Prototype preview controls" data-prototype-inline-preview-drag-handle="true">
      <PlayerActionButton id="prototype-inline-preview-previous" aria-label="Previous frame" actions={actions} version={s.version} command={{kind:'previous'}} disabled={navigationDisabled} aria-disabled={disabled||!s.controls.previous||!s.navigation.previousEnabled}><PlayerIcon name="inline-previous"/></PlayerActionButton>
      <PlayerActionButton id="prototype-inline-preview-next" aria-label="Next frame" actions={actions} version={s.version} command={{kind:'next'}} disabled={navigationDisabled} aria-disabled={disabled||!s.controls.next||!s.navigation.nextEnabled}><PlayerIcon name="inline-next"/></PlayerActionButton>
      <span className="prototype-inline-preview__spacer"/>
      <PlayerActionButton id="prototype-inline-preview-restart" aria-label={s.load.phase==='error'?'Retry loading prototype':'Restart prototype'} actions={actions} version={s.version}
        command={{kind:ready?'restart':'retry'}} disabled={disabled||!(ready?s.controls.restart:s.controls.retry)}><PlayerIcon name="inline-restart"/></PlayerActionButton>
      <PlayerActionButton id="prototype-inline-preview-present" aria-label="Open in presentation view" actions={actions} version={s.version} command={{kind:'present'}} disabled={disabled||!s.controls.present}><PlayerIcon name="inline-present"/></PlayerActionButton>
      <PlayerActionButton id="prototype-inline-preview-close" aria-label="Close" data-prototype-inline-preview-drag-exclude="true" actions={actions} version={s.version} command={{kind:'close'}} disabled={!s.open||!s.available||!s.controls.close}><PlayerIcon name="inline-close"/></PlayerActionButton>
    </header>
    <iframe id="prototype-inline-preview-frame" title="Inline Preview" allow="autoplay; fullscreen" referrerPolicy="same-origin" aria-busy={s.load.phase==='loading'} src={s.open?s.previewHref:undefined}/>
    <img className="prototype-inline-preview__device-frame" id="prototype-inline-preview-device-frame" alt="" aria-hidden="true" hidden={!framed}
      src={framed?g.frameHref:undefined} data-prototype-device-preset={framed?g.presetId:undefined} data-prototype-device-style={framed?g.styleName:undefined} style={framed?{transform:g.frameTransform}:undefined}/>
    <div className="prototype-inline-preview__status" id="prototype-inline-preview-status" role={s.load.phase==='error'?'alert':'status'} aria-live="polite" hidden={!s.open||s.load.phase==='ready'||s.load.phase==='idle'}>
      <PlayerIcon name="loading"/><span id="prototype-inline-preview-status-message">{s.load.message}</span>
    </div>
  </section>;
}
