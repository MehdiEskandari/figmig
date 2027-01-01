import type { KeyboardEvent, Ref } from 'react';
import type { PrototypeHelp, PrototypeMenu, PrototypeNode } from '../../features/inspector-prototype/types';
import { InspectorPrototypeIcon } from '../atoms/InspectorPrototypeIcon';
import { InspectorPrototypeVideoIcon } from '../atoms/InspectorPrototypeVideoIcon';
import { InspectorPrototypeOptionMenu } from './InspectorPrototypeOptionMenu';
import { prototypeMenuTriggerKey, type PrototypeUiCommand, type PrototypeUiMenu } from './InspectorPrototypeSettings';

export function InspectorPrototypeInteractions({ node, editable, command }: { node: PrototypeNode; editable: boolean; command: PrototypeUiCommand }) {
  if (!node.interactionsVisible) return null;
  const rows = (inherited: boolean) => node.interactions.filter(row => row.inherited === inherited).map(row => <div key={row.id}
    className={`prototype-interaction-row${row.active ? ' is-active' : ''}`} data-prototype-interaction-row={row.id} data-prototype-node-id={node.id}>
    <button className="prototype-interaction-summary" type="button" data-design-readonly-allowed="true" data-prototype-interaction-edit={row.id} onClick={event => command({ kind: 'interaction-open', interactionId: row.id }, event.currentTarget.closest<HTMLElement>('[data-prototype-interaction-row]') || event.currentTarget)}>
      <span className="prototype-interaction-trigger-label">{row.eventLabel}</span><span className="prototype-interaction-direction" aria-hidden="true"><InspectorPrototypeIcon name={row.changeTo ? 'changeTo' : 'direction'} /></span><span className="prototype-interaction-target-label">{row.actionLabel}</span>
    </button><button className="prototype-interaction-remove" type="button" aria-label={`Remove ${row.eventLabel.toLowerCase()} interaction`} data-prototype-interaction-remove={row.id}
      disabled={!editable || !node.editable} onClick={() => command({ kind: 'interaction-remove', interactionId: row.id })}><InspectorPrototypeIcon name="minus" /></button>
  </div>);
  return <section className={`prototype-section prototype-interactions-section${node.ownInteractionCount ? '' : ' is-empty'}`} data-prototype-section="interactions">
    <div className="prototype-section-header prototype-interactions-header"><h2 className="prototype-section-title">Interactions</h2><span className="prototype-section-actions"><button type="button" aria-label="Add action" data-prototype-interaction-add=""
      disabled={!editable || !node.editable} onClick={event => command({ kind: 'interaction-add' }, event.currentTarget)}><InspectorPrototypeIcon name="plus" /></button></span></div>
    <div className="prototype-interaction-list">{rows(false)}{node.interactions.some(row => row.inherited) && <><div className="prototype-interaction-category-row"><span>Variant interactions</span></div>{rows(true)}</>}</div>
  </section>;
}

export function InspectorPrototypeScroll({ node, editable, menu, menuRef, open, choose, keydown }: {
  node: PrototypeNode; editable: boolean; menu: PrototypeMenu | null; menuRef: Ref<HTMLDivElement>;
  open: PrototypeUiMenu; choose(menu: PrototypeMenu, value: string): void; keydown(event: KeyboardEvent<HTMLDivElement>): void;
}) {
  const enabled = editable && node.editable;
  return <section className="prototype-section prototype-scroll-section" data-prototype-section="scroll-behavior"><div className="prototype-section-header"><h2 className="prototype-section-title">Scroll behavior</h2></div>
    {node.positionVisible && <div className="prototype-scroll-row"><span>Position</span><button type="button" role="combobox" aria-label="Position" aria-haspopup="listbox" aria-controls="prototype-scroll-position-options" aria-expanded={menu === 'position'} data-prototype-scroll-menu="position" disabled={!enabled}
      onClick={event => open('position', event.currentTarget)} onKeyDown={event => prototypeMenuTriggerKey(event, 'position', open)}>{node.positionOptions.find(option => option.value === node.positionValue)?.label || 'Scroll with parent'}<InspectorPrototypeIcon name="caretDown" /></button>
      {menu === 'position' && <InspectorPrototypeOptionMenu menu="position" options={node.positionOptions} value={node.positionValue} menuRef={menuRef} choose={choose} keydown={keydown} />}</div>}
    {node.overflowVisible && <div className="prototype-scroll-row"><span>Overflow</span><button type="button" role="combobox" aria-label="Overflow" disabled={!enabled || !node.overflowEnabled} aria-disabled={!enabled || !node.overflowEnabled}
      aria-haspopup={node.overflowEnabled ? 'listbox' : undefined} aria-controls={node.overflowEnabled ? 'prototype-scroll-overflow-options' : undefined} aria-expanded={node.overflowEnabled ? menu === 'overflow' : undefined} data-prototype-scroll-menu={node.overflowEnabled ? 'overflow' : undefined}
      onClick={event => open('overflow', event.currentTarget)} onKeyDown={event => prototypeMenuTriggerKey(event, 'overflow', open)}>{node.overflowOptions.find(option => option.value === node.overflowValue)?.label || 'No scrolling'}<InspectorPrototypeIcon name="caretDown" /></button>
      {menu === 'overflow' && node.overflowEnabled && <InspectorPrototypeOptionMenu menu="overflow" options={node.overflowOptions} value={node.overflowValue} menuRef={menuRef} choose={choose} keydown={keydown} />}</div>}
  </section>;
}

export function InspectorPrototypeVideo({ node, editable, command }: { node: PrototypeNode; editable: boolean; command: PrototypeUiCommand }) {
  if (!node.video) return null;
  const playback = node.video, enabled = editable && node.editable;
  return <section className="prototype-section prototype-video-section" data-prototype-section="video"><div className="prototype-section-header"><h2 className="prototype-section-title">Video</h2></div><div className="prototype-video-row">
    <label className="prototype-video-autoplay"><input type="checkbox" aria-label="Autoplay" checked={playback.autoplay} disabled={!enabled} data-prototype-video-autoplay="" onChange={event => command({ kind: 'video', field: 'autoplay', value: event.currentTarget.checked })} /><span>Autoplay</span></label>
    <span className="prototype-video-actions">{(['loop', 'sound'] as const).map(field => <label key={field} title={field === 'loop' ? 'Loop' : 'Sound'}><input type="checkbox" aria-label={field === 'loop' ? 'Loop' : 'Sound'} checked={playback[field]} disabled={!enabled} data-prototype-video-loop={field === 'loop' ? '' : undefined} data-prototype-video-sound={field === 'sound' ? '' : undefined}
      onChange={event => command({ kind: 'video', field, value: event.currentTarget.checked })} /><span aria-hidden="true"><InspectorPrototypeVideoIcon kind={field} enabled={playback[field]} /></span></label>)}</span>
  </div></section>;
}

export function InspectorPrototypeHelp({ help, dismissed, dismiss }: { help: readonly PrototypeHelp[]; dismissed: readonly string[]; dismiss(id: string): void }) {
  return help.filter(hint => !dismissed.includes(hint.id)).map(hint => <section key={hint.id} className="prototype-help-section" data-prototype-section={hint.id}>
    <div className="prototype-help-header"><div className="prototype-help-title-row"><span className="prototype-help-leading-chevron" aria-hidden="true"><InspectorPrototypeIcon name="caretRight" /></span><h2 className="prototype-section-title">{hint.title}</h2></div>
      <button className="prototype-help-dismiss" type="button" aria-label="Close" title="Close" data-design-readonly-allowed="true" data-prototype-help-dismiss={hint.id} onClick={() => dismiss(hint.id)}><InspectorPrototypeIcon name="close" /></button></div>
    <div className={`prototype-help-copy${hint.icon === 'running' ? ' prototype-help-copy--running' : ''}`}><span className="prototype-help-icon" aria-hidden="true"><InspectorPrototypeIcon name={hint.icon} /></span><span className="prototype-help-label">{hint.copy}</span></div>
  </section>);
}
