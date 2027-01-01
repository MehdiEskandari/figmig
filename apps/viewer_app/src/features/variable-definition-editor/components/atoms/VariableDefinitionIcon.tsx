import { InspectorGuideIcon } from '../../../../components/atoms/InspectorGuideIcon';

/** Preserve the active native icon contract, including its empty lookups. */
export function VariableDefinitionIcon({name}:{name:'variableColor'|'variableNumber'|'checkboxMixed'|'typeVariableStyle'}) {
  if(name==='variableNumber')return <InspectorGuideIcon name="variableNumber"/>;
  if(name!=='typeVariableStyle')return null;
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d="M8 7h8a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1M6 8a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2zm3.5 1a.5.5 0 0 0-.5.5v1a.5.5 0 0 0 1 0V10h1.5v4H11a.5.5 0 0 0 0 1h2a.5.5 0 0 0 0-1h-.5v-4H14v.5a.5.5 0 0 0 1 0v-1a.5.5 0 0 0-.5-.5z" clipRule="evenodd"/></svg>;
}
