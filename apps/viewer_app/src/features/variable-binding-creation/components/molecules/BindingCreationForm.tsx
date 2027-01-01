import type {BindingCreationState} from '../../store';
import {BindingCreationField} from '../atoms/BindingCreationField';
import {BindingCreationCollection,BindingCreationCollectionMenu} from './BindingCreationCollection';
import {PaintEditorIcon} from '../../../paint-editor/components/atoms/PaintEditorIcon';

export function BindingCreationForm({state,draft,toggle,choose,create,close}:{state:Pick<BindingCreationState,'scope'|'view'|'name'|'value'|'collectionId'|'menuOpen'|'activeIndex'|'error'|'composing'>;
  draft:(field:'name'|'value',value:string,composing:boolean)=>void;toggle:()=>void;choose:(id:string)=>void;create:()=>void;close:()=>void}) {
  if(!state.view||!state.scope?.available)return null;
  const view=state.view,editable=state.scope.editable,invalidName=state.error==='invalid-name'||state.error==='duplicate-name';
  return <section className="design-style-variable-create-dialog is-variable design-variable-binding-create-dialog" style={{...view.position,pointerEvents:'auto'}} role="dialog" aria-label="Variable" data-design-menu-popover="variable-binding-create">
    <div className="design-variable-binding-create-surface"><div className="design-style-variable-create-head"><h2 className="design-variable-binding-create-title">Variable</h2></div>
      <div className="design-style-variable-create-variable-form"><div className="design-style-variable-create-variable-rows">
        <BindingCreationCollection view={view} id={state.collectionId} open={state.menuOpen} index={state.activeIndex} editable={editable} toggle={toggle} choose={choose}/>
        <BindingCreationField field="name" value={state.name} editable={editable} invalid={invalidName} change={draft}/>
        <BindingCreationField field="value" value={state.value} editable={editable} invalid={false} change={draft}/>
      </div>{state.menuOpen&&<BindingCreationCollectionMenu view={view} id={state.collectionId} index={state.activeIndex} choose={choose}/>}
      <div className="design-style-variable-create-footer"><button type="button" data-tooltip="Invalid variable name" data-tooltip-type={!state.name.trim()?'text':undefined}
        aria-disabled={!state.name.trim()||undefined} disabled={!editable||!state.name.trim()||!!state.composing} data-variable-binding-create-submit="true" onClick={create}>Create variable</button></div>
      <div className="design-variable-binding-create-validation-tooltip" aria-hidden="true">Invalid variable name</div></div>
      <button className="design-style-variable-create-close" type="button" aria-label="Close" data-variable-binding-create-close="true" onClick={close}><PaintEditorIcon name="close"/></button>
    </div>
  </section>;
}
