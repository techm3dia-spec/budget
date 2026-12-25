// Backup-format og CSV. Rene funktioner: en importeret fil valideres felt for felt, før den må erstatte noget.
import { iso, toDate } from './dates.js';
import { TYPES } from './invest.js';
import { CURRENCIES, validSymbol, xetraCode } from './quotes.js';
import { themeIds } from './themes.js';

const APP = 'budget-investering';
const VERSION = 1;

export const toBackup = (state, exported) => JSON.stringify({ app: APP, version: VERSION, exported, state }, null, 1);

class BackupError extends Error {}
const fail = (text) => { throw new BackupError(text); };
export const isBackupError = (e) => e instanceof BackupError;

const text = (v, where) => (typeof v === 'string' && v.length <= 500 ? v : fail(`Ugyldig tekst i ${where}.`));
const filled = (v, where) => (text(v, where).trim() ? v : fail(`Manglende tekst i ${where}.`));
const int = (v, where, min = 0) => (Number.isSafeInteger(v) && v >= min ? v : fail(`Ugyldigt beløb i ${where}.`));
const num = (v, where, min = 0) => (Number.isFinite(v) && v >= min ? v : fail(`Ugyldigt tal i ${where}.`));
const oneOf = (v, list, where) => (list.includes(v) ? v : fail(`Ukendt værdi i ${where}.`));
const date = (v, where) => (typeof v === 'string' && /^(19|20|21)\d\d-\d\d-\d\d$/.test(v) && iso(toDate(v)) === v ? v : fail(`Ugyldig dato i ${where}.`));
const month = (v, where) => date(`${v}-01`, where).slice(0, 7);

function list(raw, where, map) {
  if (!Array.isArray(raw)) fail(`Filen mangler ${where}.`);
  return raw.map((x, i) => (x && typeof x === 'object' ? map(x, i) : fail(`Ugyldig række i ${where}.`)));
}
function ids(rows, where) {
  const set = new Set(rows.map((r) => r.id));
  if (set.size !== rows.length) fail(`Samme id findes flere gange i ${where}.`);
  return [...set];
}

/** Læser en backupfil. Returnerer { state, exported } eller kaster en BackupError med dansk tekst. */
export function parseBackup(raw) {
  let file;
  try { file = JSON.parse(raw); } catch { fail('Filen er ikke en gyldig backupfil.'); }
  if (file?.app !== APP || !file.state || typeof file.state !== 'object') fail('Filen er ikke en backup fra denne app.');
  if (file.version !== VERSION) fail('Backuppen er lavet med en anden version af appen.');
  const s = file.state;
  const type = ['expense', 'income'];

  const categories = list(s.categories, 'kategorier', (c) => ({ id: filled(c.id, 'kategorier'), name: filled(c.name, 'kategorier'), type: oneOf(c.type, type, 'kategorier'), ...(c.saving === true && c.type === 'expense' ? { saving: true } : {}) }));
  const cats = ids(categories, 'kategorier');
  if (!type.every((t) => categories.some((c) => c.type === t))) fail('Filen mangler kategorier.');
  const assets = list(s.assets, 'aktiver', (a, i) => ({ id: filled(a.id, 'aktiver'), name: filled(a.name, 'aktiver'), openingQty: num(a.openingQty, 'aktiver', -Infinity),
    ...(a.type === undefined ? {} : { type: oneOf(a.type, TYPES.map(([id]) => id), 'aktiver') }), ...(a.ticker ? { ticker: text(a.ticker, 'aktiver') } : {}), ...(a.xetra ? { xetra: xetraCode(a.xetra) ?? fail('Ugyldig kurskode i aktiver.') } : {}),
    ...(a.xetra && a.quote ? { quote: validSymbol(a.quote.symbol) && CURRENCIES.includes(a.quote.currency) ? { symbol: a.quote.symbol, currency: a.quote.currency } : fail('Ugyldig kurskilde i aktiver.') } : {}),
    ...(a.openingCost === undefined || a.openingCost === null ? {} : { openingCost: int(a.openingCost, 'aktiver') }),
    slot: Number.isInteger(a.slot) && a.slot >= 0 ? a.slot : i }));
  const assetIds = ids(assets, 'aktiver');
  const recurring = list(s.recurring, 'faste posteringer', (r) => {
    const w = 'faste posteringer';
    return {
      id: filled(r.id, w), name: filled(r.name, w), type: oneOf(r.type, type, w), amount: int(r.amount, w), categoryId: oneOf(r.categoryId, cats, w),
      every: oneOf(r.every, [1, 3, 12], w), day: oneOf(r.day, Array.from({ length: 31 }, (_, i) => i + 1), w), active: r.active === true, nextDate: date(r.nextDate, w),
    };
  });
  ids(recurring, 'faste posteringer');
  const transactions = list(s.transactions, 'posteringer', (t) => {
    const w = 'posteringer';
    return {
      id: filled(t.id, w), date: date(t.date, w), type: oneOf(t.type, type, w), amount: int(t.amount, w), categoryId: oneOf(t.categoryId, cats, w), note: text(t.note ?? '', w),
      ...(t.recurringId ? { recurringId: text(t.recurringId, w) } : {}),
    };
  });
  ids(transactions, 'posteringer');
  const trades = list(s.trades, 'handler', (t) => ({
    id: filled(t.id, 'handler'), assetId: oneOf(t.assetId, assetIds, 'handler'), date: date(t.date, 'handler'), type: oneOf(t.type, ['buy', 'sell', 'dividend'], 'handler'),
    qty: num(t.qty, 'handler'), price: int(t.price, 'handler'), fee: int(t.fee ?? 0, 'handler'),
    ...(t.type === 'dividend' ? { amount: int(t.amount, 'handler') } : {}), ...(t.settled === true ? { settled: true } : {}),
  }));
  ids(trades, 'handler');

  const w = 'månedsopsparing';
  const items = s.plan ? list(s.plan.items, w, (i) => ({ assetId: text(i.assetId, w), amount: int(i.amount, w, 1) })).filter((i) => assetIds.includes(i.assetId)) : [];
  const plan = items.length ? { plan: { day: oneOf(s.plan.day, Array.from({ length: 31 }, (_, i) => i + 1), w), next: date(s.plan.next, w), items } } : {};

  return {
    exported: date(file.exported, 'filens dato'),
    state: {
      version: 1, demo: s.demo === true, touched: true, theme: oneOf(s.theme, themeIds, 'tema'),
      openingCash: int(s.openingCash, 'kontanter', -Number.MAX_SAFE_INTEGER),
      categories, assets, recurring, transactions, trades, ...plan,
      budgets: list(s.budgets, 'budgetter', (b) => ({ month: month(b.month, 'budgetter'), categoryId: oneOf(b.categoryId, cats, 'budgetter'), amount: int(b.amount, 'budgetter') })),
      prices: list(s.prices, 'kurser', (p) => ({ assetId: oneOf(p.assetId, assetIds, 'kurser'), date: date(p.date, 'kurser'), price: int(p.price, 'kurser') })),
    },
  };
}

export function csvCell(v) {
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v; // regneark må ikke tolke tekst som formler
  return /[";\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** CSV til dansk Excel/Numbers: semikolon, decimalkomma og BOM. */
export function toCsv(state) {
  const names = Object.fromEntries(state.categories.map((c) => [c.id, c.name]));
  const saving = new Set(state.categories.filter((c) => c.saving).map((c) => c.id));
  const amount = (t) => `${t.type === 'income' ? '' : '-'}${Math.floor(t.amount / 100)},${String(t.amount % 100).padStart(2, '0')}`;
  const rows = [...state.transactions].sort((a, b) => a.date.localeCompare(b.date))
    .map((t) => [t.date, t.type === 'income' ? 'Indtægt' : saving.has(t.categoryId) ? 'Opsparing' : 'Udgift', csvCell(names[t.categoryId]), csvCell(t.note || ''), amount(t)].join(';'));
  return `\ufeff${['Dato;Type;Kategori;Note;Beløb', ...rows].join('\r\n')}\r\n`;
}

const REMIND_AFTER_DAYS = 14;
/** Påmind kun om egne tal, der er ændret siden sidste backup, og højst hver 14. dag. */
export function needsBackup(state, today) {
  if (state.demo || !state.unsaved) return false;
  if (!state.lastBackup) return true;
  return (toDate(today) - toDate(state.lastBackup)) / 864e5 >= REMIND_AFTER_DAYS;
}
