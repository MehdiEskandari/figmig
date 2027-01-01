const PROTOTYPE_KEYBOARD_MODIFIERS = Object.freeze([
  { code: 16, option: 'shiftKey' },
  { code: 17, option: 'ctrlKey' },
  { code: 18, option: 'altKey' },
  { code: 91, option: 'metaKey' },
]);

const PROTOTYPE_KEYBOARD_NAMED_CODES = Object.freeze({
  Backspace: 8,
  Tab: 9,
  Enter: 13,
  Shift: 16,
  Control: 17,
  Alt: 18,
  Escape: 27,
  ' ': 32,
  ArrowLeft: 37,
  ArrowUp: 38,
  ArrowRight: 39,
  ArrowDown: 40,
  Delete: 46,
  Meta: 91,
});

function prototypeKeyboardInputCode(input = {}) {
  const legacyCode = Number(input.keyCode ?? input.which);
  if (Number.isInteger(legacyCode) && legacyCode > 0 && legacyCode !== 229) {
    return legacyCode;
  }
  const key = String(input.key || '');
  if (PROTOTYPE_KEYBOARD_NAMED_CODES[key]) {
    return PROTOTYPE_KEYBOARD_NAMED_CODES[key];
  }
  if (key.length === 1) {
    return key.toUpperCase().charCodeAt(0);
  }
  const code = String(input.code || '');
  if (/^Key[A-Z]$/.test(code)) {
    return code.charCodeAt(3);
  }
  if (/^Digit[0-9]$/.test(code)) {
    return code.charCodeAt(5);
  }
  return 0;
}

function prototypeKeyboardCodeIsModifier(code) {
  return PROTOTYPE_KEYBOARD_MODIFIERS.some((entry) => entry.code === code)
    || [92, 93, 224].includes(code);
}

export function prototypeKeyboardChordFromInput(input = {}) {
  if (input.repeat === true || input.isComposing === true) {
    return null;
  }
  const primaryCode = prototypeKeyboardInputCode(input);
  if (!primaryCode || prototypeKeyboardCodeIsModifier(primaryCode)) {
    return null;
  }
  const keyCodes = PROTOTYPE_KEYBOARD_MODIFIERS
    .filter(({ option }) => input[option] === true)
    .map(({ code }) => code);
  keyCodes.push(primaryCode);
  return {
    keyCodes: [...new Set(keyCodes)].slice(0, 16),
    triggerDevice: 'KEYBOARD',
  };
}

export function normalizePrototypeKeyboardTrigger(
  keyCodes,
  triggerDevice = 'KEYBOARD',
) {
  const normalizedCodes = [...new Set(
    (Array.isArray(keyCodes) ? keyCodes : [])
      .map(Number)
      .filter((value) => Number.isInteger(value) && value > 0),
  )].slice(0, 16);
  if (!normalizedCodes.length) {
    return null;
  }
  return {
    keyCodes: normalizedCodes,
    triggerDevice: String(triggerDevice || 'KEYBOARD').trim().toUpperCase() || 'KEYBOARD',
  };
}
