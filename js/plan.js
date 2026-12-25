// Månedsopsparing: foreslår de faste køb, når dagen er nået. Rene funktioner; brugeren godkender altid selv.
import { addDays, addMonths, dayIn, monthOf } from './dates.js';
import { priceAt } from './calc.js';
import { lastPriceDate, setPrices } from './invest.js';

export const planItems = (state) => (state.plan?.items ?? []).filter((i) => state.assets.some((a) => a.id === i.assetId));
export const planDue = (state, today) => planItems(state).length > 0 && state.plan.next <= today;
export const advance = (plan) => ({ ...plan, next: dayIn(addMonths(monthOf(plan.next), 1), plan.day) });

/** Planlægger køb af en ny fond. Fonden oprettes med antal 0, så hverken formue eller kontanter ændres. */
export function planFund(state, { id, name, xetra, amount, next }) {
  let slot = 0; // fast farveplads pr. aktiv
  while (state.assets.some((a) => a.slot === slot)) slot++;
  const asset = { id, name, type: 'etf', openingQty: 0, slot, ...(xetra ? { xetra } : {}) };
  const plan = state.plan ?? { day: Number(next.slice(8)), next, items: [] };
  return { ...state, assets: [...state.assets, asset], plan: { ...plan, items: [...plan.items, { assetId: id, amount }] } };
}
/** Fonde i planen, der aldrig er købt. */
export const onlyPlanned = (state, assetId) => planItems(state).some((i) => i.assetId === assetId) && !state.trades.some((t) => t.assetId === assetId);

/** Køb til første kurs på eller lige efter købsdagen. Findes den ikke, bruges den seneste kurs, og estimated er true. */
export function proposal(state) {
  const { next } = state.plan;
  return planItems(state).map(({ assetId, amount }) => {
    const traded = state.prices.filter((p) => p.assetId === assetId && p.date >= next && p.date <= addDays(next, 6) && p.price > 0)
      .reduce((m, p) => (!m || p.date < m.date ? p : m), null);
    const price = traded?.price ?? priceAt(state, assetId, next);
    return {
      assetId, name: state.assets.find((a) => a.id === assetId).name, amount, price, date: traded?.date ?? next, estimated: !traded,
      qty: price > 0 ? Math.floor((amount / price) * 1e4) / 1e4 : 0,
    };
  });
}

/** Bogfører købene og går videre til næste måned. rows: [{ assetId, date, qty, price }]; antal 0 springes over. */
export function approve(state, rows, settled) {
  const { next } = state.plan;
  const trades = rows.filter((r) => r.qty > 0).map((r) => ({
    id: `plan:${next}:${r.assetId}`, assetId: r.assetId, date: r.date, type: 'buy', qty: r.qty, price: r.price, fee: 0, ...(settled ? { settled: true } : {}),
  }));
  const ids = new Set(trades.map((t) => t.id));
  const fresh = trades.filter((t) => t.date > lastPriceDate(state, t.assetId)).map(({ assetId, date, price }) => ({ assetId, date, price }));
  return setPrices({ ...state, trades: [...state.trades.filter((t) => !ids.has(t.id)), ...trades], plan: advance(state.plan) }, fresh);
}

/** Fjerner et slettet aktiv fra planen. En tom plan forsvinder. */
export function withoutAsset(state, assetId) {
  if (!state.plan) return state;
  const items = state.plan.items.filter((i) => i.assetId !== assetId);
  const { plan, ...rest } = state;
  return items.length ? { ...rest, plan: { ...plan, items } } : rest;
}
