import {memo,useLayoutEffect,useRef,type ReactNode} from 'react';
import {useStore} from 'zustand';
import {inspectorFrameStore as store} from '../../features/inspector-frame/store';
import {InspectorResizeHandle} from '../atoms/InspectorResizeHandle';
import {InspectorFrameTabs} from '../molecules/InspectorFrameTabs';
/** The native core owns only this empty child until each section is migrated. */
const NativeInspectorSections=memo(function NativeInspectorSections({hidden}:{hidden:boolean}) {
 return <div className="inspector-body" id="inspector-body" hidden={hidden}/>;
});
export interface InspectorFrameSlots {
 /** Existing Profile/Present/Sharing chrome; stable component/host identities. */
 toolbar:ReactNode;
 /** Existing Zoom root, with its same-node responsive host relocation. */
 zoom:ReactNode;
 /** Native proxy metadata until its readers/writers are explicitly retired. */
 metadata?:ReactNode;
 /** React Comments feature contents; this frame owns only the outer shell. */
 comments?:ReactNode;
 /** Existing Version History root; independently owns its view and dialogs. */
 history:ReactNode;
 /** Future migrated sections must be siblings of the native writer. */
 sections?:ReactNode;
}
/** Mount only in the Editor's stable aside. This composition never accepts HTML. */
export function InspectorFrame({toolbar,zoom,metadata,comments,history,sections}:InspectorFrameSlots) {
 const frame=useStore(store,value=>value.frame),normalHidden=!frame||frame.historyOpen,commentsOpen=frame?.route==='comments',head=useRef<HTMLDivElement>(null);
 useLayoutEffect(()=>{
  const aside=head.current?.closest('.inspector');if(!aside)return;
  const flags={'inspector--comments-mode':frame?.route==='comments','inspector--motion-mode':frame?.route==='motion','inspector--dev-mode':frame?.route==='dev-inspect'||frame?.route==='dev-plugins','inspector--version-history':!!frame?.historyOpen,'inspector--minimized-expanded':!!frame?.minimized&&frame.expanded,'inspector--minimized-compact-selected':!!frame?.minimized&&frame.compactSelection};
  for(const [name,enabled] of Object.entries(flags))aside.classList.toggle(name,enabled);
 },[frame]);
 return <><InspectorResizeHandle/>
  <div ref={head} className="inspector-head">{toolbar}<div className="inspector-tabs-row" hidden={normalHidden}><InspectorFrameTabs/>{zoom}</div>{metadata}</div>
  <div className="inspector-scroll" hidden={normalHidden} onScroll={()=>store.getState().scrolled()}>
   <NativeInspectorSections hidden={!frame||commentsOpen}/><div id="editor-inspector-sections-root" style={{display:!frame||commentsOpen?'none':'contents'}} hidden={!frame||commentsOpen}>{sections}</div>
   <div className="viewer-comments-shell" id="viewer-comments-shell" hidden={!frame||!commentsOpen}>{comments}</div>
  </div>{history}</>;
}
