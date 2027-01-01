import { useLayoutEffect, useRef, useState } from 'react';

/** Local text draft only: native command validation remains authoritative. */
export function InspectorPrototypeField({ value, kind, dimension, editable, commit }: {
  value: string; kind: 'dimension' | 'background'; dimension?: 'width' | 'height';
  editable: boolean; commit(value: string): boolean;
}) {
  const [draft, setDraft] = useState(value), composing = useRef(false), settled = useRef(true), pendingBlur = useRef(false), last = useRef(value);
  useLayoutEffect(() => { last.current = value; setDraft(value); settled.current = true; }, [value]);
  const normalize = (text: string) => kind === 'background' ? text.replace(/[^0-9a-f]/gi, '').slice(0, 6).toUpperCase() : text;
  const isValid = (text: string) => kind === 'background' ? /^[0-9A-F]{6}$/.test(text) : /^\d{1,6}$/.test(text.trim()) && Number(text) >= 1 && Number(text) <= 100000;
  const valid = isValid(draft);
  function finish(raw = draft) {
    if (!editable || settled.current) return;
    if (composing.current) { pendingBlur.current = true; return; }
    settled.current = true;
    const next = normalize(raw);
    if (!isValid(next) || !commit(next)) setDraft(last.current);
    else { last.current = next; setDraft(next); }
  }
  return <input id={kind === 'background' ? 'prototype-background-color' : undefined}
    className={kind === 'background' ? 'prototype-background-input' : undefined}
    type="text" inputMode={kind === 'dimension' ? 'numeric' : 'text'} maxLength={kind === 'dimension' ? 6 : undefined}
    spellCheck={false} aria-label={kind === 'background' ? 'Background color' : `Device ${dimension}`}
    value={draft} readOnly={!editable} aria-invalid={!valid} data-inspector-invalid={valid ? '' : 'true'}
    data-prototype-background-input={kind === 'background' ? '' : undefined}
    data-prototype-custom-device-dimension={dimension} data-last-committed-value={last.current}
    onChange={event => { settled.current = false; setDraft(composing.current ? event.currentTarget.value : normalize(event.currentTarget.value)); }}
    onBlur={() => finish()} onCompositionStart={() => { composing.current = true; }}
    onCompositionEnd={event => { composing.current = false; const next = normalize(event.currentTarget.value); setDraft(next); if (pendingBlur.current) { pendingBlur.current = false; finish(next); } }}
    onKeyDown={event => {
      event.stopPropagation();
      if (composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return;
      if (event.key === 'Enter') { event.preventDefault(); finish(); event.currentTarget.select(); }
      if (event.key === 'Escape') { event.preventDefault(); settled.current = true; pendingBlur.current = false; setDraft(last.current); event.currentTarget.select(); }
    }} />;
}
