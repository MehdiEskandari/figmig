import {PaintEditorIcon} from '../../../paint-editor/components/atoms/PaintEditorIcon';
import type {BindingCreationView} from '../../store';

export function BindingCreationCollection({view,id,open,index,editable,toggle,choose}:{view:BindingCreationView;id:string;open:boolean;index:number;editable:boolean;
  toggle:()=>void;choose:(id:string)=>void}) {
  return <div className="design-variable-binding-create-row"><span>Collection</span><div className="design-variable-binding-create-control" role="group" aria-label="Collection">
      <button type="button" role="combobox" aria-label="Collection" aria-haspopup="listbox" aria-expanded={open} disabled={!editable}
        data-variable-binding-create-collection-toggle="true" onClick={toggle}><span>{view.collections.find(item=>item.id===id)?.label||'Choose collection'}</span><PaintEditorIcon name="caretDown"/></button>
    </div></div>;
}
export function BindingCreationCollectionMenu({view,id,index,choose}:{view:BindingCreationView;id:string;index:number;choose:(id:string)=>void}) {
  return <div className="design-style-variable-create-collection-menu" role="listbox" aria-label="Collection options">
      {view.collections.map((item,position)=><button key={item.id} type="button" role="option" aria-selected={item.id===id} tabIndex={position===index?0:-1}
        data-variable-binding-create-collection={item.id} onClick={()=>choose(item.id)}>
        <span className={`design-style-variable-create-check${item.id===id?' is-visible':''}`}><PaintEditorIcon name="checkSmall"/></span><span>{item.label}</span>
      </button>)}
    </div>;
}
