import { toDate } from './dates.js';

const whole = new Intl.NumberFormat('da-DK', { maximumFractionDigits: 0 });
const exact = new Intl.NumberFormat('da-DK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = new Intl.NumberFormat('da-DK', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const qtyFmt = new Intl.NumberFormat('da-DK', { maximumFractionDigits: 8 });

const sign = (rounded, plus) => (rounded < 0 ? '−' : plus && rounded > 0 ? '+' : '');

/** Hele kroner. */
export function kr(ore, { plus = false, unit = true } = {}) {
  const v = Math.round(ore / 100);
  return `${sign(v, plus)}${whole.format(Math.abs(v))}${unit ? '\u00a0kr.' : ''}`;
}
/** Kroner og ører. */
export const krExact = (ore, { plus = false } = {}) => `${sign(ore, plus)}${exact.format(Math.abs(ore) / 100)}\u00a0kr.`;
export function percent(ratio, { plus = false } = {}) {
  const v = Math.round(ratio * 1000) / 10;
  return `${sign(v, plus)}${pct.format(Math.abs(v))}\u00a0%`;
}
export const qty = (n) => qtyFmt.format(n);
export const inputNumber = (n) => String(n).replace('.', ',');

/** Læser dansk talformat: "1.234,50", "1234,5", "1.234". Returnerer null ved ugyldigt tal. */
export function parseNumber(text) {
  let s = String(text).replace(/[\s\u00a0]|kr\.?/gi, '').replace('−', '-');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  return /^-?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : null;
}
export const parseMoney = (text) => { const n = parseNumber(text); return n === null ? null : Math.round(n * 100); };

const df = (o) => { const f = new Intl.DateTimeFormat('da-DK', o); return (s) => f.format(toDate(s)); };
export const dayMonth = df({ day: 'numeric', month: 'short' });
export const monthShort = (s) => df({ month: 'short' })(s).replace('.', '');
export const monthYear = df({ month: 'long', year: 'numeric' });
