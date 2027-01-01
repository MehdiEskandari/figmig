import { messages, type Language } from './messages';
export function foldDigits(value: string) {
  return value.replace(/[۰-۹]/g, digit => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 0x0660));
}
export function normalizePhone(value: string) { return foldDigits(value).replace(/[^\d+]/g, ''); }
export function normalizeCode(value: string) { return foldDigits(value).replace(/\D/g, '').slice(0, 6); }
export function validEmail(value: string) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()); }
export function passwordStrength(password: string, lang: Language) {
  const score = Number(password.length >= 8) + Number(password.length >= 12)
    + Number(/[a-z]/.test(password) && /[A-Z]/.test(password)) + Number(/\d/.test(password))
    + Number(/[^A-Za-z0-9]/.test(password));
  const colors = ['#7a3030', '#aa5e1f', '#aa9a1f', '#3a8a3a', '#2aaa3a', '#2dbb6a'];
  return { score, label: password ? messages[lang].strengthLabels[score] : '', color: colors[score] || '#444' };
}
