import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ComponentIcon } from './ComponentIcon';
export function ComponentButton({ label, icon, disabled, checked, popup, expanded, onClick, className = '' }: {
  label: string; icon: string; disabled?: boolean; checked?: boolean; popup?: 'dialog' | 'menu' | 'listbox'; expanded?: boolean;
  className?: string; onClick(anchor: HTMLButtonElement): void;
}) {
  return <button className={`design-icon-button design-icon-button--ghost ${className}`} type="button" title={label} aria-label={label}
    disabled={disabled} role={checked === undefined ? undefined : 'checkbox'} aria-checked={checked} aria-haspopup={popup} aria-expanded={expanded}
    onClick={event => onClick(event.currentTarget)}><ComponentIcon name={icon} /></button>;
}
/** No document preview is applied until a terminal. IME and Escape retain the
 * literal draft and cannot accidentally commit through the following blur. */
export function ComponentField({ value, commit, label, className, type = 'text', multiline = false, disabled = false, style }: {
  value: string; commit(value: string): void; label: string; className?: string; type?: string; multiline?: boolean; disabled?: boolean; style?: CSSProperties;
}) {
  const [draft, setDraft] = useState(value), focused = useRef(false), canceled = useRef(false), composing = useRef(false), dirty = useRef(false);
  useEffect(() => { if (!focused.current) { setDraft(value); dirty.current = false; } }, [value]);
  const shared = { className, value: draft, 'aria-label': label, disabled, style, spellCheck: false, autoComplete: 'off',
    onFocus: () => { focused.current = true; canceled.current = false; },
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => { setDraft(event.currentTarget.value); dirty.current = true; },
    onCompositionStart: () => { composing.current = true; }, onCompositionEnd: () => { composing.current = false; },
    onBlur: () => { focused.current = false; if (!canceled.current && !composing.current && dirty.current) commit(draft); canceled.current = false; dirty.current = false; },
    onKeyDown: (event: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (event.nativeEvent.isComposing || composing.current) return;
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); canceled.current = true; dirty.current = false; setDraft(value); event.currentTarget.blur(); }
      else if (event.key === 'Enter' && (!multiline || event.metaKey || event.ctrlKey)) { event.preventDefault(); event.currentTarget.blur(); }
    },
  };
  return multiline ? <textarea {...shared} /> : <input {...shared} type={type} step={type === 'number' ? 'any' : undefined} />;
}
