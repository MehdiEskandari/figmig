import {VariableDefinitionIcon} from '../../../variable-definition-editor/components/atoms/VariableDefinitionIcon';
import type {VariablesManagerCell} from '../../store';

export function VariablesManagerValue({value}:{value:VariablesManagerCell}) {
  if(value.kind==='alias')return <span className="design-variables-alias-chip" title={`Alias: ${value.text}`}>
    <span className={`design-variables-alias-token${value.color?' design-variables-alias-token--color':''}`} style={value.color?{background:value.color}:undefined}>
      {!value.color&&<VariableDefinitionIcon name={value.icon}/>}</span><span>{value.text}</span></span>;
  if(value.kind==='color')return <span className="design-variables-color-value" title={value.text}>
    <span className="design-variables-value-swatch" style={{background:value.color}}/><span>{value.text}</span></span>;
  return <span className="design-variables-row-value" title={value.text}>{value.text}</span>;
}
