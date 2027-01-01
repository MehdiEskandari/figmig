import { useLayoutEffect, useRef, type KeyboardEvent, type Ref } from 'react';
import type { PrototypeFlow, PrototypeMenu, PrototypeStartingPoint } from '../../features/inspector-prototype/types';
import { InspectorPrototypeIcon } from '../atoms/InspectorPrototypeIcon';
import { InspectorPrototypeOptionMenu } from './InspectorPrototypeOptionMenu';
import { prototypeMenuTriggerKey, type PrototypeUiCommand, type PrototypeUiMenu } from './InspectorPrototypeSettings';

export function InspectorPrototypeFlows({ flows, command }: { flows: readonly PrototypeFlow[]; command: PrototypeUiCommand }) {
  if (!flows.length) return null;
  return <section className="prototype-section" data-prototype-section="flows"><div className="prototype-section-header"><h2 className="prototype-section-title">Flows</h2></div>
    {flows.map(flow => <div key={flow.nodeId} className="prototype-flow-row" data-prototype-flow-node-id={flow.nodeId}>
      <button className="prototype-flow-main" type="button" aria-label={`Select ${flow.name} frame`} data-design-readonly-allowed="true" data-prototype-flow-select={flow.nodeId} onClick={() => command({ kind: 'flow-select', nodeId: flow.nodeId })}><span className="prototype-flow-label">{flow.name}</span></button>
      <span className="prototype-flow-actions"><button type="button" aria-label={`Preview ${flow.name}`} data-design-readonly-allowed="true" data-prototype-flow-preview={flow.nodeId} onClick={() => command({ kind: 'flow-preview', nodeId: flow.nodeId })}><InspectorPrototypeIcon name="play" /></button>
        <button type="button" aria-label={`${flow.name}, copy flow link`} data-design-readonly-allowed="true" data-prototype-flow-copy={flow.nodeId} onClick={() => command({ kind: 'flow-copy', nodeId: flow.nodeId })}><InspectorPrototypeIcon name="copy" /></button></span>
    </div>)}
  </section>;
}

function FlowTitle({ start, draft, update, finish }: { start: PrototypeStartingPoint; draft: string; update(value: string): void; finish(commit: boolean, restore: boolean): void }) {
  const input = useRef<HTMLInputElement>(null), composing = useRef(false), pendingBlur = useRef(false);
  useLayoutEffect(() => { input.current?.focus({ preventScroll: true }); input.current?.select(); }, []);
  return <input ref={input} className="prototype-flow-title-input" type="text" aria-label="Edit flow title" placeholder="Flow name" value={draft}
    data-prototype-flow-title-input={start.nodeId} readOnly={!start.editable} onChange={event => update(event.currentTarget.value)}
    onCompositionStart={() => { composing.current = true; }} onCompositionEnd={event => {
      composing.current = false; update(event.currentTarget.value);
      if (pendingBlur.current) { pendingBlur.current = false; finish(true, false); }
    }}
    onBlur={() => { if (composing.current) pendingBlur.current = true; else finish(true, false); }}
    onKeyDown={event => {
      event.stopPropagation();
      if (composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return;
      if (event.key === 'Enter' || event.key === 'Escape') { event.preventDefault(); pendingBlur.current = false; finish(event.key === 'Enter', true); }
    }} />;
}

export function InspectorPrototypeStartingPoint({ start, editable, titleEditing, titleDraft, descriptionEditing, menu, menuRef, open, choose, keydown, command, beginTitle, updateTitle, finishTitle, beginDescription }: {
  start: PrototypeStartingPoint; editable: boolean; titleEditing: boolean; titleDraft: string; descriptionEditing: boolean;
  menu: PrototypeMenu | null; menuRef: Ref<HTMLDivElement>; open: PrototypeUiMenu; choose(menu: PrototypeMenu, value: string): void; keydown(event: KeyboardEvent<HTMLDivElement>): void;
  command: PrototypeUiCommand; beginTitle(): void; updateTitle(value: string): void; finishTitle(commit: boolean, restore: boolean): void; beginDescription(anchor: HTMLElement): void;
}) {
  const canEdit = editable && start.editable;
  if (!start.name.trim()) return <section className="prototype-section prototype-flow-starting-point-section" data-prototype-section="flow-starting-point"><div className="prototype-flow-starting-point-row">
    <button className="prototype-flow-starting-point-main" type="button" data-prototype-flow-starting-point-main="">Flow starting point</button>
    <button className="prototype-flow-starting-point-add" type="button" aria-label="Add flow starting point" data-prototype-flow-starting-point-add="" disabled={!canEdit} onClick={() => command({ kind: 'flow-add' })}><InspectorPrototypeIcon name="plus" /></button>
  </div></section>;
  return <section className="prototype-section prototype-flow-starting-point-section" data-prototype-section="flow-starting-point">
    <div className="prototype-section-header prototype-flow-starting-point-header"><h2 className="prototype-section-title">Flow starting point</h2><span className="prototype-section-actions">
      <button type="button" aria-label="Copy flow link" data-design-readonly-allowed="true" data-prototype-flow-starting-point-copy="" onClick={() => command({ kind: 'flow-copy', nodeId: start.nodeId })}><InspectorPrototypeIcon name="copy" /></button>
      <button type="button" aria-label="Remove flow starting point" data-prototype-flow-starting-point-remove="" disabled={!canEdit} onClick={() => command({ kind: 'flow-remove' })}><InspectorPrototypeIcon name="minus" /></button></span></div>
    <div className="prototype-flow-starting-point-fields">
      {titleEditing ? <FlowTitle start={start} draft={titleDraft} update={updateTitle} finish={finishTitle} /> : <button className="prototype-flow-title-button" type="button" aria-label="Edit flow title" data-prototype-flow-title-edit="" disabled={!canEdit} onClick={beginTitle}>{start.name}</button>}
      <span className="prototype-settings-accessible-label">Flow starting point</span>
      <button className="prototype-flow-destination-button" type="button" role="combobox" aria-label="Flow starting point" aria-haspopup="listbox" aria-expanded={menu === 'flow-destination'} data-prototype-flow-destination-toggle="" disabled={!canEdit}
        onClick={event => open('flow-destination', event.currentTarget)} onKeyDown={event => prototypeMenuTriggerKey(event, 'flow-destination', open)}><span>{start.nodeName || 'Untitled frame'}</span><InspectorPrototypeIcon name="caretDown" /></button>
      {menu === 'flow-destination' && <InspectorPrototypeOptionMenu menu="flow-destination" options={start.destinations} value={start.nodeId} menuRef={menuRef} choose={choose} keydown={keydown} />}
      <button className="prototype-flow-description-button" type="button" aria-label="Edit flow description" aria-haspopup="dialog" aria-expanded={descriptionEditing} data-prototype-flow-description-open="" disabled={!canEdit}
        onClick={event => beginDescription(event.currentTarget)}><InspectorPrototypeIcon name="description" /></button>
    </div>
  </section>;
}
