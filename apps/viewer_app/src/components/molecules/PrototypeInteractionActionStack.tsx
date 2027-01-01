import { useEffect, useRef, type DragEvent } from 'react';
import type { PrototypeInteractionAddress } from '../../features/inspector-prototype/interaction-types';
import { PrototypeInteractionIcon } from '../atoms/PrototypeInteractionIcon';
import { prototypeInteractionSelectorAttributes, type PrototypeInteractionContext } from './PrototypeInteractionContext';

export function PrototypeInteractionActionStack({ context }: { readonly context: PrototypeInteractionContext }) {
  const { snapshot, ui, onCommand, onUi } = context;
  const dragRef = useRef<Readonly<{ authorityKey: string; address: PrototypeInteractionAddress; sourceIndex: number }> | null>(null);
  useEffect(() => { dragRef.current = null; }, [snapshot.authorityKey]);
  const entries = snapshot.appendAction.active ? [...snapshot.rootActions, snapshot.appendAction] : snapshot.rootActions;
  const over = (event: DragEvent<HTMLDivElement>, index: number) => {
    const captured = dragRef.current;
    if (!captured || captured.authorityKey !== snapshot.authorityKey || !snapshot.editable) return;
    event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = 'move';
    const rect = event.currentTarget.getBoundingClientRect();
    const placement = event.clientY > rect.top + rect.height / 2 ? 'after' : 'before';
    onUi({ kind: 'drag-over', authorityKey: captured.authorityKey, index, placement });
    return placement;
  };
  if (entries.length <= 1) return null;
  return <div className="prototype-interaction-action-stack" role="list" aria-label="Ordered actions"
    {...prototypeInteractionSelectorAttributes(snapshot.selectors.actionStack)}>
    {entries.map(action => {
      const index = action.address.actionIndex;
      const dragSource = ui.drag?.sourceIndex === index;
      const dropHere = ui.drag?.overIndex === index;
      const className = ['prototype-interaction-action-stack-row', action.active && 'is-active', dragSource && 'is-drag-source', dropHere && ui.drag?.placement && `is-drop-${ui.drag.placement}`].filter(Boolean).join(' ');
      return <div key={`${snapshot.authorityKey}:${index}:${action.draft ? 'draft' : 'action'}`} className={className} role="listitem"
        data-prototype-interaction-action-index={index} data-prototype-interaction-action-drop-index={index}
        onDragOver={event => { over(event, index); }}
        onDrop={event => {
          const placement = over(event, index), captured = dragRef.current;
          if (!placement || !captured) return;
          let targetIndex = index + (placement === 'after' ? 1 : 0);
          if (captured.sourceIndex < targetIndex) targetIndex -= 1;
          targetIndex = Math.max(0, Math.min(targetIndex, snapshot.rootActions.length - 1));
          onCommand({ kind: 'action-reorder', authorityKey: captured.authorityKey, address: captured.address, targetIndex });
          dragRef.current = null;
          onUi({ kind: 'drag-end', authorityKey: captured.authorityKey });
        }}>
        {action.draft ? <span className="prototype-interaction-action-drag-placeholder" aria-hidden="true" />
          : <span className="prototype-interaction-action-drag-handle" title={`Drag action ${index + 1} to reorder`}
            draggable={snapshot.editable && action.canDrag} data-prototype-interaction-action-drag={index} aria-hidden="true"
            onDragStart={event => {
              if (!snapshot.editable || !action.canDrag) { event.preventDefault(); return; }
              event.stopPropagation();
              dragRef.current = { authorityKey: snapshot.authorityKey, address: action.address, sourceIndex: index };
              event.dataTransfer.effectAllowed = 'move';
              event.dataTransfer.setData('text/x-figmig-prototype-action', String(index));
              event.dataTransfer.setData('text/plain', String(index));
              onUi({ kind: 'drag-start', authorityKey: snapshot.authorityKey, address: action.address });
            }}
            onDragEnd={event => {
              event.stopPropagation();
              const captured = dragRef.current; dragRef.current = null;
              if (captured) onUi({ kind: 'drag-end', authorityKey: captured.authorityKey });
            }}><PrototypeInteractionIcon name="drag" /></span>}
        <button type="button" className="prototype-interaction-action-select" aria-label={`Edit action ${index + 1}: ${action.summary}`}
          aria-pressed={action.active} data-prototype-interaction-action-select={index}
          disabled={!action.canSelect}
          onClick={() => onCommand({ kind: 'action-select', authorityKey: snapshot.authorityKey, address: action.address })}>
          <span>{index + 1}</span><strong>{action.summary}</strong>
        </button>
        {!action.draft && <span className="prototype-interaction-action-order-controls">
          {([-1, 1] as const).map(direction => <button key={direction} type="button" aria-label={`Move action ${index + 1} ${direction === -1 ? 'up' : 'down'}`}
            disabled={!snapshot.editable || !(direction === -1 ? action.canMoveUp : action.canMoveDown)}
            data-prototype-interaction-action-move={direction} data-prototype-interaction-action-index={index}
            onClick={() => onCommand({ kind: 'action-move', authorityKey: snapshot.authorityKey, address: action.address, direction })}>{direction === -1 ? '↑' : '↓'}</button>)}
          <button type="button" aria-label={`Remove action ${index + 1}`} disabled={!snapshot.editable || !action.canRemove}
            data-prototype-interaction-action-remove={index}
            onClick={() => onCommand({ kind: 'action-remove', authorityKey: snapshot.authorityKey, address: action.address })}><PrototypeInteractionIcon name="minus" /></button>
        </span>}
      </div>;
    })}
  </div>;
}
