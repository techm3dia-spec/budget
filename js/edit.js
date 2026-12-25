// Alle redigeringsark.
import * as store from './store.js';
import { addMonths, dayIn, monthOf, today } from './dates.js';
import { budgetFor, cashAt, categoryUse, deleteCategory, keepCash, setBudget } from './calc.js';
import { krExact, monthYear } from './format.js';
import { confirmSheet, formSheet, holdSheet, openSheet } from './sheet.js';
import { emptyState, demoState } from './mock.js';
import { h, toast } from './dom.js';
import { receiptBlock, scanButtons } from './receipt-view.js';
import { readReceipt, saveReceipt } from './receipts.js';
import { money, norm, uid, upsert, without } from './util.js';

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
  const typed = () => { const el = document.querySelector('#sheet form').elements; return { amountText: el.amount.value, note: el.note.value, date: el.date.value }; };
  const again = (next) => editTransaction(t, next);
  const top = h('div', { class: 'scan' }, v.receipt ? receiptBlock(v.receipt) : !t && scanButtons(typed, again));
  if (t && !v.receipt) readReceipt(t.id).then((r) => { if (r) top.replaceChildren(receiptBlock(r)); }).catch(console.error);
  const fields = {
    amount: { name: 'amount', label: 'Beløb i kr.', kind: 'money', big: true, min: 1, value: v.amountText ?? (t ? money(t.amount) : '') },
    type: { name: 'type', label: 'Type', kind: 'choice', value: v.type, options: [['expense', 'Udgift'], ['income', 'Indtægt']],
      onchange: (type) => again({ type, categoryId: null, receipt: v.receipt, ...typed() }) },
    category: { name: 'categoryId', label: 'Kategori', kind: 'choice', value: v.categoryId || mostUsed(v.type) || cats[0][0], options: cats },
    note: { name: 'note', label: v.receipt ? 'Butik eller note' : 'Note', optional: true, value: v.note, placeholder: 'Valgfri', maxlength: 200 },
    date: { name: 'date', label: 'Dato', kind: 'date', value: v.date, max: today() },
  };
  const form = formSheet({
    title: t ? 'Rediger postering' : 'Ny postering',
    top, sticky: Boolean(v.receipt), saveLabel: v.receipt && !t ? 'Godkend og gem' : 'Gem',
    // Efter en scanning står det aflæste øverst, så det kan tjekkes uden at rulle.
    fields: (v.receipt ? ['amount', 'note', 'date', 'category', 'type'] : ['amount', 'type', 'category', 'note', 'date']).map((k) => fields[k]),
    save: (o) => {
      const id = t?.id ?? uid();
      store.update((s) => ({ ...s, transactions: upsert(s.transactions, { ...t, ...o, id }) }));
      toast('Gemt');
      if (v.receipt && !t) {
        saveReceipt(id, { image: v.receipt.image, items: v.receipt.items })
          .catch((e) => { console.error(e); toast('Posteringen er gemt, men billedet kunne ikke gemmes.'); });
      }
    },
    remove: t && (() => {
      confirmSheet('Slet postering?', `${t.note || 'Posteringen'} på ${krExact(t.amount)} slettes. Det kan ikke fortrydes.`, 'Slet postering',
        () => { store.update((s) => ({ ...s, transactions: without(s.transactions, t.id) })); toast('Postering slettet'); });
      return true;
    }),
  });
  if (v.receipt || v.amountText) holdSheet();
  if (v.receipt && !v.amountText) form.elements.amount.focus();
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

export function editCategory(c, month) {
  const now = store.get();
  const name = monthYear(`${month}-01`);
  formSheet({
    title: c ? 'Rediger kategori' : 'Ny kategori',
    fields: [
      { name: 'name', label: 'Navn', value: c?.name, placeholder: 'F.eks. Mad og dagligvarer' },
      { name: 'amount', label: 'Budgetmål pr. måned, kr.', kind: 'money', min: 0, value: c ? money(budgetFor(now, month, c.id)) : '' },
      { name: 'scope', label: 'Budgetmålet gælder', kind: 'choice', value: 'frem', options: [['frem', `Fra ${name}`], ['kun', `Kun ${name}`]] },
      { name: 'kind', label: 'Type', kind: 'choice', value: c?.saving ? 'saving' : 'spend', options: [['spend', 'Forbrug'], ['saving', 'Opsparing']],
        hint: 'Opsparing tæller i budgettet, men trækkes ikke fra din formue.' },
    ],
    save: (o) => {
      const s = store.get();
      const same = (x) => norm(x.name) === norm(o.name);
      if (s.categories.some((x) => x.type === 'expense' && x.id !== c?.id && same(x))) return 'Du har allerede en kategori med det navn.';
      const id = c?.id ?? uid();
      const category = { id, name: o.name, type: 'expense', ...(o.kind === 'saving' ? { saving: true } : {}) };
      // Uændret beløb: rør ikke budgetterne, så senere måneders egne mål bevares.
      const unchanged = c && o.amount === budgetFor(s, month, id);
      store.update((x) => {
        const next = keepCash(x, { ...x, categories: upsert(x.categories, category) }, today());
        return unchanged && o.scope === 'frem' ? next : setBudget(next, id, month, o.amount, o.scope === 'kun');
      });
      toast('Gemt');
      return undefined;
    },
    remove: c && (() => { removeCategory(c); return true; }),
    removeLabel: 'Slet kategori',
  });
}

function removeCategory(c) {
  const s = store.get();
  const others = s.categories.filter((x) => x.type === 'expense' && x.id !== c.id);
  const use = categoryUse(s, c.id);
  const run = (moveTo) => { store.update((x) => deleteCategory(x, c.id, moveTo, today())); toast('Kategorien er slettet'); };
  if (!others.length) {
    openSheet('Kan ikke slettes', h('p', { class: 'muted' }, 'Du skal have mindst én udgiftskategori. Opret en ny først, eller omdøb denne.'));
  } else if (!use.transactions && !use.recurring) {
    confirmSheet(`Slet ${c.name}?`, 'Kategorien bruges ikke af nogen posteringer. Dens budgetmål slettes også.', 'Slet kategori', () => run(others[0].id));
  } else {
    const count = [[use.transactions, 'postering', 'posteringer'], [use.recurring, 'fast udgift', 'faste udgifter']]
      .filter(([n]) => n).map(([n, one, many]) => `${n} ${n === 1 ? one : many}`).join(' og ');
    formSheet({
      title: `Slet ${c.name}?`,
      intro: `Kategorien har ${count}. De bliver ikke slettet, men flyttes til den kategori, du vælger. Budgetmålet slettes. Det kan ikke fortrydes.`,
      fields: [{ name: 'moveTo', label: 'Flyt til', kind: 'choice', value: others[0].id, options: others.map((x) => [x.id, x.name]) }],
      saveLabel: 'Flyt og slet', danger: true,
      save: ({ moveTo }) => run(moveTo),
    });
  }
}

export function editRecurring(r) {
  formSheet({
    title: r ? 'Ret fast postering' : 'Ny fast udgift',
    fields: [
      { name: 'name', label: 'Navn', value: r?.name },
      { name: 'amount', label: 'Beløb i kr.', kind: 'money', min: 1, value: r ? money(r.amount) : '' },
      { name: 'categoryId', label: 'Kategori', kind: 'choice', value: r?.categoryId ?? options('expense')[0][0], options: options(r?.type ?? 'expense') },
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
    remove: r && (() => {
      confirmSheet(`Slet ${r.name}?`, 'Den faste postering stopper. Det, der allerede er bogført, bliver stående.', 'Slet fast postering',
        () => { store.update((s) => ({ ...s, recurring: without(s.recurring, r.id) })); toast('Fast postering slettet'); });
      return true;
    }),
  });
}

export const clearAll = () => confirmSheet('Start med dine egne tal?',
  'Alle posteringer, budgetter, faste udgifter og aktiver på denne telefon slettes. Det kan ikke fortrydes.',
  'Slet og start forfra', () => { store.replace({ ...emptyState(), theme: store.get().theme }); toast('Appen er nulstillet'); });

export const restoreDemo = () => confirmSheet('Gendan demodata?',
  'Alt, du selv har indtastet, slettes og erstattes af eksempler. Det kan ikke fortrydes.',
  'Slet og gendan demo', () => { store.replace({ ...demoState(today()), theme: store.get().theme }); toast('Demodata er gendannet'); });

export const setTheme = (theme) => store.replace({ ...store.get(), theme });
