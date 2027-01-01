import type { PrototypeInteractionAction, PrototypeInteractionBooleanField, PrototypeInteractionControl, PrototypeInteractionField as FieldKey, PrototypeInteractionMenuKind, PrototypeInteractionOption, PrototypeInteractionTextField } from '../../features/inspector-prototype/interaction-types';
import { PrototypeInteractionField } from '../atoms/PrototypeInteractionField';
import { PrototypeInteractionIcon } from '../atoms/PrototypeInteractionIcon';
import { PrototypeInteractionChoice } from './PrototypeInteractionChoice';
import { PrototypeInteractionEasing } from './PrototypeInteractionEasing';
import { PrototypeInteractionValue } from './PrototypeInteractionValue';
import { prototypeInteractionControlAttributes, prototypeInteractionDraft, prototypeInteractionDraftKey, prototypeInteractionFieldLifecycle, prototypeInteractionSelectorAttributes, type PrototypeInteractionContext } from './PrototypeInteractionContext';

/** All details are selected by native scalar capabilities, including missing
 * target and locked overlay cases. This renderer owns no document defaults. */
export function PrototypeInteractionActionDetails({ context, action }: { readonly context: PrototypeInteractionContext; readonly action: PrototypeInteractionAction }) {
  const { address, link, variable, variableMode, animation, media, destination, overlay, transition, resetState } = action;
  const root = address.scope === 'root';
  const fieldCommand = (field: PrototypeInteractionTextField, value: string) => context.onCommand({ kind: 'action-field', authorityKey: context.snapshot.authorityKey, address, field, value });
  const text = (control: PrototypeInteractionControl, field: FieldKey, value: string, type: 'text' | 'color' = 'text', placeholder?: string) => control.visible && <PrototypeInteractionField
    key={`${context.snapshot.authorityKey}:${prototypeInteractionDraftKey(address, field)}`} type={type} inputMode={control.inputMode} aria-label={control.label} placeholder={placeholder} spellCheck={false}
    {...prototypeInteractionControlAttributes(control, address)} disabled={!context.snapshot.editable || !control.enabled}
    value={value} draftValue={prototypeInteractionDraft(context, address, field)} lifecycle={prototypeInteractionFieldLifecycle(context, address, field, value)} />;
  const choice = (control: PrototypeInteractionControl, field: PrototypeInteractionTextField, value: string, valueLabel: string, options: readonly PrototypeInteractionOption[], menuKind: PrototypeInteractionMenuKind) => <PrototypeInteractionChoice
    context={context} address={address} control={control} value={value} valueLabel={valueLabel} options={options}
    menuKind={menuKind} menus={action.menus} choose={next => fieldCommand(field, next)} />;
  const checkbox = (control: PrototypeInteractionControl, field: PrototypeInteractionBooleanField, checked: boolean) => control.visible && <label>
    <input type="checkbox" aria-label={control.label} checked={checked} disabled={!context.snapshot.editable || !control.enabled}
      {...prototypeInteractionControlAttributes(control, address)}
      onChange={event => context.onCommand({ kind: 'action-boolean', authorityKey: context.snapshot.authorityKey, address, field, value: event.currentTarget.checked })} /><span>{control.label}</span>
  </label>;
  return <>
    {link.visible && <div className="prototype-interaction-editor-row prototype-interaction-editor-row--link"><span>Link</span>{text(link, 'link', link.value, 'text', link.placeholder)}</div>}
    {link.newTabControl.visible && <div className="prototype-interaction-link-target-row"><span />{checkbox(link.newTabControl, 'open-in-new-tab', link.openInNewTab)}</div>}
    {variable.visible && <div className="prototype-interaction-editor-row"><span>Target</span>{choice(variable, 'variable-target', variable.id, variable.name, variable.options, 'variable')}</div>}
    {variable.value.visible && <div className="prototype-interaction-editor-row prototype-interaction-editor-row--variable-value"><span>Value</span><PrototypeInteractionValue context={context} address={address} value={variable.value} /></div>}
    {variableMode.collection.visible && <div className="prototype-interaction-editor-row"><span>Collection</span>{choice(variableMode.collection, 'variable-collection', variableMode.collectionId, variableMode.collectionLabel, variableMode.collectionOptions, 'variable-collection')}</div>}
    {variableMode.mode.visible && <div className="prototype-interaction-editor-row"><span>Mode</span>{choice(variableMode.mode, 'variable-mode', variableMode.modeId, variableMode.modeLabel, variableMode.modeOptions, 'variable-mode')}</div>}
    {animation.target.visible && <div className="prototype-interaction-editor-row"><span>Animation</span>{choice(animation.target, 'animation-target', animation.targetId, animation.targetLabel, animation.targets, 'animation-target')}</div>}
    {animation.behaviorControl.visible && <div className="prototype-interaction-editor-row"><span>Behavior</span>{choice(animation.behaviorControl, 'animation-behavior', animation.behavior, animation.behaviorLabel, animation.behaviors, 'animation-behavior')}</div>}
    {animation.playhead.visible && <div className="prototype-interaction-editor-row"><span>Timestamp</span>{text(animation.playhead, 'playhead-time', animation.playhead.value)}</div>}
    {media.target.visible && <div className="prototype-interaction-editor-row">{root ? <label>Video</label> : <span>Video</span>}{choice(media.target, 'media-target', media.targetId, media.targetLabel, media.targets, 'media-target')}</div>}
    {media.behaviorControl.visible && <div className="prototype-interaction-editor-row"><span>Behavior</span>{choice(media.behaviorControl, 'media-behavior', media.behavior, media.behaviorLabel, media.behaviors, media.behaviorMenu)}</div>}
    {media.timestamp.visible && <div className="prototype-interaction-editor-row">{root ? <label>Timestamp</label> : <span>Timestamp</span>}{root
      ? <label className="prototype-interaction-timestamp-control" aria-label={media.timestamp.label}><span className="prototype-interaction-timestamp-icon" aria-hidden="true"><PrototypeInteractionIcon name="timestamp" /></span>{text(media.timestamp, 'media-time', media.timestamp.value)}</label>
      : text(media.timestamp, 'media-time', media.timestamp.value)}</div>}
    {media.directionControl.visible && <div className="prototype-interaction-editor-row"><span>Direction</span>{choice(media.directionControl, 'media-behavior', media.direction, media.directionLabel, media.directions, 'media-jump-direction')}</div>}
    {media.offset.visible && <div className="prototype-interaction-editor-row"><span>Offset</span><label className={`prototype-interaction-duration-control${root ? ' prototype-interaction-duration-control--media-jump' : ''}`}>
      {text(media.offset, 'media-skip-amount', media.offset.value)}{media.offset.unit && <span>{media.offset.unit}</span>}
    </label></div>}
    {destination.visible && <div className={`prototype-interaction-editor-row${root ? ' prototype-interaction-editor-row--destination' : ''}`}><span>{destination.rowLabel}</span>
      {choice(destination, 'destination', destination.id, destination.valueLabel, destination.options, 'destination')}
    </div>}
    {overlay.positionControl.visible && <div className="prototype-interaction-editor-row"><span>Position</span>{choice(overlay.positionControl, 'overlay-position', overlay.position, overlay.positionLabel, overlay.positions, 'overlay-position')}</div>}
    {overlay.closeOutsideControl.visible && <div className="prototype-interaction-overlay-toggle-row"><span />{checkbox(overlay.closeOutsideControl, 'overlay-close-outside', overlay.closeOutside)}</div>}
    {overlay.backgroundControl.visible && <div className="prototype-interaction-overlay-toggle-row"><span />{checkbox(overlay.backgroundControl, 'overlay-background-enabled', overlay.backgroundEnabled)}</div>}
    {(overlay.color.visible || overlay.opacity.visible) && <div className="prototype-interaction-overlay-background-row"><span>Background</span>
      {overlay.color.visible && <label className="prototype-interaction-overlay-color-control">{text(overlay.color, 'overlay-background-color', overlay.backgroundHex, 'color')}
        <span>{(prototypeInteractionDraft(context, address, 'overlay-background-color') ?? overlay.backgroundHex).toUpperCase()}</span></label>}
      {overlay.opacity.visible && <label className="prototype-interaction-overlay-opacity-control">{text(overlay.opacity, 'overlay-background-opacity', overlay.backgroundOpacity)}<span>%</span></label>}
    </div>}
    {transition.control.visible && <div className="prototype-interaction-editor-row prototype-interaction-editor-row--animation"><span>Animation</span>{choice(transition.control, 'transition', transition.menuValue, transition.label, transition.options, 'transition')}</div>}
    {transition.matchingControl.visible && <div className="prototype-interaction-overlay-toggle-row"><span />{checkbox(transition.matchingControl, 'transition-smart-animate', transition.matchingLayers)}</div>}
    {transition.directionControl.visible && <div className="prototype-interaction-overlay-direction-row" role="radiogroup" aria-label={transition.directionControl.label}><span>Direction</span><div>
      {transition.directions.filter(option => option.visible).map(option => <label key={option.value}><input type="radio" name="prototype-transition-direction" value={option.value}
        aria-label={option.label} checked={transition.direction === option.value} disabled={!context.snapshot.editable || !transition.directionControl.enabled || option.disabled}
        {...prototypeInteractionControlAttributes(transition.directionControl, address)}
        onChange={event => { if (event.currentTarget.checked) fieldCommand('transition-direction', option.value); }} /><span>{option.label}</span></label>)}
    </div></div>}
    {transition.easingControl.visible && <div className="prototype-interaction-editor-row"><span>{transition.scrollAnimated ? 'Curve' : 'Easing'}</span>
      <PrototypeInteractionChoice context={context} address={address} control={transition.easingControl} value={transition.easing}
        valueLabel={transition.easingLabel} options={transition.easings} menuKind="easing" menus={action.menus}
        customBezier={transition.customBezier} choose={value => fieldCommand('easing', value)} />
    </div>}
    {transition.duration.visible && <div className="prototype-interaction-editor-row"><span>Duration</span><label className="prototype-interaction-duration-control prototype-interaction-duration-control--easing">
      <span className="prototype-interaction-duration-icon" aria-hidden="true"><PrototypeInteractionIcon name="duration" /></span>{text(transition.duration, 'duration', transition.duration.value)}
    </label></div>}
    <PrototypeInteractionEasing context={context} action={action} />
    {resetState.visible && <>
      <button className="prototype-interaction-overlay-state" type="button" aria-expanded={context.ui.stateExpanded}
        disabled={!resetState.canExpand} {...(resetState.canExpand ? prototypeInteractionSelectorAttributes(resetState.toggleSelector) : {})}
        onClick={() => { if (resetState.canExpand) context.onUi({ kind: 'state-toggle', authorityKey: context.snapshot.authorityKey, address }); }}>
        <span className="prototype-interaction-overlay-state-caret" aria-hidden="true"><PrototypeInteractionIcon name="caretRight" /></span><span className="prototype-interaction-overlay-state-label">State</span>
      </button>
      {context.ui.stateExpanded && <div className="prototype-interaction-state-panel">{checkbox(resetState.scrollControl, 'reset-scroll-position', resetState.resetScroll)}{checkbox(resetState.videoControl, 'reset-video-state', resetState.resetVideo)}</div>}
      {resetState.legacy && <div className="prototype-interaction-legacy-state-panel"><span>{resetState.legacyMessage}</span><a href={resetState.helpUrl} target="_blank" rel="noreferrer">Learn more</a>
        <button type="button" disabled={!resetState.canUpdate} {...prototypeInteractionSelectorAttributes(resetState.updateSelector)}
          onClick={() => { if (address.scope === 'root') context.onCommand({ kind: 'state-update', authorityKey: context.snapshot.authorityKey, address }); }}>Update</button>
      </div>}
    </>}
  </>;
}
