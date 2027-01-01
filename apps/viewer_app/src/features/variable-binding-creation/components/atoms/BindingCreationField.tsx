export function BindingCreationField({field,value,editable,invalid,change}:{field:'name'|'value';value:string;editable:boolean;invalid:boolean;
  change:(field:'name'|'value',value:string,composing:boolean)=>void}) {
  const label=field==='name'?'Name':'Value';
  return <div className="design-variable-binding-create-row"><span>{label}</span><div className="design-variable-binding-create-control" role="group" aria-label={label}>
    <input type="text" aria-label={label} aria-invalid={invalid||undefined} value={value} disabled={!editable} autoComplete="off" spellCheck={false}
      {...{[`data-variable-binding-create-${field}`]:'true'}}
      onChange={event=>change(field,event.currentTarget.value,(event.nativeEvent as InputEvent).isComposing===true)}
      onCompositionStart={event=>change(field,event.currentTarget.value,true)} onCompositionEnd={event=>change(field,event.currentTarget.value,false)}/>
  </div></div>;
}
