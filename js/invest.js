// Rene beregninger for porteføljen. Kurser og beløb er hele ører, antal kan have decimaler.
import { assetValue, portfolioAt, priceAt, qtyAt } from './calc.js';
import { addDays, addMonths, dayIn, iso, monthOf, toDate } from './dates.js';

/** Rækkefølgen bestemmer farven i fordelingen. */
export const TYPES = [['aktie', 'Aktie'], ['etf', 'ETF/fond'], ['krypto', 'Krypto'], ['rente', 'Kontanter/rente'], ['andet', 'Andet']];
export const typeName = (type) => (TYPES.find(([id]) => id === type) || TYPES.at(-1))[1];
const typeOf = (a) => (TYPES.some(([id]) => id === a.type) ? a.type : 'andet');
const sum = (list, f) => list.reduce((n, x) => n + f(x), 0);

const tradesOf = (state, assetId, date = '9999') => state.trades
  .filter((t) => t.assetId === assetId && t.date <= date)
  .sort((a, b) => a.date.localeCompare(b.date) || (b.type === 'buy') - (a.type === 'buy'));

/**
 * Beholdning og afkast efter gennemsnitsmetoden. Købsgebyrer indgår i købssummen, salgsgebyrer trækkes fra gevinsten.
 * cost, avg, gain og pct er null, når købskursen ikke er kendt.
 */
export function position(state, asset, date) {
  let held = Math.max(0, asset.openingQty);
  let cost = held ? held * (asset.openingCost ?? NaN) : 0;
  let realized = 0;
  let dividends = 0;
  for (const t of tradesOf(state, asset.id, date)) {
    if (t.type === 'buy') {
      cost += t.qty * t.price + (t.fee || 0);
      held += t.qty;
    } else if (t.type === 'sell') {
      const sold = Math.min(held, t.qty);
      const soldCost = held ? (cost / held) * sold : 0;
      realized += t.qty * t.price - (t.fee || 0) - soldCost;
      cost -= soldCost;
      held -= sold;
      if (held < 1e-9) { held = 0; cost = 0; }
    } else dividends += t.amount;
  }
  const qty = qtyAt(state, asset, date);
  const value = assetValue(state, asset, date);
  const avg = qty > 0 && held > 0 && Number.isFinite(cost) ? cost / held : null;
  const total = avg === null ? (qty > 0 ? null : 0) : Math.round(avg * qty);
  const gain = total === null ? null : value - total;
  return {
    asset, type: typeOf(asset), qty, value, price: priceAt(state, asset.id, date), avg: avg === null ? null : Math.round(avg),
    cost: total, gain, pct: total > 0 ? gain / total : null, realized: Number.isFinite(realized) ? Math.round(realized) : null, dividends,
  };
}

/** Hele porteføljen. Urealiseret afkast omfatter kun aktiver med kendt købskurs; missing er antallet uden. */
export function portfolio(state, date) {
  const all = state.assets.map((a) => position(state, a, date));
  const value = sum(all, (p) => p.value);
  const held = all.filter((p) => p.qty > 0).map((p) => ({ ...p, share: value ? p.value / value : 0 })).sort((a, b) => b.value - a.value);
  const known = held.filter((p) => p.cost !== null);
  const cost = sum(known, (p) => p.cost);
  const gain = sum(known, (p) => p.gain);
  return {
    value, held, sold: all.filter((p) => p.qty <= 0), cost, gain, pct: cost > 0 ? gain / cost : null,
    known: known.length, missing: held.length - known.length, realized: sum(all, (p) => p.realized ?? 0), dividends: sum(all, (p) => p.dividends),
  };
}

export function byType(held) {
  return TYPES.map(([id, name], slot) => {
    const list = held.filter((p) => p.type === id);
    const complete = list.every((p) => p.cost !== null);
    const cost = complete ? sum(list, (p) => p.cost) : null;
    const gain = complete ? sum(list, (p) => p.gain) : null;
    return { id, name, slot, count: list.length, value: sum(list, (p) => p.value), share: sum(list, (p) => p.share), gain, pct: cost > 0 ? gain / cost : null };
  }).filter((t) => t.value > 0).sort((a, b) => b.value - a.value);
}

/** Kursudvikling i perioden (efter from, til og med to), renset for køb og salg. */
export function marketGain(state, from, to) {
  const bought = sum(state.trades.filter((t) => t.date > from && t.date <= to && t.type !== 'dividend'), (t) => (t.type === 'buy' ? 1 : -1) * Math.round(t.qty * t.price));
  return portfolioAt(state, to) - portfolioAt(state, from) - bought;
}

export const RANGES = [['1', '1 md.'], ['3', '3 md.'], ['12', '1 år'], ['alt', 'Alt']];
/** Værdi og købssum over tid, højst 60 punkter. Tom, når der endnu kun er kurser fra én dag. */
export function history(state, date, range) {
  const first = [...state.trades, ...state.prices].reduce((m, x) => (x.date < m ? x.date : m), date);
  const wanted = range === 'alt' ? first : dayIn(addMonths(monthOf(date), -Number(range)), Number(date.slice(8)));
  const from = wanted > first ? wanted : first;
  const days = Math.round((toDate(date) - toDate(from)) / 864e5);
  if (days < 1) return [];
  const n = Math.min(60, days);
  return Array.from({ length: n + 1 }, (_, i) => {
    const d = i === n ? date : addDays(from, Math.round((i * days) / n));
    const p = portfolio(state, d);
    return { date: d, value: p.value, cost: p.missing ? null : p.cost };
  });
}

/** Laveste beholdning nogensinde. Bruges til at afvise salg af mere, end man ejede på datoen. */
function lowest(state, assetId) {
  let n = state.assets.find((a) => a.id === assetId)?.openingQty ?? 0;
  let low = n;
  for (const t of tradesOf(state, assetId)) {
    if (t.type === 'buy') n += t.qty;
    if (t.type === 'sell') n -= t.qty;
    low = Math.min(low, n);
  }
  return low;
}
export const oversold = (before, after, assetId) => { const low = lowest(after, assetId); return low < -1e-9 && low < lowest(before, assetId) - 1e-9; };

export const lastPriceDate = (state, assetId) => state.prices.reduce((m, p) => (p.assetId === assetId && p.date > m ? p.date : m), '');

/** Indsætter kurser. En ny kurs på samme dato erstatter den gamle. */
export function setPrices(state, list) {
  const key = (p) => `${p.assetId}|${p.date}`;
  const map = new Map(list.map(({ assetId, date, price }) => [key({ assetId, date }), { assetId, date, price }]));
  return { ...state, prices: [...state.prices.filter((p) => !map.has(key(p))), ...map.values()] };
}

/** Læser "2026-12-25", "25-12-2026", "25/12/2026" og "25.12.2026". Returnerer null ved ugyldig dato. */
export function parseDate(text) {
  const s = String(text).trim().slice(0, 10);
  const dk = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  const v = dk ? `${dk[3]}-${dk[2].padStart(2, '0')}-${dk[1].padStart(2, '0')}` : s;
  return /^(19|20|21)\d\d-\d\d-\d\d$/.test(v) && iso(toDate(v)) === v ? v : null;
}
