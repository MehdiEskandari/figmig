import { useCallback, useRef, type PointerEvent } from 'react';
import type { CanvasPrototypeFlowPointer } from '../../features/canvas-prototype-flows/types';

export interface CanvasPrototypeFlowNameInputProps {
  readonly nodeId: string;
  readonly receipt: string;
  readonly value: string;
  readonly bindInput: (receipt: string, nodeId: string, input: HTMLInputElement | null) => void;
  readonly onDraft: (receipt: string, value: string) => boolean;
  readonly onComposition: (receipt: string, active: boolean, value: string) => boolean;
  readonly onFinish: (receipt: string, reason: 'blur' | 'enter' | 'escape', value: string) => boolean;
  readonly onPan: (pointer: CanvasPrototypeFlowPointer) => boolean;
}

export function canvasPrototypeFlowPointer(event: PointerEvent): CanvasPrototypeFlowPointer {
  return { button: event.button, pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY,
    buttons: event.buttons, altKey: event.altKey, ctrlKey: event.ctrlKey, metaKey: event.metaKey, shiftKey: event.shiftKey };
}

/** Every event carries the local opening receipt. A retired input cannot begin
 * a replacement field through focus, compositionend, change, or blur. */
export function CanvasPrototypeFlowNameInput({ nodeId, receipt, value, bindInput, onDraft, onComposition, onFinish, onPan }: CanvasPrototypeFlowNameInputProps) {
  const composing = useRef(false);
  const bind = useCallback((input: HTMLInputElement | null) => bindInput(receipt, nodeId, input), [bindInput, receipt, nodeId]);
  return <input ref={bind} className="prototype-flow-starting-point-badge__name-input"
    type="text" spellCheck={false} autoComplete="off" aria-label="Flow name" value={value}
    data-prototype-flow-starting-point-name-input={nodeId}
    onPointerDown={event => {
      event.stopPropagation();
      if (onPan(canvasPrototypeFlowPointer(event))) event.preventDefault();
    }}
    onMouseDown={event => event.stopPropagation()}
    onClick={event => event.stopPropagation()}
    onDoubleClick={event => event.stopPropagation()}
    onChange={event => { event.stopPropagation();onDraft(receipt, event.currentTarget.value); }}
    onCompositionStart={event => {
      event.stopPropagation();composing.current = true;onComposition(receipt, true, event.currentTarget.value);
    }}
    onCompositionEnd={event => {
      event.stopPropagation();composing.current = false;onComposition(receipt, false, event.currentTarget.value);
    }}
    onBlur={event => { event.stopPropagation();onFinish(receipt, 'blur', event.currentTarget.value); }}
    onKeyDown={event => {
      event.stopPropagation();
      if (composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return;
      if (event.key !== 'Enter' && event.key !== 'Escape') return;
      event.preventDefault();onFinish(receipt, event.key === 'Escape' ? 'escape' : 'enter', event.currentTarget.value);
    }}
    onKeyUp={event => {
      // The native document owner must receive a held Canvas Space release,
      // including when focus entered this input after the original keydown.
      if (event.code !== 'Space') event.stopPropagation();
    }} />;
}
