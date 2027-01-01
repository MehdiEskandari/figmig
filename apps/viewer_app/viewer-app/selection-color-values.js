/** Native palette field policy shared by the installed inline owner and its
 * captured React adapter. Parsing and complete-paint mutation stay native;
 * the UI owns only the displayed draft. Unlike the Custom picker, a three
 * character hex draft becomes valid only at the inline terminal. */
export function createSelectionColorInputValues({ rgbaParts, rgbaFromParts, paintWithPickerColor, clamp }) {
  for (const value of [rgbaParts, rgbaFromParts, paintWithPickerColor, clamp]) {
    if (typeof value !== 'function') throw new TypeError('Palette values require native color ports');
  }
  return Object.freeze({
    read(raw, field, terminal = false) {
      if (!['hex', 'opacity'].includes(field)) return null;
      const value = String(raw).trim().replace(/^#/, '');
      const isHex = field === 'hex';
      const valid = isHex
        ? (terminal ? /^(?:[0-9a-f]{3}|[0-9a-f]{6})$/i : /^[0-9a-f]{6}$/i).test(value)
        : /^(?:\d+(?:\.\d*)?|\.\d+)%?$/.test(value) && Number.isFinite(Number.parseFloat(value));
      if (!valid) return null;
      const color = isHex ? rgbaParts(`#${value.length === 3 ? [...value].map(part => part + part).join('') : value}`) : null;
      const opacity = isHex ? null : clamp(Number.parseFloat(value) / 100, 0, 1);
      return Object.freeze({
        mutate(paint) {
          if (String(paint.type || 'SOLID').toUpperCase() !== 'SOLID') {
            return isHex || Math.abs((paint.opacity ?? 1) - opacity) < 0.000001
              ? paint : { ...paint, opacity };
          }
          const current = rgbaParts(paint.color);
          if (isHex) {
            if (current.r === color.r && current.g === color.g && current.b === color.b) return paint;
            return paintWithPickerColor(paint, rgbaFromParts({ ...color, a: current.a }));
          }
          if (Math.abs(current.a * (paint.opacity ?? 1) - opacity) < 0.000001) return paint;
          return { ...paint, opacity, ...(current.a !== 1
            ? { color: rgbaFromParts({ ...current, a: 1 }) } : {}) };
        },
      });
    },
  });
}
