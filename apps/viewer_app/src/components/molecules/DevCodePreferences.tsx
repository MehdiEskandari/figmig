import type {DevModeUiProps,DevLanguage,DevUnit} from '../../features/dev-mode/types';
export function DevCodePreferences({snapshot,actions}:Pick<DevModeUiProps,'snapshot'|'actions'>){
  const inspector=snapshot.inspector;
  return <div className="dev-mode-code-toolbar"><div className="dev-mode-view-toggle" role="tablist" aria-label="Code display">
    <button type="button" role="tab" aria-selected={inspector.view==='list'} className={inspector.view==='list'?'is-active':''} data-dev-code-view="list" onClick={event=>{event.stopPropagation();actions.changeUi({view:'list'});}}>List</button>
    <button type="button" role="tab" aria-selected={inspector.view==='code'} className={inspector.view==='code'?'is-active':''} data-dev-code-view="code" onClick={event=>{event.stopPropagation();actions.changeUi({view:'code'});}}>Code</button>
  </div><div className="dev-mode-code-preferences">
    <label className="dev-mode-language"><span>Language</span><select data-dev-language="true" aria-label="Code language" value={inspector.language} onChange={event=>actions.changeUi({language:event.currentTarget.value as DevLanguage})}>{inspector.languages.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
    <label className="dev-mode-unit"><span>Unit</span><select data-dev-unit="true" aria-label="Code unit" value={inspector.unit} onChange={event=>actions.changeUi({unit:event.currentTarget.value as DevUnit})}>{inspector.units.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
  </div></div>;
}
