// Datoer er lokale ISO-strenge (YYYY-MM-DD), så de kan sammenlignes direkte.
const pad = (n) => String(n).padStart(2, '0');
export const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const toDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const today = () => iso(new Date());
export const monthOf = (s) => s.slice(0, 7);
export const addDays = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return iso(d); };
export const daysInMonth = (month) => { const [y, m] = month.split('-').map(Number); return new Date(y, m, 0).getDate(); };
export const addMonths = (month, n) => { const [y, m] = month.split('-').map(Number); return iso(new Date(y, m - 1 + n, 1)).slice(0, 7); };
/** Dato i måneden; dag 31 bliver til månedens sidste dag. */
export const dayIn = (month, day) => `${month}-${pad(Math.min(day, daysInMonth(month)))}`;
export const monthEnd = (month) => dayIn(month, 31);
