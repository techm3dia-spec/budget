// Demodata: 12 måneders historik frem til i dag. Navne, kurser og beløb er opdigtede.
import { addMonths, dayIn, monthEnd, monthOf } from './dates.js';
import { postDue, priceAt } from './calc.js';

const CATEGORIES = [
  ['bolig', 'Bolig', 10200],
  ['dagligvarer', 'Mad og dagligvarer', 4200],
  ['transport', 'Transport', 1500],
  ['cafe', 'Restaurant og café', 1400],
  ['fritid', 'Fritid og tøj', 1800],
  ['forsikring', 'Forsikring og a-kasse', 1000],
  ['abonnement', 'Abonnementer', 1000],
  ['opsparing', 'Opsparing', 3000],
];

const categories = () => [
  ...CATEGORIES.map(([id, name]) => ({ id, name, type: 'expense', ...(id === 'opsparing' ? { saving: true } : {}) })),
  { id: 'loen', name: 'Løn', type: 'income' },
  { id: 'indtaegt', name: 'Anden indtægt', type: 'income' },
];

export const emptyState = () => ({
  version: 1, demo: false, theme: 'dark', openingCash: 0,
  categories: categories(), budgets: [], recurring: [], transactions: [], assets: [], trades: [], prices: [],
});

const RECURRING = [
  ['Løn', 'loen', 32400, 1],
  ['Husleje', 'bolig', 9450, 1],
  ['Fast opsparing', 'opsparing', 2500, 1],
  ['Pendlerkort', 'transport', 680, 1],
  ['Indboforsikring', 'forsikring', 412, 2],
  ['El og varme', 'bolig', 620, 3],
  ['A-kasse', 'forsikring', 545, 5],
  ['Internet', 'abonnement', 249, 10],
  ['Mobil', 'abonnement', 129, 12],
  ['Streaming', 'abonnement', 238, 18],
  ['Fitness', 'abonnement', 299, 28],
];

// [dage i måneden, tekster, kategori, min. kr., maks. kr.]
const SPENDING = [
  [[2, 5, 8, 11, 14, 17, 20, 23, 26, 29], ['Supermarked', 'Ugeindkøb', 'Bager', 'Grønthandler'], 'dagligvarer', 140, 590],
  [[6, 13, 19, 24, 27], ['Frokost ude', 'Kaffe', 'Aftensmad ude', 'Takeaway'], 'cafe', 65, 420],
  [[9, 21], ['Tankstation', 'Togbillet'], 'transport', 160, 480],
  [[7, 16, 25], ['Tøj', 'Biograf', 'Bøger', 'Gave'], 'fritid', 130, 720],
];

// [id, navn, type, ticker, købskurs, startkurs, antal, kursforløb]. Kursforløb: 12 månedsslutninger og i dag, relativt til startkursen.
const ASSETS = [
  ['verden', 'Globalt aktieindeks', 'etf', 'VERDEN', 690, 720, 118, [1, 1.02, 0.99, 0.95, 0.97, 1.01, 1.04, 1.06, 1.05, 1.08, 1.1, 1.09, 1.115]],
  ['danske', 'Danske aktier', 'aktie', 'DANSKE', 192, 186, 240, [1, 0.98, 1.01, 0.96, 0.93, 0.95, 0.99, 0.97, 1, 1.02, 0.99, 1.01, 1.03]],
  ['obligationer', 'Obligationsfond', 'rente', 'OBLIG', 105.5, 104, 310, [1, 1, 1.01, 1.01, 1, 1.01, 1.02, 1.02, 1.02, 1.03, 1.03, 1.03, 1.035]],
  ['krypto', 'Krypto', 'krypto', 'KRYPTO', 355000, 412000, 0.035, [1, 1.12, 0.94, 0.88, 1.02, 1.15, 1.09, 1.21, 1.13, 1.05, 1.18, 1.1, 1.07]],
];

function random(seed) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

export function demoState(date) {
  const month = monthOf(date);
  const start = addMonths(month, -11);
  const state = { ...emptyState(), demo: true, demoDate: date, touched: false, openingCash: 4860000 };

  state.budgets = CATEGORIES.map(([categoryId, , amount]) => ({ month: start, categoryId, amount: amount * 100 }));
  state.recurring = RECURRING.map(([name, categoryId, amount, day], i) => ({
    id: `fast-${i}`, name, categoryId, amount: amount * 100, day, every: 1, active: true,
    type: categoryId === 'loen' ? 'income' : 'expense', nextDate: dayIn(start, day),
  }));

  const rnd = random(48271);
  for (let m = 0; m < 12; m++) {
    for (const [days, notes, categoryId, min, max] of SPENDING) {
      for (const day of days) {
        const note = notes[Math.floor(rnd() * notes.length)];
        const amount = Math.round((min + rnd() * (max - min)) * 20) * 5;
        const d = dayIn(addMonths(start, m), day);
        if (d <= date) state.transactions.push({ id: `demo-${m}-${categoryId}-${day}`, date: d, type: 'expense', amount, categoryId, note });
      }
    }
  }

  for (const [id, name, type, ticker, bought, base, openingQty, path] of ASSETS) {
    state.assets.push({ id, name, type, ticker, openingQty, openingCost: Math.round(bought * 100), slot: state.assets.length });
    path.forEach((f, i) => {
      const end = i === 12 ? date : monthEnd(addMonths(month, i - 12));
      // Ugentlige kurser mellem månedsslutningerne, med lidt udsving.
      if (i) {
        for (const day of [7, 14, 21]) {
          const d = dayIn(addMonths(month, i - 12), day);
          const between = path[i - 1] + (f - path[i - 1]) * (day / 30);
          if (d < end) state.prices.push({ assetId: id, date: d, price: Math.round(base * between * (1 + (rnd() - 0.5) * 0.025) * 100) });
        }
      }
      state.prices.push({ assetId: id, date: end, price: Math.round(base * f * 100) });
    });
  }
  for (let m = 0; m < 12; m++) {
    const d = dayIn(addMonths(start, m), 5);
    if (d > date) continue;
    for (const [assetId, qty] of [['verden', 6], ['danske', 8]]) {
      state.trades.push({ id: `handel-${m}-${assetId}`, assetId, date: d, type: 'buy', qty, price: priceAt(state, assetId, d), fee: 0 });
    }
  }
  const extra = [
    { id: 'udbytte', assetId: 'danske', date: dayIn(addMonths(start, 3), 20), type: 'dividend', qty: 0, price: 0, fee: 0, amount: 186000 },
    { id: 'salg', assetId: 'obligationer', date: dayIn(addMonths(start, 7), 10), type: 'sell', qty: 40, fee: 2900 },
  ];
  for (const t of extra) if (t.date <= date) state.trades.push({ ...t, price: t.price ?? priceAt(state, t.assetId, t.date) });
  return postDue(state, date);
}
