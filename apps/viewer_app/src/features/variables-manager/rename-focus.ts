import {variablesManagerStore} from './store';

/** Restore a real retained carrier only for this completed UI receipt. */
export function finishVariablesManagerRename(keepInvalid=false) {
  const before=variablesManagerStore.getState().rename;
  const accepted=variablesManagerStore.getState().finishRename(keepInvalid),scope=variablesManagerStore.getState().scope;
  if(accepted&&before&&scope?.available)window.requestAnimationFrame(()=>{
    const current=variablesManagerStore.getState();
    if(!current.scope?.available||current.scope.token!==scope.token||current.scope.revision!==scope.revision||current.rename)return;
    const selector=before.kind==='collection'?`[data-design-variable-collection="${CSS.escape(before.id)}"]`:`[data-design-variables-mode-header="${CSS.escape(before.id)}"]`;
    document.querySelector<HTMLElement>(`[data-variables-manager-owner="react"] ${selector}`)?.focus({preventScroll:true});
  });return accepted;
}
