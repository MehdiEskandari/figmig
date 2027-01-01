import type { CSSProperties, Ref } from 'react';
import type { InspectorPrototypeInteractionSnapshot } from '../../features/inspector-prototype/interaction-types';
import { PrototypeInteractionField } from '../atoms/PrototypeInteractionField';
import { PrototypeInteractionIcon } from '../atoms/PrototypeInteractionIcon';
import { PrototypeInteractionActionDetails } from '../molecules/PrototypeInteractionActionDetails';
import { PrototypeInteractionActionStack } from '../molecules/PrototypeInteractionActionStack';
import { PrototypeInteractionChoice } from '../molecules/PrototypeInteractionChoice';
import { PrototypeInteractionConditional } from '../molecules/PrototypeInteractionConditional';
import { prototypeInteractionControlAttributes, prototypeInteractionDraft, prototypeInteractionDraftKey, prototypeInteractionFieldLifecycle, prototypeInteractionSelectorAttributes, type PrototypeInteractionCallbacks, type PrototypeInteractionContext, type PrototypeInteractionEditorUi } from '../molecules/PrototypeInteractionContext';

export interface PrototypeInteractionEditorProps extends PrototypeInteractionCallbacks {
  readonly snapshot: InspectorPrototypeInteractionSnapshot;
  readonly ui: PrototypeInteractionEditorUi;
  readonly dialogRef?: Ref<HTMLDivElement>;
  /** The host measures and places the portal from local DOM refs. */
  readonly placement?: CSSProperties;
  readonly canvasAnchorPlacement?: CSSProperties;
  readonly hidden?: boolean;
}

/** Complete Atomic presentation of the existing Interaction surface. Every
 * mutation is an explicit, captured-authority command; no native record or
 * markup enters React. The portal/focus/outside/Shift owner is the host. */
export function PrototypeInteractionEditor({ snapshot, ui, onCommand, onField, onUi, dialogRef, placement, canvasAnchorPlacement, hidden = false }: PrototypeInteractionEditorProps) {
  const context: PrototypeInteractionContext = { snapshot, ui, onCommand, onField, onUi };
  const { trigger, activeAction } = snapshot;
  const triggerControl = { visible: true, enabled: snapshot.editable, label: 'Trigger', selector: 'data-prototype-interaction-menu', inputMode: 'text' as const };
  const classes = ['design-flyout-popover', 'prototype-interaction-editor', snapshot.layout.scrollable && 'is-scrollable', snapshot.layout.legacyState && 'is-legacy-state'].filter(Boolean).join(' ');
  return <>
    {snapshot.layout.anchorKind === 'canvas' && <span className="prototype-interaction-editor-canvas-anchor" aria-hidden="true"
      {...prototypeInteractionSelectorAttributes(snapshot.selectors.canvasAnchor)}
      style={{ left: snapshot.layout.canvasX ?? undefined, top: typeof placement?.top === 'number' ? placement.top - 8 : snapshot.layout.canvasY === null ? undefined : Math.max(12, snapshot.layout.canvasY + 30) - 8, ...canvasAnchorPlacement, ...(hidden ? { visibility: 'hidden', pointerEvents: 'none' } : {}) }} />}
    <div ref={dialogRef} className={classes} role="dialog" aria-label="Interaction" aria-hidden={hidden || undefined} tabIndex={-1}
      {...prototypeInteractionSelectorAttributes(snapshot.selectors.dialog)}
      style={{ ...placement, ...(hidden ? { visibility: 'hidden', pointerEvents: 'none' } : {}) }}
      onKeyDown={event => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing || event.keyCode === 229) return;
        event.preventDefault(); event.stopPropagation();
        if (ui.drag) onUi({ kind: 'drag-cancel', authorityKey: snapshot.authorityKey });
        else if (ui.menu) onUi({ kind: 'menu-close', authorityKey: snapshot.authorityKey, restoreFocus: true });
        else onCommand({ kind: 'interaction-close', authorityKey: snapshot.authorityKey, reason: 'escape' });
      }}>
      <div className="prototype-interaction-editor-header"><span>Interaction</span><span className="prototype-interaction-editor-header-actions">
        {!snapshot.matching.selected && snapshot.matching.count > 1 && <button type="button" title={snapshot.matching.label} aria-label={snapshot.matching.label}
          disabled={!snapshot.matching.canSelect} {...prototypeInteractionSelectorAttributes(snapshot.matching.selector)}
          onClick={() => onCommand({ kind: 'matching-select', authorityKey: snapshot.authorityKey })}><PrototypeInteractionIcon name="prototypeSelectMatchingInteractions" /></button>}
        <button type="button" aria-label="Create action" disabled={!snapshot.editable || !snapshot.canAdd}
          {...prototypeInteractionSelectorAttributes(snapshot.selectors.add)}
          onClick={() => onCommand({ kind: 'action-add', authorityKey: snapshot.authorityKey, address: snapshot.appendAction.address })}><PrototypeInteractionIcon name="plus" /></button>
        <button type="button" aria-label="Close" {...prototypeInteractionSelectorAttributes(snapshot.selectors.close)}
          onClick={() => onCommand({ kind: 'interaction-close', authorityKey: snapshot.authorityKey, reason: 'close-button' })}><PrototypeInteractionIcon name="prototypeInteractionClose" /></button>
      </span></div>
      <div className="prototype-interaction-editor-row"><label>Trigger</label><PrototypeInteractionChoice
        context={context} address={null} control={triggerControl} value={trigger.value} valueLabel={trigger.label}
        options={snapshot.catalogs.triggers} menuKind="trigger" menus={snapshot.menus} icon={trigger.icon}
        choose={value => onCommand({ kind: 'interaction-trigger', authorityKey: snapshot.authorityKey, value })} />
      </div>
      {trigger.keyboard.visible && <div className="prototype-interaction-editor-row"><span>Key</span><button type="button"
        aria-label={trigger.keyboard.label} title={trigger.keyboard.title} disabled={!snapshot.editable || !trigger.keyboard.enabled}
        {...prototypeInteractionControlAttributes(trigger.keyboard, null)}
        onFocus={() => onUi({ kind: 'keyboard-capture', authorityKey: snapshot.authorityKey, active: true })}
        onBlur={() => onUi({ kind: 'keyboard-capture', authorityKey: snapshot.authorityKey, active: false })}
        onKeyDown={event => {
          event.preventDefault(); event.stopPropagation();
          onUi({ kind: 'keyboard-input', authorityKey: snapshot.authorityKey, input: {
            key: event.key, code: event.code, keyCode: event.keyCode, repeat: event.repeat,
            isComposing: event.nativeEvent.isComposing || event.keyCode === 229,
            shiftKey: event.shiftKey, ctrlKey: event.ctrlKey, altKey: event.altKey, metaKey: event.metaKey,
          } });
        }}>{trigger.keyboard.value}</button></div>}
      {trigger.mediaHit.visible && <div className="prototype-interaction-editor-row"><span>Time</span><PrototypeInteractionField
        key={`${snapshot.authorityKey}:${prototypeInteractionDraftKey(null, 'media-hit-time')}`} type="text" inputMode={trigger.mediaHit.inputMode} aria-label={trigger.mediaHit.label}
        disabled={!snapshot.editable || !trigger.mediaHit.enabled} {...prototypeInteractionControlAttributes(trigger.mediaHit, null)}
        value={trigger.mediaHit.value} draftValue={prototypeInteractionDraft(context, null, 'media-hit-time')}
        lifecycle={prototypeInteractionFieldLifecycle(context, null, 'media-hit-time', trigger.mediaHit.value)} /></div>}
      {trigger.delay.visible && <div className="prototype-interaction-editor-row"><span>Delay</span><PrototypeInteractionField
        key={`${snapshot.authorityKey}:${prototypeInteractionDraftKey(null, 'after-delay')}`} type="text" inputMode={trigger.delay.inputMode} aria-label={trigger.delay.label}
        disabled={!snapshot.editable || !trigger.delay.enabled} {...prototypeInteractionControlAttributes(trigger.delay, null)}
        value={trigger.delay.value} draftValue={prototypeInteractionDraft(context, null, 'after-delay')}
        lifecycle={prototypeInteractionFieldLifecycle(context, null, 'after-delay', trigger.delay.value)} /></div>}
      <PrototypeInteractionActionStack context={context} />
      <div className="prototype-interaction-editor-row prototype-interaction-editor-row--action"><label>Action</label><PrototypeInteractionChoice
        context={context} address={activeAction.address} control={activeAction.actionControl} value={activeAction.type}
        valueLabel={activeAction.label} options={activeAction.actionOptions} menuKind="action" menus={activeAction.menus} icon={activeAction.icon}
        choose={value => onCommand({ kind: 'action-type', authorityKey: snapshot.authorityKey, address: activeAction.address, value })} /></div>
      <PrototypeInteractionActionDetails context={context} action={activeAction} />
      {activeAction.condition && <PrototypeInteractionConditional context={context} condition={activeAction.condition} />}
    </div>
  </>;
}
