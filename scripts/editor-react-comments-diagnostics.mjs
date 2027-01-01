/** Passive DOM observation inside the explicitly marked private fixture only.
 * Never replace a product bridge or inject a store command. */
export function installCommentsDiagnostics({sessionKey,marker,manifestPath}) {
 const url=new URL(location.href);
 if(url.protocol!=='http:'||!['127.0.0.1','localhost','[::1]'].includes(url.hostname)||url.pathname!=='/design/'||url.searchParams.get('audit')!=='1'||url.searchParams.get('manifest')!==manifestPath||sessionStorage.getItem(sessionKey)!==marker)return;
 const values=window.__editorCommentsDiagnostics=[];
 for(const type of ['pointerdown','pointerup','click'])document.addEventListener(type,event=>{
  const item=event.target.closest?.('[data-vc-notification],[data-vc-menu-trigger],[data-comments-menu-key]');
  if(!item)return;
  values.push({type,notification:item.dataset.vcNotification,menu:item.dataset.vcMenuTrigger||item.dataset.commentsMenuKey,connected:item.isConnected});
  if(values.length>80)values.shift();
 },true);
}
