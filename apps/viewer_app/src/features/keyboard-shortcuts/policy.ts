import type { ShortcutBinding, ShortcutItem, ShortcutKeyBinding, ShortcutKeyEvent, ShortcutRow, ShortcutTab, ShortcutRowPresentation, ShortcutFeedback } from './types';
import { KEYBOARD_SHORTCUT_MODIFIER_LABELS, KEYBOARD_SHORTCUT_FEEDBACK_FIRST_DELAY_MS, KEYBOARD_SHORTCUT_FEEDBACK_FIRST_DURATION_MS, KEYBOARD_SHORTCUT_FEEDBACK_FIRST_STAGGER_MS, KEYBOARD_SHORTCUT_FEEDBACK_REPEAT_DURATION_MS, KEYBOARD_SHORTCUT_FEEDBACK_REPEAT_STAGGER_MS } from './data';

export function keyboardShortcutSlug(value: string) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'row';
}

export function keyboardShortcutRowId(tabId: string, item: ShortcutItem, columnIndex: number, itemIndex: number) {
  const base = item?.id ? String(item.id) : keyboardShortcutSlug(item?.label || `row-${columnIndex}-${itemIndex}`);
  return `${tabId}:${base}:${columnIndex}:${itemIndex}`;
}

export function keyboardShortcutKeyBindings(bindings: readonly ShortcutBinding[]) {
  return (bindings || []).filter((binding) => binding?.type === 'key');
}

export function keyboardShortcutLeadingModifierLabels(group: readonly ShortcutKeyBinding[]) {
  const labels = [];
  for (const binding of group || []) {
    const label = String(binding?.label || '');
    if (!KEYBOARD_SHORTCUT_MODIFIER_LABELS.has(label)) {
      break;
    }
    labels.push(label);
  }
  return labels;
}

export function keyboardShortcutBindingGroups(bindings: readonly ShortcutBinding[]) {
  const groups: ShortcutKeyBinding[][] = [];
  let current: ShortcutKeyBinding[] = [];
  for (const binding of bindings || []) {
    if (!binding) {
      continue;
    }
    if (binding.type === 'text') {
      if (String(binding.text || '').trim().toLowerCase() === 'and') {
        if (current.length) {
          groups.push(current);
          current = [];
        }
      }
      continue;
    }
    if (binding.type === 'key') {
      current.push(binding);
    }
  }
  if (current.length) {
    groups.push(current);
  }
  return groups;
}

export function keyboardShortcutNormalizedBindingGroups(bindings: readonly ShortcutBinding[]): ShortcutKeyBinding[][] {
  const groups = keyboardShortcutBindingGroups(bindings);
  if (!groups.length) {
    return [];
  }
  const baseModifiers = keyboardShortcutLeadingModifierLabels(groups[0]!);
  return groups.map((group, index) => {
    if (!index || !baseModifiers.length || !group.length) {
      return group;
    }
    const firstLabel = String(group[0]?.label || '');
    if (KEYBOARD_SHORTCUT_MODIFIER_LABELS.has(firstLabel)) {
      return group;
    }
    return [
      ...baseModifiers.map((label) => ({ type: 'key' as const, label, variant: 'single' as const })),
      ...group,
    ];
  });
}

export function keyboardShortcutBindingCode(label: string) {
  const value = String(label || '');
  if (!value) {
    return '';
  }
  const direct: Record<string, string> = {
    '\\': 'Backslash',
    '′': 'Quote',
    "'": 'Quote',
    '⌫': 'Backspace',
    '↩ Enter': 'Enter',
    '⎋ Esc': 'Escape',
    '⇥ Tab': 'Tab',
    Space: 'Space',
    Home: 'Home',
    End: 'End',
    '/': 'Slash',
    '[': 'BracketLeft',
    ']': 'BracketRight',
    ';': 'Semicolon',
    ',': 'Comma',
    '.': 'Period',
    '`': 'Backquote',
    '=': 'Equal',
    '+': 'Equal',
    '?': 'Slash',
    '–': 'Minus',
    '-': 'Minus',
    '<': 'Comma',
    '>': 'Period',
    '↑': 'ArrowUp',
    '↓': 'ArrowDown',
  };
  if (direct[value]) {
    return direct[value];
  }
  if (/^[0-9]$/.test(value)) {
    return `Digit${value}`;
  }
  if (/^[A-Z]$/.test(value)) {
    return `Key${value}`;
  }
  return '';
}

export function keyboardShortcutSignatureFromGroup(group: readonly ShortcutKeyBinding[]) {
  const modifiers = [];
  let code = '';
  for (const binding of group || []) {
    if (!binding || binding.type !== 'key') {
      continue;
    }
    const label = String(binding.label || '');
    if (KEYBOARD_SHORTCUT_MODIFIER_LABELS.has(label)) {
      if (label === '⌃') {
        modifiers.push('ctrl');
      } else if (label === '⌥') {
        modifiers.push('alt');
      } else if (label === '⇧') {
        modifiers.push('shift');
      } else if (label === '⌘') {
        modifiers.push('meta');
      }
      continue;
    }
    const nextCode = keyboardShortcutBindingCode(label);
    if (!nextCode || code) {
      return '';
    }
    code = nextCode.toLowerCase();
  }
  if (!code) {
    return '';
  }
  return `${modifiers.join('+')}|${code}`;
}

export function keyboardShortcutSignatures(bindings: readonly ShortcutBinding[]) {
  return keyboardShortcutNormalizedBindingGroups(bindings)
    .map((group) => keyboardShortcutSignatureFromGroup(group))
    .filter(Boolean);
}

export function keyboardShortcutEventSignature(event: ShortcutKeyEvent) {
  const code = String(event.code || '').trim();
  if (!code) {
    return '';
  }
  const modifiers = [];
  if (event.ctrlKey) {
    modifiers.push('ctrl');
  }
  if (event.altKey) {
    modifiers.push('alt');
  }
  if (event.shiftKey) {
    modifiers.push('shift');
  }
  if (event.metaKey) {
    modifiers.push('meta');
  }
  return `${modifiers.join('+')}|${code.toLowerCase()}`;
}

export function keyboardShortcutEventMatchesBinding(event: ShortcutKeyEvent, bindings: readonly ShortcutBinding[], options: { previousSignature?: string; previousAt?: number; now?: number } = {}) {
  const signature = keyboardShortcutEventSignature(event);
  if (signature && keyboardShortcutSignatures(bindings).includes(signature)) {
    return true;
  }
  const previousSignature = String(options.previousSignature || '');
  const previousAt = Number(options.previousAt) || 0;
  const now = Number(options.now) || Date.now();
  if (signature && previousSignature && now - previousAt <= 600) {
    const sequentialMatch = keyboardShortcutNormalizedBindingGroups(bindings).some((group) => {
      const modifiers = group.filter((binding) => (
        binding?.type === 'key'
        && KEYBOARD_SHORTCUT_MODIFIER_LABELS.has(String(binding.label || ''))
      ));
      const keys = group.filter((binding) => (
        binding?.type === 'key'
        && !KEYBOARD_SHORTCUT_MODIFIER_LABELS.has(String(binding.label || ''))
      ));
      if (keys.length !== 2) {
        return false;
      }
      const signatures = keys.map((binding) => keyboardShortcutSignatureFromGroup([
        ...modifiers,
        binding,
      ]));
      return signatures[0] === previousSignature && signatures[1] === signature;
    });
    if (sequentialMatch) {
      return true;
    }
  }
  const normalizedKey = String(event.key || '').toLowerCase();
  if (!signature && !normalizedKey) {
    return false;
  }
  const keyBindings = keyboardShortcutKeyBindings(bindings);
  if (!keyBindings.length) {
    return false;
  }
  if (
    keyBindings.length === 2
    && String(keyBindings[0]?.label || '') === 'Space'
    && String(keyBindings[1]?.label || '').toLowerCase() === 'drag'
  ) {
    return event.code === 'Space' && !event.metaKey && !event.ctrlKey && !event.altKey;
  }
  if (
    keyBindings.length === 2
    && String(keyBindings[0]?.label || '') === '🌐'
    && String(keyBindings[1]?.label || '') === '↑'
  ) {
    return (
      (!event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey && event.key === 'PageUp')
      || ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key === 'ArrowUp')
    );
  }
  if (
    keyBindings.length === 2
    && String(keyBindings[0]?.label || '') === '🌐'
    && String(keyBindings[1]?.label || '') === '↓'
  ) {
    return (
      (!event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey && event.key === 'PageDown')
      || ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key === 'ArrowDown')
    );
  }
  if (
    keyBindings.some((binding) => String(binding?.label || '') === '+')
    && (event.metaKey || event.ctrlKey)
    && !event.altKey
    && event.code === 'Equal'
  ) {
    return true;
  }
  if (keyBindings.length === 1 && KEYBOARD_SHORTCUT_MODIFIER_LABELS.has(String(keyBindings[0]?.label || ''))) {
    // Modifier-only rows describe contextual gestures (measure, duplicate,
    // resize, crop, and Bend). Their gesture owners trigger feedback once
    // the action is real. Queuing feedback on modifier keydown races that
    // owner and can overwrite the correct row after the pointer event.
    return false;
  }
  return false;
}

export function keyboardShortcutRowsForTab(tab: ShortcutTab | undefined): ShortcutRow[] {
  const rows: ShortcutRow[] = [];
  (tab?.columns || []).forEach((items, columnIndex) => {
    (items || []).forEach((item, itemIndex) => {
      if (!item || item.type === 'category') {
        return;
      }
      rows.push({
        rowId: keyboardShortcutRowId(tab!.id, item, columnIndex, itemIndex),
        item,
        columnIndex,
        itemIndex,
      });
    });
  });
  return rows;
}

export function keyboardShortcutRowCountForTab(tab: ShortcutTab | undefined) {
  return keyboardShortcutRowsForTab(tab).length;
}

export function keyboardShortcutTabIdFromRowId(rowId: string) {
  const value = String(rowId || '');
  const separatorIndex = value.indexOf(':');
  return separatorIndex === -1 ? '' : value.slice(0, separatorIndex);
}

export function keyboardShortcutFeedbackDuration(mode: string, keyCount: number) {
  const count = Math.max(Number(keyCount) || 0, 1);
  if (mode === 'first') {
    return KEYBOARD_SHORTCUT_FEEDBACK_FIRST_DELAY_MS
      + KEYBOARD_SHORTCUT_FEEDBACK_FIRST_DURATION_MS
      + (Math.max(count - 1, 0) * KEYBOARD_SHORTCUT_FEEDBACK_FIRST_STAGGER_MS);
  }
  if (mode === 'trail') {
    return KEYBOARD_SHORTCUT_FEEDBACK_FIRST_DURATION_MS;
  }
  return KEYBOARD_SHORTCUT_FEEDBACK_REPEAT_DURATION_MS
    + (Math.max(count - 1, 0) * KEYBOARD_SHORTCUT_FEEDBACK_REPEAT_STAGGER_MS);
}

export function keyboardShortcutRowPresentation(rowId: string, learned: ReadonlySet<string>, feedback: ShortcutFeedback | null): ShortcutRowPresentation {
  let feedbackMode: ShortcutRowPresentation['feedbackMode'] = '', rowDelay: number | null = null, baseKeyDelay: number | null = null;
  if (feedback?.type === 'row' && feedback.rowId === rowId) feedbackMode = feedback.mode;
  if (feedback?.type === 'tab-complete') {
    const entry = feedback.rows.find(row => row.rowId === rowId);
    if (entry) { feedbackMode = 'trail'; rowDelay = entry.rowDelay; baseKeyDelay = entry.keyDelay; }
  }
  return { feedbackMode, rowDelay, baseKeyDelay, learned: learned.has(rowId) && feedbackMode !== 'first', nonce: feedbackMode ? feedback?.nonce || 0 : 0 };
}
