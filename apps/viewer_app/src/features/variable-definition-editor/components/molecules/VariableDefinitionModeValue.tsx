import { PaintEditorIcon } from '../../../paint-editor/components/atoms/PaintEditorIcon';
import type { VariableDefinitionCommand, VariableDefinitionEdit, VariableDefinitionMode } from '../../store';
import { VariableDefinitionField, type VariableFieldCallbacks } from '../atoms/VariableDefinitionField';
import { VariableDefinitionIcon } from '../atoms/VariableDefinitionIcon';

export function VariableDefinitionModeValue({variableId,mode,aliasOpen,edit,callbacks,command,toggleAlias}:{
  variableId:string;mode:VariableDefinitionMode;aliasOpen:boolean;edit:VariableDefinitionEdit|null;callbacks:VariableFieldCallbacks;
  command(command:VariableDefinitionCommand):void;toggleAlias(modeId:string):void;
}) {
  const attributes={'data-design-variable-editor-value':variableId,'data-design-variable-editor-mode-id':mode.id,'data-design-variable-editor-value-kind':mode.kind};
  const input=<VariableDefinitionField control={{kind:'value',modeId:mode.id}} value={mode.value} label={`${mode.name} value`}
    className="design-variable-editor-mode-input" editable={mode.editable} edit={edit} callbacks={callbacks} attributes={attributes}/>;
  return <div className={`design-variable-editor-value-shell${mode.alias?' is-alias':''}`}>
    {mode.alias?<span className="design-variables-alias-chip" title={`Alias: ${mode.alias.label}`}>
      <span className={`design-variables-alias-token${mode.alias.color?' design-variables-alias-token--color':''}`} style={mode.alias.color?{background:mode.alias.color}:undefined}>
        {!mode.alias.color&&<VariableDefinitionIcon name={mode.alias.icon}/>}</span><span>{mode.alias.label}</span></span>:
      mode.kind==='boolean'?<label className="design-variable-editor-boolean-value"><input type="checkbox" {...attributes} disabled={!mode.editable}
        checked={mode.value==='true'} aria-label={`${mode.name} value`} onChange={event=>{if(callbacks.current())command({kind:'boolean',modeId:mode.id,value:event.currentTarget.checked});}}/>
        <span>{mode.value==='true'?'True':'False'}</span></label>:
      mode.kind==='color'?<span className="design-variable-editor-color-value"><i style={{background:mode.value}}/>{input}</span>:input}
    {mode.id&&<button className="design-variable-editor-alias-trigger" type="button" aria-label={`Choose variable alias for ${mode.name}`} aria-haspopup="listbox"
      aria-expanded={aliasOpen} disabled={!mode.editable} data-design-variable-editor-alias-open={variableId} data-design-variable-editor-mode-id={mode.id}
      onClick={()=>{if(callbacks.current())toggleAlias(mode.id);}}><PaintEditorIcon name="caretDown"/></button>}
  </div>;
}
