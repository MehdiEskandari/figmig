import {InspectorFrame} from './InspectorFrame';
import {memo, useLayoutEffect, useRef} from 'react';
import {useStore} from 'zustand';
import {inspectorFrameStore} from '../../features/inspector-frame/store';
import {
  InspectorFrameHistorySlot,
  InspectorFrameMetadata,
  InspectorFrameToolbar,
  InspectorFrameZoomSlot,
} from '../molecules/InspectorFrameChrome';

const InspectorSectionParking = memo(function InspectorSectionParking() {
  return <div id="editor-inspector-section-parking" hidden inert>
    <div id="editor-inspector-selection-header-root" style={{display:'contents'}}/>
    <div id="editor-inspector-mask-root" style={{display:'contents'}}/>
    <div id="editor-inspector-components-root" style={{display:'contents'}}/>
    <div id="editor-inspector-position-root" style={{display:'contents'}}/>
    <div id="editor-inspector-typography-root" style={{display:'contents'}}/>
    <div id="editor-text-style-editor-root" style={{display:'contents'}}/>
    <div id="editor-color-style-editor-root" style={{display:'contents'}}/>
    <div id="editor-variables-manager-root" style={{display:'contents'}}/>
    <div id="editor-variable-definition-editor-root" style={{display:'contents'}}/>
    <div id="editor-variable-binding-creation-root" style={{display:'contents'}}/>
    <div id="editor-inspector-layout-root" style={{display:'contents'}}/>
    <div id="editor-inspector-appearance-root" style={{display:'contents'}}/>
    <div id="editor-inspector-fill-root" style={{display:'contents'}}/>
    <div id="editor-inspector-selection-colors-root" style={{display:'contents'}}/>
    <div id="editor-inspector-stroke-root" style={{display:'contents'}}/>
    <div id="editor-inspector-pencil-root" style={{display:'contents'}}/>
    <div id="editor-inspector-page-root" style={{display:'contents'}}/>
    <div id="editor-inspector-prototype-root" style={{display:'contents'}}/>
    <div id="editor-inspector-motion-root" style={{display:'contents'}}/>
    <div id="editor-inspector-dev-mode-root" style={{display:'contents'}}/>
    <div id="editor-inspector-frame-presets-root" style={{display:'contents'}}/>
    <div id="editor-inspector-scale-root" style={{display:'contents'}}/>
    <div id="editor-inspector-frame-dimensions-root" style={{display:'contents'}}/>
    <div id="editor-inspector-export-root" style={{display:'contents'}}/>
    <div id="editor-inspector-guides-root" style={{display:'contents'}}/>
    <div id="editor-inspector-effects-root" style={{display:'contents'}}/>
    <div id="editor-inspector-page-agents-root" style={{display:'contents'}}/>
  </div>;
});

/** Mount synchronously before collecting native elements or mounting child roots. */
export function EditorInspectorFrame() {
  return <InspectorFrame
    toolbar={<InspectorFrameToolbar/>}
    zoom={<InspectorFrameZoomSlot/>}
    metadata={<InspectorFrameMetadata/>}
    history={<InspectorFrameHistorySlot/>}
    sections={<InspectorSectionParking/>}
  />;
}

/** The player shares the route and Comments island, with no Editor frame roots. */
export function PrototypeCommentsShell() {
  const open = useStore(inspectorFrameStore, value => value.ui.tab === 'comments');
  const scroll = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    scroll.current?.closest('.inspector')?.classList.toggle('inspector--comments-mode', open);
  }, [open]);
  return <div ref={scroll} className="inspector-scroll">
    <div className="viewer-comments-shell" id="viewer-comments-shell" hidden={!open}/>
  </div>;
}
