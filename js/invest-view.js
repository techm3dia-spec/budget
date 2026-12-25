// Investeringer: overblik, grafer og liste over aktiver.
import { h } from './dom.js';
import { monthYear, dayMonth, kr, krExact, percent, qty } from './format.js';
import { today } from './dates.js';
import { byType, history, lastPriceDate, marketGain, portfolio, position, RANGES, typeName } from './invest.js';
import { lineChart, shareChart } from './chart.js';
import { arrow, card, chips, gainText, link, tone } from './ui.js';
import { editAsset, editTrade, importPrices, updatePrices } from './invest-edit.js';
import { planCard, planNotice, quotesCard } from './plan-view.js';
import { onlyPlanned } from './plan.js';
import { openSheet } from './sheet.js';
import * as store from './store.js';

const view = { range: '12', split: 'type', selected: null };
const color = (slot) => (Number.isInteger(slot) && slot < 5 ? `var(--s${slot + 1})` : 'var(--other)');

function labelsFor(points) {
  const last = points.length - 1;
  const long = points[0].date.slice(0, 4) !== points[last].date.slice(0, 4) && last > 40;
  const text = (i) => (long ? monthYear(points[i].date).replace(/^(\S{3})\S*/, '$1') : dayMonth(points[i].date));
  return last < 4 ? [[0, text(0)], [last, 'i dag']] : [[0, text(0)], [Math.round(last / 2), text(Math.round(last / 2))], [last, 'i dag']];
}

function growthCard(s, rerender) {
  const points = history(s, today(), view.range);
  const pick = chips('periode', 'Periode', RANGES, view.range, (v) => { view.range = v; rerender(); });
  if (!points.length) return card('Udvikling', null, h('p', { class: 'muted' }, 'Grafen kommer, når du har kurser fra mindst to dage.'));
  const gain = marketGain(s, points[0].date, today());
  return card('Udvikling', null,
    h('p', { class: `small ${tone(gain)}` }, h('span', { class: 'num' }, arrow(gain), kr(gain, { plus: true })), h('span', { class: 'muted' }, ` i kursudvikling siden ${dayMonth(points[0].date)} ${points[0].date.slice(0, 4)}`)),
    lineChart(points, 'Porteføljens værdi', labelsFor(points)), pick,
    h('details', null, h('summary', null, 'Vis som tabel'), h('table', null,
      h('thead', null, h('tr', null, h('th', null, 'Dato'), h('th', null, 'Værdi'), h('th', null, 'Købssum'))),
      h('tbody', null, [...points].reverse().filter((_, i) => i % Math.ceil(points.length / 13) === 0).map((p) => h('tr', null,
        h('td', null, `${dayMonth(p.date)} ${p.date.slice(0, 4)}`), h('td', { class: 'num' }, kr(p.value)), h('td', { class: 'num' }, p.cost === null ? 'Ukendt' : kr(p.cost))))))));
}

function splitCard(p, rerender) {
  let items = view.split === 'type'
    ? byType(p.held).map((t) => ({ ...t, color: color(t.slot), detail: `${t.count} ${t.count === 1 ? 'aktiv' : 'aktiver'}` }))
    : p.held.map((x) => ({ id: x.asset.id, name: x.asset.name, value: x.value, share: x.share, gain: x.gain, pct: x.pct, color: color(x.asset.slot), slot: x.asset.slot, detail: typeName(x.type) }));
  const rest = view.split === 'type' ? [] : items.filter((x) => !(x.slot < 5));
  if (rest.length > 1) {
    const known = rest.every((x) => x.gain !== null);
    items = [...items.filter((x) => x.slot < 5), { id: 'oevrige', name: 'Øvrige', color: 'var(--other)', value: rest.reduce((n, x) => n + x.value, 0), share: rest.reduce((n, x) => n + x.share, 0), gain: known ? rest.reduce((n, x) => n + x.gain, 0) : null, pct: null, detail: `${rest.length} aktiver` }];
  }
  const sel = items.find((x) => x.id === view.selected);
  return card('Fordeling', null,
    chips('fordeling', 'Fordel efter', [['type', 'Type'], ['aktiv', 'Aktiv']], view.split, (v) => { view.split = v; view.selected = null; rerender(); }),
    h('div', { class: 'readout', 'aria-live': 'polite' }, sel
      ? [h('strong', { class: 'num' }, `${sel.name} ${percent(sel.share)}`), h('span', { class: `small num ${sel.gain === null ? 'muted' : tone(sel.gain)}` }, sel.gain === null ? 'Købskurs mangler' : gainText(sel.gain, sel.pct))]
      : [h('strong', { class: 'num' }, kr(p.value)), h('span', { class: 'small muted' }, 'Tryk på et felt for at se afkastet')]),
    shareChart(items.map((x) => ({ ...x, shareText: percent(x.share) })), view.selected, (id) => { view.selected = id; rerender(); }));
}

function assetRow(p) {
  return h('li', null, h('button', { class: 'asset', onclick: () => assetSheet(p.asset.id) },
    h('span', { class: 'label' }, h('span', null, p.asset.name), h('strong', { class: 'num' }, kr(p.value))),
    h('span', { class: 'label sub' }, h('span', null, `${typeName(p.type)} · ${percent(p.share)}`), h('span', { class: `num ${p.gain === null ? '' : tone(p.gain)}` }, p.gain === null ? 'Købskurs mangler' : gainText(p.gain, p.pct))),
    h('span', { class: 'sub num' }, `${qty(p.qty)} stk. · kurs ${krExact(p.price)}${p.avg === null ? '' : ` · købt til ${krExact(p.avg)}`}`)));
}

const TRADE = { buy: 'Køb', sell: 'Salg', dividend: 'Udbytte' };
function assetSheet(id) {
  const s = store.get();
  const a = s.assets.find((x) => x.id === id);
  const p = position(s, a, today());
  const total = portfolio(s, today()).value;
  const line = (label, value, cls = '') => h('tr', null, h('td', { class: 'muted' }, label), h('td', { class: `num ${cls}` }, value));
  const trades = s.trades.filter((t) => t.assetId === id).sort((x, y) => y.date.localeCompare(x.date));
  const updated = lastPriceDate(s, id);
  openSheet(a.name,
    h('table', null, h('tbody', null,
      line('Type', typeName(p.type) + (a.ticker ? ` · ${a.ticker}` : '')),
      line('Markedsværdi', kr(p.value)), line('Andel af porteføljen', percent(total ? p.value / total : 0)), line('Antal', qty(p.qty)),
      line('Gennemsnitlig købskurs', p.avg === null ? (p.qty > 0 ? 'Mangler' : '–') : krExact(p.avg)),
      line(`Kurs${updated ? ` ${dayMonth(updated)}` : ''}`, krExact(p.price)),
      p.gain !== null && p.qty > 0 && line('Urealiseret afkast', gainText(p.gain, p.pct), tone(p.gain)),
      trades.some((t) => t.type === 'sell') && line('Realiseret afkast', p.realized === null ? 'Ukendt' : gainText(p.realized, null), p.realized === null ? '' : tone(p.realized)),
      p.dividends > 0 && line('Udbytte', kr(p.dividends, { plus: true }), 'up'))),
    h('button', { class: 'btn primary', type: 'button', onclick: () => editTrade(null, { assetId: id }) }, 'Tilføj handel'),
    h('button', { class: 'btn', type: 'button', onclick: () => editAsset(a) }, p.avg === null && p.qty > 0 ? 'Tilføj købskurs eller ret aktiv' : 'Ret aktiv og kurs'),
    trades.length > 0 && h('div', null, h('h2', null, 'Handler'), h('ul', { class: 'list' }, trades.map((t) => h('li', null, h('button', { class: 'row', type: 'button', onclick: () => editTrade(t) },
      h('span', null, TRADE[t.type], h('small', null, `${dayMonth(t.date)} ${t.date.slice(0, 4)}`)),
      h('span', { class: 'num' }, t.type === 'dividend' ? krExact(t.amount) : krExact(Math.round(t.qty * t.price)), t.type !== 'dividend' && h('small', null, `${qty(t.qty)} stk. a ${krExact(t.price)}`))))))));
}

export function investView(s, go, rerender) {
  const p = portfolio(s, today());
  const sold = p.sold.filter((x) => !onlyPlanned(s, x.asset.id));
  const title = h('div', { class: 'top' }, h('h1', null, 'Investeringer'));
  if (!s.assets.length) {
    return [title, card('Kom i gang', null,
      h('p', { class: 'muted' }, 'Tilføj det, du ejer i dag, med antal, købskurs og aktuel kurs. Derefter kan du registrere nye handler.'),
      h('button', { class: 'btn primary', onclick: () => editAsset() }, 'Tilføj aktiv')), planCard(s, assetSheet)];
  }
  return [
    title,
    planNotice(s),
    h('section', { class: 'hero', 'aria-label': 'Porteføljens værdi' },
      h('span', { class: 'muted' }, 'Markedsværdi'),
      h('div', { class: `total num ${kr(p.value).length > 14 ? 'long' : ''}` }, kr(p.value, { unit: false }), h('small', null, '\u00a0kr.')),
      p.known > 0 && h('div', { class: `delta num ${tone(p.gain)}` }, gainText(p.gain, p.pct), h('span', { class: 'muted' }, ' urealiseret')),
      p.missing > 0 && h('p', { class: 'small muted' }, `${p.missing} ${p.missing === 1 ? 'aktiv mangler' : 'aktiver mangler'} købskurs og er ikke med i afkastet. Tryk på aktivet for at tilføje den.`),
      h('div', { class: 'split plain' },
        h('div', null, h('span', { class: 'muted small' }, 'Realiseret'), h('strong', { class: 'num' }, kr(p.realized, { plus: true }))),
        h('div', null, h('span', { class: 'muted small' }, 'Udbytte'), h('strong', { class: 'num' }, kr(p.dividends, { plus: true }))))),
    h('div', { class: 'pair' },
      h('button', { class: 'btn primary', onclick: () => editTrade() }, 'Tilføj handel'),
      h('button', { class: 'btn', onclick: () => updatePrices() }, 'Opdatér kurser')),
    p.value > 0 && growthCard(s, rerender),
    p.held.length > 0 && p.value > 0 && splitCard(p, rerender),
    card('Aktiver', link('Importér kurser', () => importPrices()),
      p.held.length > 0 ? h('ul', { class: 'list' }, p.held.map(assetRow)) : h('p', { class: 'muted' }, 'Du ejer ingen aktiver endnu.'),
      h('button', { class: 'btn', onclick: () => editAsset() }, 'Tilføj aktiv')),
    planCard(s, assetSheet),
    quotesCard(s),
    sold.length > 0 && card('Ikke ejet i dag', null, h('ul', { class: 'list' }, sold.map((x) => h('li', null, h('button', { class: 'row', onclick: () => assetSheet(x.asset.id) },
      h('span', null, x.asset.name, h('small', null, typeName(x.type))), h('span', { class: `num ${tone(x.realized ?? 0)}` }, x.realized === null ? 'Ukendt afkast' : gainText(x.realized, null))))))),
  ];
}
