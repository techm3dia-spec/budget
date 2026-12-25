import { h } from './dom.js';
import { monthOf, today } from './dates.js';
import { assetValue, budgetStatus, overview, portfolioAt, priceAt, qtyAt } from './calc.js';
import { dayMonth, kr, krExact, monthYear, percent, qty } from './format.js';
import { wealthChart } from './chart.js';
import * as edit from './edit.js';
import { needsBackup } from './backup.js';
import { readBackup, saveBackup, saveCsv } from './files.js';

const tone = (n) => (n > 0 ? 'up' : n < 0 ? 'down' : 'muted');
const arrow = (n) => (n > 0 ? '▲ ' : n < 0 ? '▼ ' : '');
const top = (title) => h('div', { class: 'top' }, h('h1', null, title), h('span', { class: 'muted' }, monthYear(today())));
const card = (title, action, ...body) => h('section', { class: 'card' }, h('header', null, h('h2', null, title), action), ...body);
const link = (text, onclick) => h('button', { class: 'link', onclick }, text);
const row = (title, sub, value, onclick, valueSub) => h('li', null, h('button', { class: 'row', onclick },
  h('span', null, title, h('small', null, sub)), h('span', { class: 'num' }, value, valueSub && h('small', null, valueSub))));
const names = (s) => Object.fromEntries(s.categories.map((c) => [c.id, c.name]));

function meter(name, spent, budget) {
  const ratio = budget > 0 ? spent / budget : spent > 0 ? 1.01 : 0;
  return h('div', { class: `meter ${ratio > 1 ? 'crit' : ratio > 0.9 ? 'warn' : ''}`, role: 'img', 'aria-label': `${name}: ${kr(spent)} brugt af ${kr(budget)}` },
    h('i', { style: { width: `${Math.min(100, ratio * 100)}%` } }));
}
const leftText = (n) => (n < 0 ? `${kr(-n)} over` : `${kr(n)} tilbage`);

function budgetCard(b, go) {
  if (!b.budget) {
    return card('Tilbage i budgettet', null, h('p', { class: 'muted' }, 'Sæt et månedligt beløb på dine kategorier for at se, hvad du har tilbage.'),
      h('button', { class: 'btn', onclick: () => go('budget') }, 'Sæt budget'));
  }
  // Kategorier over budget først, derefter dem med mest løbende forbrug (faste udgifter er ikke en advarsel værd).
  const shown = b.rows.filter((r) => r.budget > 0 || r.spent > 0)
    .sort((x, y) => (y.left < 0) - (x.left < 0) || y.flexible - x.flexible).slice(0, 3);
  const days = b.daysLeft === 1 ? 'i dag' : `om dagen i ${b.daysLeft} dage`;
  return card(b.left < 0 ? 'Over budgettet' : 'Tilbage i budgettet', link('Budget', () => go('budget')),
    h('div', null, h('div', { class: 'figure num' }, kr(Math.abs(b.left))),
      h('p', { class: 'muted small' }, `${kr(b.spent)} brugt af ${kr(b.budget)}`)),
    meter('Hele budgettet', b.spent, b.budget),
    h('p', { class: 'small' }, b.due ? `Efter ${kr(b.due)} i kommende faste udgifter kan du bruge ` : 'Du kan bruge ', h('strong', { class: 'num' }, kr(b.perDay)), ` ${days}.`),
    h('div', { class: 'meters' }, shown.map((r) => h('div', null,
      h('div', { class: 'label' }, h('span', null, r.name), h('span', { class: 'muted num' }, leftText(r.left))),
      meter(r.name, r.spent, r.budget)))));
}

function portfolioCard(o, go) {
  if (!o.allocation.length) {
    return card('Portefølje', null, h('p', { class: 'muted' }, 'Tilføj dine aktier, fonde eller andre aktiver for at se fordelingen.'),
      h('button', { class: 'btn', onclick: () => edit.editAsset() }, 'Tilføj aktiv'));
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

function transactionRow(t, cats) {
  const amount = krExact(t.type === 'income' ? t.amount : -t.amount, { plus: true });
  return row(t.note || cats[t.categoryId], `${dayMonth(t.date)} · ${cats[t.categoryId]}`, h('span', { class: t.type === 'income' ? 'up' : '' }, amount), () => edit.editTransaction(t));
}

export function overviewView(s, go) {
  const o = overview(s, today());
  const cats = names(s);
  const d = o.change;
  const hasHistory = o.history.some((p) => p.value !== 0);
  return [
    top('Overblik'),
    s.demo && h('div', { class: 'demo' }, h('span', null, 'Du ser demodata'), h('button', { onclick: edit.clearAll }, 'Brug mine egne tal')),
    needsBackup(s, today()) && h('div', { class: 'demo' },
      h('span', null, s.lastBackup ? `Sidste backup ${dayMonth(s.lastBackup)}` : 'Du har ingen backup'), h('button', { onclick: saveBackup }, 'Lav backup')),
    h('section', { class: 'hero', 'aria-label': 'Samlet formue' },
      h('span', { class: 'muted' }, 'Samlet formue'),
      h('div', { class: 'total num' }, kr(o.wealth, { unit: false }), h('small', null, '\u00a0kr.')),
      h('div', { class: `delta num ${tone(d.amount)}` }, arrow(d.amount), kr(d.amount, { plus: true }),
        d.pct !== null && ` (${percent(d.pct, { plus: true })})`, h('span', { class: 'muted' }, ' denne måned')),
      h('div', { class: 'split' },
        h('button', { onclick: edit.editCash }, h('span', { class: 'muted small' }, 'Kontanter'), h('strong', { class: 'num' }, kr(o.cash))),
        h('button', { onclick: () => go('invest') }, h('span', { class: 'muted small' }, 'Investeringer'), h('strong', { class: 'num' }, kr(o.portfolio))))),
    budgetCard(o.budget, go),
    portfolioCard(o, go),
    hasHistory && card('Formue, 12 måneder', null, wealthChart(o.history),
      h('details', null, h('summary', null, 'Vis som tabel'), h('table', null, h('tbody', null,
        [...o.history].reverse().map((p) => h('tr', null, h('td', null, dayMonth(p.date)), h('td', { class: 'num' }, kr(p.value)))))))),
    o.upcoming.length > 0 && card('Kommende faste posteringer', null, h('ul', { class: 'list' }, o.upcoming.slice(0, 4).map((r) =>
      row(r.name, dayMonth(r.date), krExact(r.type === 'income' ? r.amount : -r.amount, { plus: true }), () => edit.editRecurring(s.recurring.find((x) => x.id === r.id)))))),
    card('Seneste posteringer', null, o.recent.length
      ? h('ul', { class: 'list' }, o.recent.map((t) => transactionRow(t, cats)))
      : h('p', { class: 'muted' }, 'Tryk på plus for at tilføje den første.')),
  ];
}

export function budgetView(s) {
  const b = budgetStatus(s, today());
  const cats = names(s);
  const month = s.transactions.filter((t) => monthOf(t.date) === monthOf(today())).sort((x, y) => y.date.localeCompare(x.date));
  return [
    top('Budget'),
    card('Kategorier', h('span', { class: 'muted num' }, leftText(b.left)),
      h('ul', { class: 'list' }, b.rows.map((r) => row(r.name, `${kr(r.spent)} brugt af ${kr(r.budget)}`, leftText(r.left), () => edit.editBudget(r)))),
      h('button', { class: 'btn', onclick: () => edit.editBudget() }, 'Tilføj kategori')),
    card('Faste posteringer', null,
      h('ul', { class: 'list' }, s.recurring.map((r) => row(r.name, `Næste ${dayMonth(r.nextDate)} · ${cats[r.categoryId]}`, krExact(r.type === 'income' ? r.amount : -r.amount, { plus: true }), () => edit.editRecurring(r)))),
      h('button', { class: 'btn', onclick: () => edit.editRecurring() }, 'Tilføj fast udgift')),
    card('Månedens posteringer', null, month.length ? h('ul', { class: 'list' }, month.map((t) => transactionRow(t, cats))) : h('p', { class: 'muted' }, 'Ingen endnu.')),
  ];
}

export function investView(s) {
  const date = today();
  return [
    top('Investeringer'),
    card('Aktiver', h('span', { class: 'muted num' }, kr(portfolioAt(s, date))),
      s.assets.length ? h('ul', { class: 'list' }, s.assets.map((a) => row(a.name, `${qty(qtyAt(s, a, date))} stk. · kurs ${krExact(priceAt(s, a.id, date))}`, kr(assetValue(s, a, date)), () => edit.editAsset(a))))
        : h('p', { class: 'muted' }, 'Ingen aktiver endnu.'),
      h('button', { class: 'btn', onclick: () => edit.editAsset() }, 'Tilføj aktiv')),
    h('p', { class: 'muted small' }, 'Tryk på et aktiv for at opdatere kurs eller antal.'),
  ];
}

export function moreView(s) {
  const picker = h('input', {
    type: 'file', accept: '.json,application/json', hidden: true,
    onchange: () => { if (picker.files[0]) readBackup(picker.files[0]); picker.value = ''; },
  });
  return [
    top('Mere'),
    card('Tema', null, h('div', { class: 'chips', role: 'radiogroup', 'aria-label': 'Tema' }, [['dark', 'Mørkt'], ['light', 'Lyst'], ['auto', 'Følg iPhone']].map(([v, t]) =>
      h('label', null, h('input', { type: 'radio', name: 'tema', value: v, checked: s.theme === v, onchange: () => edit.setTheme(v) }), h('span', null, t))))),
    card('Backup', h('span', { class: 'muted small' }, s.lastBackup ? `Sidste ${dayMonth(s.lastBackup)}` : 'Ingen endnu'),
      h('button', { class: 'btn primary', onclick: saveBackup }, 'Lav backup'),
      h('button', { class: 'btn', onclick: () => picker.click() }, 'Gendan fra backup'),
      h('button', { class: 'btn', onclick: saveCsv }, 'Eksportér posteringer (CSV)'),
      picker),
    card('Dine tal', null,
      h('button', { class: 'btn', onclick: edit.editCash }, 'Ret kontantsaldo'),
      h('button', { class: 'btn danger', onclick: edit.clearAll }, 'Slet alt og start med egne tal'),
      h('button', { class: 'btn', onclick: edit.restoreDemo }, 'Gendan demodata')),
    h('p', { class: 'muted small' }, 'Dine tal ligger kun på denne enhed. Backupfilen er ikke krypteret, så gem den et sikkert sted.'),
  ];
}
