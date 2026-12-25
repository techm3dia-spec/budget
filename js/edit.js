// Alle redigeringsark.
import * as store from './store.js';
import { addMonths, dayIn, monthOf, today } from './dates.js';
import { budgetFor, cashAt, priceAt, qtyAt } from './calc.js';
import { inputNumber } from './format.js';
import { confirmSheet, formSheet } from './sheet.js';
import { emptyState, demoState } from './mock.js';
import { toast } from './dom.js';

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);
const money = (ore) => inputNumber(ore / 100);
const upsert = (list, item) => (list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item]);
const without = (list, id) => list.filter((x) => x.id !== id);
const options = (type) => store.get().categories.filter((c) => c.type === type).map((c) => [c.id, c.name]);

/** Den kategori, du oftest selv taster ind på. */
function mostUsed(type) {
  const n = {};
  for (const t of store.get().transactions) if (t.type === type && !t.recurringId) n[t.categoryId] = (n[t.categoryId] || 0) + 1;
  return Object.keys(n).sort((a, b) => n[b] - n[a])[0];
}

export function editTransaction(t, draft = {}) {
  const v = { type: 'expense', date: today(), note: '', ...t, ...draft };
  const cats = options(v.type);
  formSheet({
    title: t ? 'Rediger postering' : 'Ny postering',
    fields: [
      { name: 'amount', label: 'Beløb i kr.', kind: 'money', big: true, min: 1, value: v.amountText ?? (t ? money(t.amount) : '') },
      { name: 'type', label: 'Type', kind: 'choice', value: v.type, options: [['expense', 'Udgift'], ['income', 'Indtægt']],
        onchange: (type) => {
          const el = document.querySelector('#sheet form').elements;
          editTransaction(t, { type, categoryId: null, amountText: el.amount.value, note: el.note.value, date: el.date.value });
        } },
      { name: 'categoryId', label: 'Kategori', kind: 'choice', value: v.categoryId || mostUsed(v.type) || cats[0][0], options: cats },
      { name: 'note', label: 'Note', optional: true, value: v.note, placeholder: 'Valgfri' },
      { name: 'date', label: 'Dato', kind: 'date', value: v.date, max: today() },
    ],
    save: (o) => { store.update((s) => ({ ...s, transactions: upsert(s.transactions, { ...t, ...o, id: t?.id ?? uid() }) })); toast('Gemt'); },
    remove: t && (() => store.update((s) => ({ ...s, transactions: without(s.transactions, t.id) }))),
  });
}

export function editCash() {
  const now = cashAt(store.get(), today());
  formSheet({
    title: 'Kontanter',
    fields: [{ name: 'cash', label: 'Saldo på dine konti i dag, kr.', kind: 'money', big: true, value: money(now) }],
    // Rettelsen gælder også bagud, så den ikke ligner en gevinst i denne måned.
    save: ({ cash }) => store.update((s) => ({ ...s, openingCash: s.openingCash + cash - cashAt(s, today()) })),
  });
}

export function editBudget(c) {
  const month = monthOf(today());
  formSheet({
    title: c ? c.name : 'Ny kategori',
    fields: [
      { name: 'name', label: 'Navn', value: c?.name },
      { name: 'amount', label: 'Budget pr. måned, kr.', kind: 'money', min: 0, value: c ? money(budgetFor(store.get(), month, c.id)) : '' },
    ],
    save: ({ name, amount }) => store.update((s) => {
      const id = c?.id ?? uid();
      return {
        ...s,
        categories: upsert(s.categories, { id, name, type: 'expense' }),
        budgets: [...s.budgets.filter((b) => !(b.categoryId === id && b.month === month)), { month, categoryId: id, amount }],
      };
    }),
  });
}

export function editRecurring(r) {
  formSheet({
    title: r ? r.name : 'Ny fast udgift',
    fields: [
      { name: 'name', label: 'Navn', value: r?.name },
      { name: 'amount', label: 'Beløb i kr.', kind: 'money', min: 1, value: r ? money(r.amount) : '' },
      { name: 'categoryId', label: 'Kategori', kind: 'choice', value: r?.categoryId ?? 'bolig', options: options(r?.type ?? 'expense') },
      { name: 'every', label: 'Interval', kind: 'choice', value: String(r?.every ?? 1), options: [['1', 'Månedlig'], ['3', 'Kvartal'], ['12', 'Årlig']] },
      { name: 'nextDate', label: 'Næste betaling', kind: 'date', min: today(), value: r?.nextDate ?? dayIn(addMonths(monthOf(today()), 1), 1) },
    ],
    save: (o) => store.update((s) => ({
      ...s,
      recurring: upsert(s.recurring, {
        type: 'expense', active: true, ...r, ...o, id: r?.id ?? uid(), every: Number(o.every),
        day: r && o.nextDate === r.nextDate ? r.day : Number(o.nextDate.slice(8)),
      }),
    })),
    remove: r && (() => store.update((s) => ({ ...s, recurring: without(s.recurring, r.id) }))),
  });
}

export function editAsset(a) {
  const s0 = store.get();
  formSheet({
    title: a ? a.name : 'Nyt aktiv',
    fields: [
      { name: 'name', label: 'Navn', value: a?.name, placeholder: 'F.eks. en aktie eller fond' },
      { name: 'price', label: 'Aktuel kurs, kr.', kind: 'money', min: 0, value: a ? money(priceAt(s0, a.id, today())) : '' },
      { name: 'qty', label: 'Antal', kind: 'number', min: 0, value: a ? inputNumber(qtyAt(s0, a, today())) : '' },
    ],
    save: ({ name, price, qty }) => store.update((s) => {
      const date = today();
      const id = a?.id ?? uid();
      const opening = a?.openingQty ?? 0;
      // Antal rettes bagud og påvirker ikke kontanter. Kursen gælder fra i dag.
      const openingQty = a && qty === qtyAt(s, a, date) ? opening
        : qty - s.trades.reduce((n, t) => (t.assetId !== id ? n : n + (t.type === 'buy' ? t.qty : -t.qty)), 0);
      let slot = a?.slot ?? 0; // fast farveplads pr. aktiv
      while (!a && s.assets.some((x) => x.slot === slot)) slot++;
      return {
        ...s,
        assets: upsert(s.assets, { id, name, openingQty, slot }),
        prices: a && price === priceAt(s, id, date) ? s.prices
          : [...s.prices.filter((p) => !(p.assetId === id && p.date === date)), { assetId: id, date, price }],
      };
    }),
    remove: a && (() => store.update((s) => {
      const next = { ...s, assets: without(s.assets, a.id), prices: s.prices.filter((p) => p.assetId !== a.id), trades: s.trades.filter((t) => t.assetId !== a.id) };
      return { ...next, openingCash: next.openingCash + cashAt(s, today()) - cashAt(next, today()) };
    })),
  });
}

export const clearAll = () => confirmSheet('Start med dine egne tal?',
  'Alle posteringer, budgetter, faste udgifter og aktiver på denne telefon slettes. Det kan ikke fortrydes.',
  'Slet og start forfra', () => { store.replace({ ...emptyState(), theme: store.get().theme }); toast('Appen er nulstillet'); });

export const restoreDemo = () => confirmSheet('Gendan demodata?',
  'Alt, du selv har indtastet, slettes og erstattes af eksempler. Det kan ikke fortrydes.',
  'Slet og gendan demo', () => { store.replace({ ...demoState(today()), theme: store.get().theme }); toast('Demodata er gendannet'); });

export const setTheme = (theme) => store.replace({ ...store.get(), theme });
