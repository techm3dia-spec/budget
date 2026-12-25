// Rene beregninger. Alle beløb og kurser er hele ører.
import { addDays, addMonths, dayIn, daysInMonth, monthEnd, monthOf } from './dates.js';

const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);
const signed = (t) => (t.type === 'income' ? t.amount : -t.amount);
const tradeValue = (t) => Math.round(t.qty * t.price);

function tradeCash(t) {
  if (t.type === 'buy') return -tradeValue(t) - (t.fee || 0);
  return tradeValue(t) - (t.fee || 0);
}

export function cashAt(state, date) {
  return state.openingCash
    + sum(state.transactions.filter((t) => t.date <= date), signed)
    + sum(state.trades.filter((t) => t.date <= date), tradeCash);
}

export function qtyAt(state, asset, date) {
  const traded = sum(
    state.trades.filter((t) => t.assetId === asset.id && t.date <= date),
    (t) => (t.type === 'buy' ? t.qty : -t.qty),
  );
  return Math.max(0, Number((asset.openingQty + traded).toFixed(8)));
}

/** Seneste kurs på datoen. Før første registrering bruges den første kendte kurs. */
export function priceAt(state, assetId, date) {
  let latest = null;
  let first = null;
  for (const p of state.prices) {
    if (p.assetId !== assetId) continue;
    if (!first || p.date < first.date) first = p;
    if (p.date <= date && (!latest || p.date > latest.date)) latest = p;
  }
  return (latest || first)?.price ?? 0;
}

export const assetValue = (state, asset, date) => Math.round(qtyAt(state, asset, date) * priceAt(state, asset.id, date));
export const portfolioAt = (state, date) => sum(state.assets, (a) => assetValue(state, a, date));
export const wealthAt = (state, date) => cashAt(state, date) + portfolioAt(state, date);

/** Et budget gælder, indtil en senere måned får sit eget. */
export function budgetFor(state, month, categoryId) {
  let best = null;
  for (const b of state.budgets) {
    if (b.categoryId === categoryId && b.month <= month && (!best || b.month > best.month)) best = b;
  }
  return best ? best.amount : 0;
}

export function nextOccurrence(r, date) {
  return dayIn(addMonths(monthOf(date), r.every), r.day);
}

/** Bogfører forfaldne faste posteringer. Returnerer en ny state, eller den samme hvis intet er forfaldent. */
export function postDue(state, date) {
  if (!state.recurring.some((r) => r.active && r.nextDate <= date)) return state;
  const transactions = [...state.transactions];
  const recurring = state.recurring.map((r) => {
    if (!r.active) return r;
    let next = r.nextDate;
    while (next <= date) {
      transactions.push({
        id: `${r.id}:${next}`, date: next, type: r.type, amount: r.amount,
        categoryId: r.categoryId, note: r.name, recurringId: r.id,
      });
      next = nextOccurrence(r, next);
    }
    return { ...r, nextDate: next };
  });
  return { ...state, transactions, recurring };
}

export function upcoming(state, from, to) {
  const out = [];
  for (const r of state.recurring) {
    if (!r.active) continue;
    for (let d = r.nextDate; d <= to; d = nextOccurrence(r, d)) if (d > from) out.push({ ...r, date: d });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount);
}

export function budgetStatus(state, date) {
  const month = monthOf(date);
  const spentBy = {};
  const flexibleBy = {}; // uden faste posteringer
  for (const t of state.transactions) {
    if (t.type === 'expense' && monthOf(t.date) === month && t.date <= date) {
      spentBy[t.categoryId] = (spentBy[t.categoryId] || 0) + t.amount;
      if (!t.recurringId) flexibleBy[t.categoryId] = (flexibleBy[t.categoryId] || 0) + t.amount;
    }
  }
  const rows = state.categories.filter((c) => c.type === 'expense').map((c) => {
    const budget = budgetFor(state, month, c.id);
    const spent = spentBy[c.id] || 0;
    return { ...c, budget, spent, left: budget - spent, flexible: flexibleBy[c.id] || 0 };
  });
  const budget = sum(rows, (r) => r.budget);
  const spent = sum(rows, (r) => r.spent);
  const due = sum(upcoming(state, date, monthEnd(month)).filter((r) => r.type === 'expense'), (r) => r.amount);
  const daysLeft = daysInMonth(month) - Number(date.slice(8)) + 1; // inkl. i dag
  const left = budget - spent;
  return { rows, budget, spent, left, due, daysLeft, perDay: Math.max(0, Math.floor((left - due) / daysLeft)) };
}

export function allocation(state, date) {
  const total = portfolioAt(state, date);
  return state.assets
    .map((a) => ({ id: a.id, name: a.name, slot: a.slot, value: assetValue(state, a, date) }))
    .filter((a) => a.value > 0)
    .map((a) => ({ ...a, share: a.value / total }))
    .sort((a, b) => b.value - a.value);
}

const change = (now, before) => ({ amount: now - before, pct: before > 0 ? (now - before) / before : null });

export function overview(state, date) {
  const month = monthOf(date);
  const prevEnd = monthEnd(addMonths(month, -1));
  const portfolio = portfolioAt(state, date);
  const wealth = wealthAt(state, date);
  const netBought = sum(
    state.trades.filter((t) => t.date > prevEnd && t.date <= date),
    (t) => (t.type === 'buy' ? tradeValue(t) : -tradeValue(t)),
  );
  const history = [];
  for (let i = -11; i < 0; i++) {
    const d = monthEnd(addMonths(month, i));
    history.push({ date: d, value: wealthAt(state, d) });
  }
  history.push({ date, value: wealth });
  return {
    wealth,
    portfolio,
    cash: cashAt(state, date),
    change: change(wealth, wealthAt(state, prevEnd)),
    marketGain: portfolio - portfolioAt(state, prevEnd) - netBought,
    history,
    budget: budgetStatus(state, date),
    allocation: allocation(state, date),
    upcoming: upcoming(state, date, addDays(date, 31)),
    recent: state.transactions.filter((t) => t.date <= date)
      .sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5),
  };
}
