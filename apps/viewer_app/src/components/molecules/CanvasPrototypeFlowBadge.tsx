import type { CSSProperties } from 'react';
import type { CanvasPrototypeFlowBadgeSnapshot, CanvasPrototypeFlowPointer, CanvasPrototypeFlowRename } from '../../features/canvas-prototype-flows/types';
import { CanvasPrototypeFlowNameInput, canvasPrototypeFlowPointer, type CanvasPrototypeFlowNameInputProps } from '../atoms/CanvasPrototypeFlowNameInput';

export interface CanvasPrototypeFlowBadgeProps extends Pick<CanvasPrototypeFlowNameInputProps, 'bindInput' | 'onDraft' | 'onComposition' | 'onFinish' | 'onPan'> {
  readonly badge: CanvasPrototypeFlowBadgeSnapshot;
  readonly rename: CanvasPrototypeFlowRename | null;
  readonly onBegin: (nodeId: string) => boolean;
  readonly onSelect: (nodeId: string) => boolean;
  readonly onPreview: (nodeId: string) => boolean;
  readonly onBeginDrag: (nodeId: string, pointer: CanvasPrototypeFlowPointer) => boolean;
}

export function CanvasPrototypeFlowBadge({ badge, rename, onBegin, onSelect, onPreview, onBeginDrag, onPan, bindInput, onDraft, onComposition, onFinish }: CanvasPrototypeFlowBadgeProps) {
  const draft = rename?.nodeId === badge.nodeId ? rename : null;
  const style = { left: badge.left, top: badge.top, '--prototype-flow-badge-inverse-scale': badge.inverseScale,
    ...(badge.drag?.active ? { transform: `translate(${badge.drag.dx}px,${badge.drag.dy}px)` } : {}) } as CSSProperties;
  return <div className={`prototype-flow-starting-point-anchor${badge.drag?.active ? ' is-dragging' : ''}`}
    data-prototype-flow-starting-point-badge={badge.nodeId}
    data-prototype-flow-starting-point-name={badge.name}
    data-prototype-flow-starting-point-world-bounds={[badge.worldBounds.x, badge.worldBounds.y, badge.worldBounds.width, badge.worldBounds.height].join(',')}
    style={style} role="group" aria-label={`${badge.name} flow starting point`}>
    <span className="prototype-flow-starting-point-badge">
      {draft ? <CanvasPrototypeFlowNameInput key={draft.receipt} nodeId={badge.nodeId} receipt={draft.receipt} value={draft.draft}
        bindInput={bindInput} onDraft={onDraft} onComposition={onComposition} onFinish={onFinish} onPan={onPan} />
        : <span className="prototype-flow-starting-point-badge__label" title={badge.name}
          data-prototype-flow-starting-point-name-label={badge.nodeId}
          onPointerDown={event => {
            event.stopPropagation();
            const pointer = canvasPrototypeFlowPointer(event);
            if (onPan(pointer)) { event.preventDefault();return; }
            if (event.button !== 0) return;
            event.preventDefault();onBeginDrag(badge.nodeId, pointer);
          }}
          onClick={event => { event.preventDefault();event.stopPropagation();onSelect(badge.nodeId); }}
          onDoubleClick={event => { event.preventDefault();event.stopPropagation();onBegin(badge.nodeId); }}
        >{badge.name}</span>}
      <button className="prototype-flow-starting-point-badge__preview" type="button"
        data-prototype-flow-starting-point-preview={badge.nodeId} aria-label={`Preview ${badge.name} flow`}
        onPointerDown={event => {
          event.stopPropagation();
          if (onPan(canvasPrototypeFlowPointer(event))) event.preventDefault();
        }}
        onClick={event => { event.preventDefault();event.stopPropagation();onPreview(badge.nodeId); }}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M2.5 2.5h11v11h-11zM2.5 5h11" stroke="currentColor" />
          <path d="m6.5 7 3.5 2-3.5 2z" fill="currentColor" />
        </svg>
      </button>
    </span>
  </div>;
}
