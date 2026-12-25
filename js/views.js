import { h, icon } from './dom.js';
import { addMonths, monthEnd, monthOf, today } from './dates.js';
import { budgetStatus, filterTransactions, monthRange, overview } from './calc.js';
import { dayMonth, kr, krExact, monthShort, monthYear, percent } from './format.js';
import { lineChart } from './chart.js';
import { arrow, card, chips, link, row, tone } from './ui.js';
import { editAsset } from './invest-edit.js';
import * as edit from './edit.js';
import { needsBackup } from './backup.js';
import { editKey } from './receipt-view.js';
import { scanner, setScanner } from './receipts.js';
import { planNotice } from './plan-view.js';
import { OTHER_THEMES, THEMES } from './themes.js';
import { readBackup, saveBackup, saveCsv } from './files.js';

const top = (title) => h('div', { class: 'top' }, h('h1', null, title), h('span', { class: 'muted' }, monthYear(today())));
const names = (s) => Object.fromEntries(s.categories.map((c) => [c.id, c.name]));

/** Forbrug: gul fra 85 % af målet, rød over målet. Opsparing: grøn, når målet er nået. */
function progress(spent, budget, saving) {
  const ratio = budget > 0 ? spent / budget : spent > 0 ? Infinity : 0;
  if (saving) return budget > 0 && ratio >= 1 ? 'good' : '';
  return ratio > 1 ? 'crit' : ratio >= 0.85 ? 'warn' : '';
}
function meter(name, spent, budget, saving) {
  const width = budget > 0 ? Math.min(100, (spent / budget) * 100) : spent > 0 ? 100 : 0;
  return h('span', { class: `meter ${progress(spent, budget, saving)}`, role: 'img', 'aria-label': `${name}: ${kr(spent)} ${saving ? 'sparet op' : 'brugt'} af ${kr(budget)}` },
    h('i', { style: { width: `${width}%` } }));
}
const leftText = (n) => (n < 0 ? `${kr(-n)} over` : `${kr(n)} tilbage`);

function budgetCard(b, go) {
  if (!b.budget) {
    return card('Tilbage i budgettet', null, h('p', { class: 'muted' }, 'Sæt et månedligt beløb på dine kategorier for at se, hvad du har tilbage.'),
      h('button', { class: 'btn', onclick: () => go('budget') }, 'Sæt budget'));
  }
  // Kategorier over budget først, derefter dem med mest løbende forbrug (faste udgifter er ikke en advarsel værd).
  const shown = b.rows.filter((r) => !r.saving && (r.budget > 0 || r.spent > 0))
    .sort((x, y) => (y.left < 0) - (x.left < 0) || y.flexible - x.flexible).slice(0, 3);
  const days = b.daysLeft === 1 ? 'i dag' : `om dagen i ${b.daysLeft} dage`;
  return card(b.left < 0 ? 'Over budgettet' : 'Tilbage i budgettet', link('Budget', () => go('budget')),
    h('div', null, h('div', { class: 'figure num' }, kr(Math.abs(b.left))),
      h('p', { class: 'muted small' }, `${kr(b.spent)} brugt af ${kr(b.budget)}`)),
    meter('Hele budgettet', b.spent, b.budget),
    h('p', { class: 'small' }, b.due ? `Efter ${kr(b.due)} til faste udgifter og opsparing kan du bruge ` : 'Du kan bruge ', h('strong', { class: 'num' }, kr(b.perDay)), ` ${days}.`),
    h('div', { class: 'meters' }, shown.map((r) => h('div', null,
      h('div', { class: 'label' }, h('span', null, r.name), h('span', { class: 'muted num' }, leftText(r.left))),
      meter(r.name, r.spent, r.budget)))));
}

function portfolioCard(o, go) {
  if (!o.allocation.length) {
    return card('Portefølje', null, h('p', { class: 'muted' }, 'Tilføj dine aktier, fonde eller andre aktiver for at se fordelingen.'),
      h('button', { class: 'btn', onclick: () => editAsset() }, 'Tilføj aktiv'));
  }
  // Farven følger aktivet, ikke placeringen. De første fem får egen farve, resten samles.
  const own = o.allocation.filter((a) => a.slot < 5).map((a) => ({ ...a, color: `var(--s${a.slot + 1})` }));
  const rest = o.allocation.filter((a) => a.slot >= 5);
  if (rest.length) own.push({ name: 'Øvrige', color: 'var(--other)', value: rest.reduce((n, a) => n + a.value, 0), share: rest.reduce((n, a) => n + a.share, 0) });
  return card('Portefølje', link('Investeringer', () => go('invest')),
    h('div', null, h('div', { class: 'figure num' }, kr(o.portfolio)),
      h('p', { class: `small num ${tone(o.marketGain)}` }, arrow(o.marketGain), kr(o.marketGain, { plus: true }), h('span', { class: 'muted' }, ' i kursudvikling denne måned'))),
    h('div', { class: 'stack', 'aria-hidden': 'true' }, own.map((a) => h('i', { style: { flex: `${a.share} 1 0`, background: a.color } }))),
    h('table', { class: 'alloc', 'aria-label': 'Fordeling' }, h('tbody', null, own.map((a) => h('tr', null,
      h('td', null, h('i', { class: 'dot', style: { background: a.color } }), a.name),
      h('td', { class: 'num' }, kr(a.value)), h('td', { class: 'num' }, percent(a.share)))))));
}

function transactionRow(t, cats, year) {
  const amount = krExact(t.type === 'income' ? t.amount : -t.amount, { plus: true });
  return row(t.note || cats[t.categoryId], `${dayMonth(t.date)}${year ? ` ${t.date.slice(0, 4)}` : ''} · ${cats[t.categoryId]}`, h('span', { class: t.type === 'income' ? 'up' : '' }, amount), () => edit.editTransaction(t));
}

export function overviewView(s, go) {
  const o = overview(s, today());
  const cats = names(s);
  const d = o.change;
  const hasHistory = o.history.some((p) => p.value !== 0);
  return [
    top('Overblik'),
    s.demo && h('div', { class: 'demo' }, h('span', null, 'Du ser demodata'), h('button', { onclick: edit.clearAll }, 'Brug mine egne tal')),
    planNotice(s),
    needsBackup(s, today()) && h('div', { class: 'demo' },
      h('span', null, s.lastBackup ? `Sidste backup ${dayMonth(s.lastBackup)}` : 'Du har ingen backup'), h('button', { onclick: saveBackup }, 'Lav backup')),
    h('section', { class: 'hero', 'aria-label': 'Samlet formue' },
      h('span', { class: 'muted' }, 'Samlet formue'),
      h('div', { class: `total num ${kr(o.wealth).length > 14 ? 'long' : ''}` }, kr(o.wealth, { unit: false }), h('small', null, '\u00a0kr.')),
      h('div', { class: `delta num ${tone(d.amount)}` }, arrow(d.amount), kr(d.amount, { plus: true }),
        d.pct !== null && ` (${percent(d.pct, { plus: true })})`, h('span', { class: 'muted' }, ' denne måned')),
      h('div', { class: 'split' },
        h('button', { onclick: edit.editCash }, h('span', { class: 'muted small' }, 'Kontanter'), h('strong', { class: 'num' }, kr(o.cash))),
        h('button', { onclick: () => go('invest') }, h('span', { class: 'muted small' }, 'Investeringer'), h('strong', { class: 'num' }, kr(o.portfolio))))),
    !s.openingCash && !s.transactions.length && !s.trades.length && card('Start her', null,
      h('p', { class: 'muted' }, 'Skriv, hvad der står på dine konti i dag. Så er din formue rigtig fra første dag.'),
      h('button', { class: 'btn primary', onclick: edit.editCash }, 'Indtast saldo')),
    budgetCard(o.budget, go),
    portfolioCard(o, go),
    hasHistory && card('Formue, 12 måneder', null, lineChart(o.history, 'Formue over 12 måneder', [2, 5, 8, 11].map((i) => [i, i === 11 ? 'i dag' : monthShort(o.history[i].date)])),
      h('details', null, h('summary', null, 'Vis som tabel'), h('table', null, h('tbody', null,
        [...o.history].reverse().map((p) => h('tr', null, h('td', null, dayMonth(p.date)), h('td', { class: 'num' }, kr(p.value)))))))),
    o.upcoming.length > 0 && card('Kommende faste posteringer', null, h('ul', { class: 'list' }, o.upcoming.slice(0, 4).map((r) =>
      row(r.name, dayMonth(r.date), krExact(r.type === 'income' ? r.amount : -r.amount, { plus: true }), () => edit.editRecurring(s.recurring.find((x) => x.id === r.id)))))),
    card('Seneste posteringer', null, o.recent.length
      ? h('ul', { class: 'list' }, o.recent.map((t) => transactionRow(t, cats)))
      : h('p', { class: 'muted' }, 'Tryk på plus for at tilføje den første.')),
  ];
}

// Valgt måned og filter gælder, til man forlader fanen. `now` er måneden, da valget blev truffet.
const blank = () => ({ month: monthOf(today()), now: monthOf(today()), type: '', categoryId: '', text: '', all: false });
let picked = blank();
export const resetBudget = () => { picked = blank(); };

function monthPicker(s, rerender) {
  const { first, last } = monthRange(s, today());
  const now = monthOf(today());
  const step = (id, n, label, path) => h('button', {
    id, class: 'step', 'aria-label': label, disabled: n < 0 ? picked.month <= first : picked.month >= last,
    onclick: () => { picked.month = addMonths(picked.month, n); rerender(); document.getElementById(id)?.focus({ preventScroll: true }); },
  }, icon(path));
  return h('div', { class: 'months' },
    step('forrige', -1, 'Forrige måned', 'M15 5l-7 7 7 7'),
    h('div', { 'aria-live': 'polite' }, h('strong', null, monthYear(`${picked.month}-01`)),
      picked.month !== now && h('button', { class: 'now', onclick: () => { picked.month = now; rerender(); } }, 'Gå til denne måned')),
    step('naeste', 1, 'Næste måned', 'M9 5l7 7-7 7'));
}

function categoryRow(r) {
  const spent = r.saving ? 'sparet op' : 'brugt';
  const state = r.budget ? progress(r.spent, r.budget, r.saving) : '';
  const right = !r.budget ? 'Intet mål' : r.saving && r.left <= 0 ? 'Mål nået' : r.saving ? `${kr(r.left)} mangler` : leftText(r.left);
  return h('li', null, h('button', { class: 'cat', onclick: () => edit.editCategory(r, picked.month) },
    h('span', { class: 'label' }, h('span', null, r.name), h('strong', { class: `num ${state === 'crit' ? 'down' : ''}` }, right)),
    (r.budget > 0 || r.spent > 0) && meter(r.name, r.spent, r.budget, r.saving),
    h('span', { class: 'label sub' }, h('span', { class: 'num' }, r.budget ? `${kr(r.spent)} ${spent} af ${kr(r.budget)}` : r.spent ? `${kr(r.spent)} ${spent}` : 'Tryk for at sætte et mål'),
      h('span', null, state === 'crit' ? 'Over grænsen' : state === 'warn' ? 'Tæt på grænsen' : ''))));
}

function transactionsCard(s) {
  const cats = names(s);
  if (picked.categoryId && !cats[picked.categoryId]) picked.categoryId = '';
  const result = h('div', { class: 'result', 'aria-live': 'polite' });
  let limit = 50;
  const show = () => {
    const { list, total } = filterTransactions(s, { ...picked, month: picked.all ? '' : picked.month });
    const active = picked.type || picked.categoryId || picked.text || picked.all;
    result.replaceChildren(
      h('p', { class: 'label muted small' }, h('span', { class: 'num' }, `${list.length} ${list.length === 1 ? 'postering' : 'posteringer'}`), list.length > 0 && h('span', { class: 'num' }, krExact(total, { plus: true }))),
      list.length ? h('ul', { class: 'list' }, list.slice(0, limit).map((t) => transactionRow(t, cats, picked.all)))
        : h('p', { class: 'muted' }, active ? 'Ingen posteringer passer til filteret.' : 'Ingen posteringer i denne måned.'),
      ...(list.length > limit ? [h('button', { class: 'btn', onclick: () => { limit += 100; show(); } }, 'Vis flere')] : []));
  };
  const chip = (type, name, value, checked, text, set) => h('label', null,
    h('input', { type, name, value, checked, onchange: (e) => { set(e.target); limit = 50; show(); } }), h('span', null, text));
  const el = card('Posteringer', null,
    h('input', { class: 'search', type: 'search', 'aria-label': 'Søg i posteringer', placeholder: 'Søg i note, kategori eller beløb', value: picked.text, autocomplete: 'off',
      oninput: (e) => { picked.text = e.target.value; limit = 50; show(); } }),
    h('div', { class: 'chips' },
      [['', 'Alle'], ['expense', 'Udgifter'], ['income', 'Indtægter']].map(([v, t]) => chip('radio', 'filtertype', v, picked.type === v, t, () => { picked.type = v; })),
      chip('checkbox', 'allemaaneder', 'ja', picked.all, 'Alle måneder', (x) => { picked.all = x.checked; })),
    h('select', { class: 'search', 'aria-label': 'Kategori', onchange: (e) => { picked.categoryId = e.target.value; limit = 50; show(); } },
      h('option', { value: '' }, 'Alle kategorier'),
      s.categories.map((c) => h('option', { value: c.id, selected: c.id === picked.categoryId }, c.name))),
    result);
  show();
  return el;
}

export function budgetView(s, go, rerender) {
  const now = monthOf(today());
  // Ny måned siden sidst: følg med, medmindre man selv har bladret til en anden måned.
  if (picked.now !== now) picked = { ...picked, now, month: picked.month === picked.now ? now : picked.month };
  const { first, last } = monthRange(s, today());
  if (picked.month < first || picked.month > last) picked.month = now;
  const { month } = picked;
  const b = budgetStatus(s, month === now ? today() : month < now ? monthEnd(month) : `${month}-01`);
  const cats = names(s);
  const empty = !b.budget && !b.spent;
  const head = empty ? 'Sæt dit budget' : month > now ? 'Planlagt budget' : b.left < 0 ? 'Over budgettet' : 'Tilbage i budgettet';
  return [
    h('div', { class: 'top' }, h('h1', null, 'Budget')),
    monthPicker(s, rerender),
    card(head, null, empty ? h('p', { class: 'muted' }, 'Tryk på en kategori, og skriv hvor meget du vil bruge om måneden.') : [
      h('div', null, h('div', { class: `figure num ${b.left < 0 ? 'down' : ''}` }, kr(Math.abs(b.left))),
        h('p', { class: 'muted small num' }, `${kr(b.spent)} brugt af ${kr(b.budget)}`)),
      meter('Hele budgettet', b.spent, b.budget),
      month <= now && h('p', { class: 'label small' }, h('span', { class: 'muted' }, 'Indtægter'), h('span', { class: 'num' }, kr(b.income, { plus: true })))]),
    card('Kategorier', null,
      h('ul', { class: 'list' }, b.rows.map(categoryRow)),
      h('button', { class: 'btn', onclick: () => edit.editCategory(null, month) }, 'Tilføj kategori')),
    transactionsCard(s),
    month >= now && card('Faste posteringer', null,
      !s.recurring.length ? h('p', { class: 'muted' }, 'Tilføj husleje, abonnementer og andet, der gentager sig. Så bogføres det automatisk på datoen.') : h('ul', { class: 'list' }, s.recurring.map((r) => row(r.name, `Næste ${dayMonth(r.nextDate)} · ${cats[r.categoryId]}`, krExact(r.type === 'income' ? r.amount : -r.amount, { plus: true }), () => edit.editRecurring(r)))),
      h('button', { class: 'btn', onclick: () => edit.editRecurring() }, 'Tilføj fast udgift')),
  ];
}

function scannerCard(rerender) {
  const { provider, key } = scanner();
  const pick = (v) => { if (v === 'claude' && !key) { rerender(); editKey(rerender); } else setScanner({ provider: v }).catch(console.error).then(rerender); };
  return card('Kvitteringsscanner', null,
    chips('scanner', 'Aflæsning', [['test', 'Test uden nøgle'], ['claude', 'Claude']], provider, pick),
    h('p', { class: 'muted small' }, provider === 'claude' ? `Billedet sendes til Anthropic, når du scanner. Nøglen slutter på ${key.slice(-4)}.` : 'Viser eksempler, så du kan prøve forløbet. Dit billede bliver ikke læst.'),
    provider === 'claude' && h('button', { class: 'btn', onclick: () => editKey(rerender) }, 'Skift eller fjern nøgle'));
}

const themeCard = (s) => card('Tema', null,
  h('div', { class: 'themes', role: 'radiogroup', 'aria-label': 'Mørke temaer' }, THEMES.map(([id, name]) => h('label', null,
    h('input', { type: 'radio', name: 'tema', value: id, checked: s.theme === id, onchange: () => edit.setTheme(id) }),
    h('span', { class: 'swatch', 'data-theme': id, 'aria-hidden': 'true' }, h('b'), h('i'), h('u')), h('span', null, name)))),
  chips('tema', 'Andre temaer', OTHER_THEMES, s.theme, edit.setTheme));

export function moreView(s, go, rerender) {
  const picker = h('input', {
    type: 'file', accept: '.json,application/json', hidden: true,
    onchange: () => { if (picker.files[0]) readBackup(picker.files[0]); picker.value = ''; },
  });
  return [
    top('Mere'),
    themeCard(s),
    card('Backup', h('span', { class: 'muted small' }, s.lastBackup ? `Sidste ${dayMonth(s.lastBackup)}` : 'Ingen endnu'),
      h('button', { class: 'btn primary', onclick: saveBackup }, 'Lav backup'),
      h('button', { class: 'btn', onclick: () => picker.click() }, 'Gendan fra backup'),
      h('button', { class: 'btn', onclick: saveCsv }, 'Eksportér posteringer (CSV)'),
      picker),
    scannerCard(rerender),
    card('Dine tal', null,
      h('button', { class: 'btn', onclick: edit.editCash }, 'Ret kontantsaldo'),
      h('button', { class: 'btn danger', onclick: edit.clearAll }, 'Slet alt og start med egne tal'),
      h('button', { class: 'btn', onclick: edit.restoreDemo }, 'Gendan demodata')),
    h('p', { class: 'muted small' }, 'Dine tal ligger kun på denne enhed. Backupfilen er ikke krypteret, så gem den et sikkert sted. Kvitteringsbilleder er ikke med i backuppen.'),
  ];
}
