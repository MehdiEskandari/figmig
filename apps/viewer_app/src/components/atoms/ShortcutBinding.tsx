import type { CSSProperties } from 'react';
import type { ShortcutBinding as Binding, ShortcutRowPresentation } from '../../features/keyboard-shortcuts/types';
import { KEYBOARD_SHORTCUT_FEEDBACK_FIRST_DELAY_MS, KEYBOARD_SHORTCUT_FEEDBACK_FIRST_STAGGER_MS, KEYBOARD_SHORTCUT_FEEDBACK_REPEAT_STAGGER_MS, KEYBOARD_SHORTCUT_TAB_COMPLETE_KEY_STAGGER_MS } from '../../features/keyboard-shortcuts/data';
export function ShortcutBinding({ binding, compact, presentation, index }: { binding: Binding; compact: boolean; presentation: ShortcutRowPresentation; index: number }) {
  if (binding.type === 'text') return <span className={`keyboard-shortcuts-binding-separator${compact ? ' keyboard-shortcuts-binding-separator--compact' : ''}`}>{binding.text}</span>;
  const mode = presentation.feedbackMode;
  const delay = mode === 'first' ? KEYBOARD_SHORTCUT_FEEDBACK_FIRST_DELAY_MS + index * KEYBOARD_SHORTCUT_FEEDBACK_FIRST_STAGGER_MS
    : mode === 'repeat' ? index * KEYBOARD_SHORTCUT_FEEDBACK_REPEAT_STAGGER_MS
      : mode === 'trail' ? (presentation.baseKeyDelay || 0) + index * KEYBOARD_SHORTCUT_TAB_COMPLETE_KEY_STAGGER_MS : null;
  return <span className={`keyboard-shortcuts-key${binding.variant === 'multi' ? ' keyboard-shortcuts-key--multi' : ''}${compact ? ' keyboard-shortcuts-key--compact' : ''}${mode ? ` keyboard-shortcuts-key--feedback-${mode}` : ''}`}
    style={delay === null ? undefined : { '--keyboard-shortcuts-key-delay': `${delay}ms` } as CSSProperties}>{binding.label}</span>;
}
