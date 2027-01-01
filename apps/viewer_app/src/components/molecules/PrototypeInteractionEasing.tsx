import type { PrototypeInteractionAction } from '../../features/inspector-prototype/interaction-types';
import { PrototypeInteractionField } from '../atoms/PrototypeInteractionField';
import { PrototypeInteractionIcon } from '../atoms/PrototypeInteractionIcon';
import { prototypeInteractionControlAttributes, prototypeInteractionDraft, prototypeInteractionDraftKey, prototypeInteractionFieldLifecycle, type PrototypeInteractionContext } from './PrototypeInteractionContext';

export function PrototypeInteractionEasing({ context, action }: { readonly context: PrototypeInteractionContext; readonly action: PrototypeInteractionAction }) {
  const { transition, address } = action;
  const { graph } = transition;
  return <>
    {transition.bezierInput.visible && <>
      <div className="prototype-interaction-easing-preview" data-prototype-easing-preview="">
        <svg viewBox={graph.viewBox} aria-hidden="true">
          <path className="prototype-interaction-easing-axis" d={`M ${graph.start[0]} ${graph.end[1]} H ${graph.end[0]} M ${graph.start[0]} ${graph.start[1]} H ${graph.end[0]}`} />
          <path className="prototype-interaction-easing-handle" d={`M ${graph.start[0]} ${graph.start[1]} L ${graph.control1[0]} ${graph.control1[1]} M ${graph.end[0]} ${graph.end[1]} L ${graph.control2[0]} ${graph.control2[1]}`} />
          <path className="prototype-interaction-easing-curve" d={`M ${graph.start[0]} ${graph.start[1]} C ${graph.control1[0]} ${graph.control1[1]}, ${graph.control2[0]} ${graph.control2[1]}, ${graph.end[0]} ${graph.end[1]}`} />
          <circle className="prototype-interaction-easing-control" cx={graph.control1[0]} cy={graph.control1[1]} r="4" />
          <circle className="prototype-interaction-easing-control" cx={graph.control2[0]} cy={graph.control2[1]} r="4" />
        </svg>
      </div>
      <div className="prototype-interaction-easing-function-row">
        <label className="prototype-interaction-easing-function-control"><span className="prototype-interaction-easing-function-icon" aria-hidden="true"><PrototypeInteractionIcon name="bezier" /></span>
          <PrototypeInteractionField key={`${context.snapshot.authorityKey}:${prototypeInteractionDraftKey(address, 'easing-function')}`} type="text" aria-label={transition.bezierInput.label}
            disabled={!context.snapshot.editable || !transition.bezierInput.enabled}
            {...prototypeInteractionControlAttributes(transition.bezierInput, address)}
            value={transition.bezierInput.value} draftValue={prototypeInteractionDraft(context, address, 'easing-function')}
            lifecycle={prototypeInteractionFieldLifecycle(context, address, 'easing-function', transition.bezierInput.value)} />
        </label>
        {transition.flipControl.visible && <button type="button" aria-label={transition.flipControl.label}
          disabled={!context.snapshot.editable || !transition.flipControl.enabled}
          {...prototypeInteractionControlAttributes(transition.flipControl, address)}
          onClick={() => { if (address.scope === 'root') context.onCommand({ kind: 'easing-flip', authorityKey: context.snapshot.authorityKey, address }); }}><PrototypeInteractionIcon name="flip" /></button>}
      </div>
    </>}
    {transition.previewVisible && <div className="prototype-interaction-transition-preview" data-prototype-transition-preview={transition.previewType} aria-hidden="true">
      <span className="prototype-interaction-transition-preview-frame prototype-interaction-transition-preview-frame--below" />
      <span className="prototype-interaction-transition-preview-frame prototype-interaction-transition-preview-frame--above" />
      <span className="prototype-interaction-transition-preview-frame prototype-interaction-transition-preview-frame--screen" />
    </div>}
  </>;
}
