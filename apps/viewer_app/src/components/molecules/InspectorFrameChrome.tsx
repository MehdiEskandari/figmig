import {memo} from 'react';

/** Permanent islands for the already migrated header features. */
export const InspectorFrameToolbar = memo(function InspectorFrameToolbar() {
  return <div className="inspector-toolbar">
    <div className="inspector-profile-menu-anchor" id="editor-profile-menu-root"/>
    <div className="inspector-toolbar-actions">
      <div className="inspector-toolbar-zoom-slot" id="inspector-toolbar-zoom-slot"/>
      <div className="inspector-present-menu-anchor" id="editor-prototype-launch-root"/>
      <button className="inspector-share-button" id="inspector-share-trigger" type="button"
        aria-haspopup="dialog" aria-expanded="false" aria-controls="share-modal-root">Share</button>
    </div>
  </div>;
});

/** Minimized chrome moves this same Zoom host between its permanent slots. */
export const InspectorFrameZoomSlot = memo(function InspectorFrameZoomSlot() {
  return <div className="inspector-zoom-slot--tabs" id="inspector-zoom-tabs-slot">
    <div className="inspector-zoom-menu-anchor" id="editor-view-options-root"/>
  </div>;
});

/** Native section metadata remains unmanaged until its section cutover. */
export const InspectorFrameMetadata = memo(function InspectorFrameMetadata() {
  return <div className="inspector-state-proxy" hidden>
    <div className="inspector-page-title" id="page-title"/>
    <div className="inspector-page-meta" id="page-meta"/>
    <span className="layer-icon inspector-selection-icon" id="inspector-selection-icon" aria-hidden="true"/>
    <div className="inspector-selection-name" id="inspector-selection-name"/>
    <div className="inspector-selection-meta" id="inspector-selection-meta"/>
    <div className="inspector-note" id="font-meta"/>
  </div>;
});

export const InspectorFrameHistorySlot = memo(function InspectorFrameHistorySlot() {
  return <div id="editor-version-history-root" style={{display:'contents'}}/>;
});
