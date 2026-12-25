// Ark til aktiver, handler og kurser.
import * as store from './store.js';
import { h, toast } from './dom.js';
import { today } from './dates.js';
import { cashAt, keepCash, priceAt, qtyAt } from './calc.js';
import { dayMonth, inputNumber, krExact, qty as qtyText } from './format.js';
import { lastPriceDate, oversold, position, setPrices, TYPES } from './invest.js';
import { parsePrices, pricesCsv } from './prices.js';
import { closeSheet, confirmSheet, formSheet, openSheet } from './sheet.js';
import { codeProblem, xetraCode } from './quotes.js';
import { refreshQuotes } from './quote-sync.js';
import { withoutAsset } from './plan.js';
import { deliver } from './files.js';
import { money, norm, uid, upsert, without } from './util.js';

export function editAsset(a) {
  const s0 = store.get();
  const now = a && position(s0, a, today());
  const traded = a && s0.trades.some((t) => t.assetId === a.id && t.type !== 'dividend');
  // Med handler gælder købskursen kun startbeholdningen; resten beregnes af handlerne.
  const asksCost = !traded || a.openingQty > 0;
  formSheet({
    title: a ? 'Ret aktiv' : 'Nyt aktiv',
    fields: [
      { name: 'name', label: 'Navn', value: a?.name, placeholder: 'F.eks. en aktie eller fond' },
      { name: 'type', label: 'Type', kind: 'choice', value: a ? a.type ?? 'andet' : 'aktie', options: TYPES },
      { name: 'qty', label: 'Antal i dag', kind: 'number', min: 0, value: a ? inputNumber(now.qty) : '' },
      ...(asksCost ? [{ name: 'cost', label: traded ? 'Købskurs for startbeholdningen, kr. (valgfri)' : 'Gennemsnitlig købskurs, kr. (valgfri)', kind: 'money', min: 0, optional: true, value: a?.openingCost === undefined ? '' : money(a.openingCost) }] : []),
      { name: 'price', label: 'Aktuel kurs, kr.', kind: 'money', min: 0, value: a ? money(now.price) : '' },
      { name: 'ticker', label: 'Ticker (valgfri, bruges ved import)', optional: true, value: a?.ticker, placeholder: 'F.eks. ABC' },
      { name: 'xetra', label: 'Xetra-kode til daglige kurser (valgfri)', optional: true, value: a?.xetra, placeholder: 'Koden på den tyske børs' },
    ],
    save: (o) => {
      const s = store.get();
      const others = s.assets.filter((x) => x.id !== a?.id);
      if (others.some((x) => norm(x.name) === norm(o.name))) return 'Du har allerede et aktiv med det navn.';
      if (o.ticker && others.some((x) => x.ticker && norm(x.ticker) === norm(o.ticker))) return 'Tickeren bruges allerede af et andet aktiv.';
      const xetra = o.xetra ? xetraCode(o.xetra) : '';
      if (xetra === null) return codeProblem(o.xetra);
      const date = today();
      const id = a?.id ?? uid();
      // Antal rettes bagud og påvirker ikke kontanter. Kursen gælder fra i dag.
      const openingQty = a && o.qty === qtyAt(s, a, date) ? a.openingQty
        : o.qty - s.trades.reduce((n, t) => (t.assetId !== id ? n : t.type === 'buy' ? n + t.qty : t.type === 'sell' ? n - t.qty : n), 0);
      let slot = a?.slot ?? 0; // fast farveplads pr. aktiv
      while (!a && s.assets.some((x) => x.slot === slot)) slot++;
      const cost = asksCost ? o.cost : a.openingCost;
      const asset = { id, name: o.name, type: o.type, openingQty, slot, ...(o.ticker ? { ticker: o.ticker } : {}), ...(xetra ? { xetra } : {}), ...(xetra && xetra === a?.xetra && a.quote ? { quote: a.quote } : {}), ...(cost === null || cost === undefined ? {} : { openingCost: cost }) };
      const changed = !a || o.price !== priceAt(s, id, date);
      store.update((x) => { const next = { ...x, assets: upsert(x.assets, asset) }; return changed ? setPrices(next, [{ assetId: id, date, price: o.price }]) : next; });
      if (xetra && xetra !== a?.xetra) refreshQuotes(true);
      toast('Gemt');
      return undefined;
    },
    remove: a && (() => {
      const n = s0.trades.filter((t) => t.assetId === a.id).length;
      confirmSheet(`Slet ${a.name}?`, `Aktivet slettes sammen med dets kurser${n ? ` og ${n} ${n === 1 ? 'handel' : 'handler'}` : ''}. Din kontantsaldo ændres ikke. Har du solgt det, så registrér et salg i stedet. Sletning kan ikke fortrydes.`, 'Slet aktiv', () => {
        store.update((s) => keepCash(s, { ...withoutAsset(s, a.id), assets: without(s.assets, a.id), prices: s.prices.filter((p) => p.assetId !== a.id), trades: s.trades.filter((t) => t.assetId !== a.id) }, today()));
        toast('Aktivet er slettet');
      });
      return true;
    }),
    removeLabel: 'Slet aktiv',
  });
}

export function editTrade(t, draft = {}) {
  const s0 = store.get();
  if (!s0.assets.length) return editAsset();
  const v = { type: 'buy', date: today(), assetId: s0.assets[0].id, ...t, ...draft };
  const asset = s0.assets.find((a) => a.id === v.assetId);
  const typed = (name, stored) => draft.texts?.[name] ?? (t ? stored : '');
  const redraw = (change) => {
    const el = document.querySelector('#sheet form').elements;
    const texts = { ...draft.texts };
    for (const n of ['qty', 'price', 'fee', 'amount']) if (el[n]) texts[n] = el[n].value;
    if (change.assetId && !t) delete texts.price; // foreslå det nye aktivs kurs
    editTrade(t, { ...draft, assetId: el.assetId?.value ?? v.assetId, type: el.type.value, date: el.date.value, settled: el.settled.value === 'ja', ...change, texts });
  };
  const dividend = v.type === 'dividend';
  return formSheet({
    title: t ? 'Ret handel' : 'Ny handel',
    fields: [
      { name: 'type', label: 'Handel', kind: 'choice', value: v.type, options: [['buy', 'Køb'], ['sell', 'Salg'], ['dividend', 'Udbytte']], onchange: (type) => redraw({ type }) },
      ...(t ? [] : [{ name: 'assetId', label: 'Aktiv', kind: 'choice', value: v.assetId, options: s0.assets.map((a) => [a.id, a.name]), onchange: (assetId) => redraw({ assetId }) }]),
      ...(dividend ? [{ name: 'amount', label: 'Udbetalt beløb, kr.', kind: 'money', min: 1, value: typed('amount', t?.amount ? money(t.amount) : '') }] : [
        { name: 'qty', label: `Antal (du har ${qtyText(qtyAt(s0, asset, today()))})`, kind: 'number', min: 0, value: typed('qty', t?.qty ? inputNumber(t.qty) : '') },
        { name: 'price', label: 'Kurs pr. stk., kr.', kind: 'money', min: 1, value: draft.texts?.price ?? money(t?.price || priceAt(s0, v.assetId, today())) },
        { name: 'fee', label: 'Gebyr, kr. (valgfri)', kind: 'money', min: 0, optional: true, value: typed('fee', t?.fee ? money(t.fee) : '') },
      ]),
      { name: 'date', label: 'Dato', kind: 'date', value: v.date, max: today() },
      { name: 'settled', label: 'Kontantsaldo', kind: 'choice', value: v.settled ? 'ja' : 'nej', options: [['nej', 'Opdatér saldoen'], ['ja', 'Allerede regnet med']],
        hint: 'Vælg "Allerede regnet med", hvis din indtastede saldo i forvejen er efter handlen.' },
    ],
    save: (o) => {
      if (!dividend && !(o.qty > 0)) return 'Antallet skal være over 0.';
      const s = store.get();
      const trade = {
        id: t?.id ?? uid(), assetId: t?.assetId ?? o.assetId, date: o.date, type: o.type,
        qty: dividend ? 0 : o.qty, price: dividend ? 0 : o.price, fee: o.fee ?? 0,
        ...(dividend ? { amount: o.amount } : {}), ...(o.settled === 'ja' ? { settled: true } : {}),
      };
      let next = { ...s, trades: upsert(s.trades, trade) };
      if (oversold(s, next, trade.assetId)) return 'Du ejede ikke så mange på den dato.';
      // En handel nyere end den sidste kurs er også den nyeste kendte kurs.
      if (!t && !dividend && o.date > lastPriceDate(s, trade.assetId)) next = setPrices(next, [{ assetId: trade.assetId, date: o.date, price: o.price }]);
      store.update(() => next);
      toast('Handlen er gemt');
      return undefined;
    },
    remove: t && (() => {
      const s = store.get();
      const next = { ...s, trades: without(s.trades, t.id) };
      if (oversold(s, next, t.assetId)) {
        openSheet('Kan ikke slettes', h('p', { class: 'muted' }, 'Du har senere solgt mere, end du ville eje uden dette køb. Ret eller slet salget først.'));
        return true;
      }
      const diff = cashAt(next, today()) - cashAt(s, today());
      confirmSheet('Slet handlen?', diff ? `Din kontantsaldo ændres med ${krExact(diff, { plus: true })} Det kan ikke fortrydes.` : 'Det kan ikke fortrydes.', 'Slet handel', () => { store.update(() => next); toast('Handlen er slettet'); });
      return true;
    }),
    removeLabel: 'Slet handel',
  });
}

export function updatePrices() {
  const s0 = store.get();
  const held = s0.assets.filter((a) => qtyAt(s0, a, today()) > 0);
  if (!held.length) { openSheet('Opdatér kurser', h('p', { class: 'muted' }, 'Du ejer ingen aktiver i dag.')); return; }
  const form = formSheet({
    title: 'Opdatér kurser', intro: 'Skriv dagens kurs i kroner. Felter, du ikke ændrer, bliver stående.',
    fields: held.map((a, i) => ({ name: `p${i}`, label: `${a.name} · sidst ${dayMonth(lastPriceDate(s0, a.id) || today())}`, kind: 'money', min: 1, value: money(priceAt(s0, a.id, today())) })),
    save: (o) => {
      const list = held.map((a, i) => ({ assetId: a.id, date: today(), price: o[`p${i}`] })).filter((p) => p.price !== priceAt(store.get(), p.assetId, today()));
      if (list.length) store.update((s) => setPrices(s, list));
      toast(list.length ? `${list.length} ${list.length === 1 ? 'kurs' : 'kurser'} opdateret` : 'Ingen kurser blev ændret');
    },
  });
  form.append(h('button', { class: 'btn', type: 'button', onclick: importPrices }, 'Importér fra CSV eller JSON'));
}

export function importPrices() {
  const area = h('textarea', { class: 'search paste', rows: 5, 'aria-label': 'Kurser som CSV eller JSON', placeholder: 'Ticker;Kurs\nABC;123,45', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false' });
  const error = h('p', { class: 'error', role: 'alert' });
  const check = (text) => {
    if (!text.trim()) { error.textContent = 'Indsæt kurser, eller vælg en fil.'; return; }
    preview(parsePrices(text, store.get(), today()));
  };
  const picker = h('input', {
    type: 'file', accept: '.csv,.json,.txt,text/csv,application/json,text/plain', hidden: true,
    onchange: async () => {
      const file = picker.files[0];
      if (!file) return;
      if (file.size > 2e6) { error.textContent = 'Filen er for stor.'; return; }
      try { check(await file.text()); } catch (e) { console.error(e); error.textContent = 'Filen kunne ikke læses.'; }
    },
  });
  openSheet('Importér kurser',
    h('p', { class: 'muted' }, 'Aktiver genkendes på ticker eller navn. Kurser skal være i DKK. Uden dato bruges dagen i dag.'),
    area, error,
    h('button', { class: 'btn primary', type: 'button', onclick: () => check(area.value) }, 'Tjek kurser'),
    h('button', { class: 'btn', type: 'button', onclick: () => picker.click() }, 'Vælg fil'),
    h('button', { class: 'btn', type: 'button', onclick: async () => { if (await deliver(`kurser-${today()}.csv`, 'text/csv', pricesCsv(store.get(), today()))) { closeSheet(); toast('Skabelon hentet'); } } }, 'Hent skabelon med dine aktiver'),
    picker);
}

function preview({ found, problems }) {
  const big = (p) => p.before > 0 && Math.abs(p.price / p.before - 1) > 0.5;
  const shown = found.slice(0, 40);
  openSheet(found.length ? `${found.length} ${found.length === 1 ? 'kurs' : 'kurser'} klar` : 'Ingen kurser fundet',
    shown.length > 0 && h('ul', { class: 'list' }, shown.map((p) => h('li', { class: 'row' },
      h('span', null, p.name, h('small', null, `${dayMonth(p.date)} ${p.date.slice(0, 4)}${big(p) ? ' · Stor ændring, tjek kursen' : ''}`)),
      h('span', { class: 'num' }, krExact(p.price), h('small', null, `før ${krExact(p.before)}`))))),
    found.length > shown.length && h('p', { class: 'muted small' }, `Og ${found.length - shown.length} flere.`),
    problems.length > 0 && h('div', { class: 'problems small' }, h('strong', null, 'Springes over'), problems.slice(0, 10).map((x) => h('p', null, x)), problems.length > 10 && h('p', null, `Og ${problems.length - 10} flere.`)),
    found.length > 0 && h('button', { class: 'btn primary', type: 'button', onclick: () => { store.update((s) => setPrices(s, found)); closeSheet(); toast('Kurserne er opdateret'); } }, 'Gem kurser'),
    h('button', { class: 'btn', type: 'button', onclick: importPrices }, 'Tilbage'));
}
