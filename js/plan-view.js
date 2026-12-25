// Kort og ark til daglige kurser og månedsopsparing.
import * as store from './store.js';
import { h, toast } from './dom.js';
import { addMonths, dayIn, monthOf, today } from './dates.js';
import { dayMonth, inputNumber, kr, krExact } from './format.js';
import { advance, approve, planDue, planItems, proposal } from './plan.js';
import { quotes, refreshQuotes, setQuoteKey } from './quote-sync.js';
import { formSheet } from './sheet.js';
import { card, link } from './ui.js';
import { money } from './util.js';

export function reviewPlan() {
  const s0 = store.get();
  if (!planDue(s0, today())) return;
  const rows = proposal(s0);
  const { next } = s0.plan;
  formSheet({
    title: `Månedsopsparing ${dayMonth(next)}`,
    intro: rows.some((r) => r.estimated)
      ? `Der er ikke en kurs fra ${dayMonth(next)} for alle fonde endnu, så tallene er et skøn. Ret dem, så de passer med din bank.`
      : 'Regnet ud fra lukkekursen på købsdagen. Ret antal og kurs, hvis din bank viser noget andet.',
    fields: [
      ...rows.flatMap((r, i) => [
        { name: `q${i}`, label: `${r.name}: antal for ${kr(r.amount)}`, kind: 'number', min: 0, value: inputNumber(r.qty) },
        { name: `p${i}`, label: `Kurs ${dayMonth(r.date)}, kr.${r.estimated ? ' (skøn)' : ''}`, kind: 'money', min: 1, value: money(r.price) },
      ]),
      { name: 'settled', label: 'Kontantsaldo', kind: 'choice', value: 'nej', options: [['nej', 'Træk købet fra'], ['ja', 'Allerede regnet med']],
        hint: 'Vælg "Allerede regnet med", hvis din indtastede saldo i forvejen er efter købet.' },
    ],
    saveLabel: 'Godkend køb',
    save: (o) => {
      const s = store.get();
      if (s.plan?.next !== next) return 'Månedsopsparingen er ændret imens. Luk, og prøv igen.';
      const list = rows.map((r, i) => ({ assetId: r.assetId, date: r.date, qty: o[`q${i}`], price: o[`p${i}`] }));
      if (!list.some((r) => r.qty > 0)) return 'Skriv mindst ét antal, eller spring måneden over.';
      store.update(() => approve(s, list, o.settled === 'ja'));
      toast('Købene er gemt');
      return undefined;
    },
    remove: () => { store.update((s) => (s.plan?.next === next ? { ...s, plan: advance(s.plan) } : s)); toast('Måneden er sprunget over'); },
    removeLabel: 'Spring denne måned over',
  });
}

export function editPlan() {
  const s0 = store.get();
  const { plan } = s0;
  const amountOf = (id) => plan?.items.find((i) => i.assetId === id)?.amount;
  const earliest = plan && plan.next < today() ? plan.next : today();
  formSheet({
    title: plan ? 'Ret månedsopsparing' : 'Ny månedsopsparing',
    intro: 'Skriv, hvor meget du køber for i hver fond om måneden. Lad resten stå tomt.',
    fields: [
      ...s0.assets.map((a, i) => ({ name: `a${i}`, label: `${a.name}, kr.`, kind: 'money', min: 0, optional: true, value: amountOf(a.id) ? money(amountOf(a.id)) : '' })),
      { name: 'next', label: 'Næste købsdag', kind: 'date', min: earliest, value: plan?.next ?? dayIn(addMonths(monthOf(today()), 1), 1) },
    ],
    save: (o) => {
      const items = s0.assets.map((a, i) => ({ assetId: a.id, amount: o[`a${i}`] ?? 0 })).filter((i) => i.amount > 0);
      if (!items.length) return 'Skriv et beløb ved mindst én fond.';
      const day = plan && o.next === plan.next ? plan.day : Number(o.next.slice(8));
      store.update((s) => ({ ...s, plan: { day, next: o.next, items } }));
      toast('Månedsopsparingen er gemt');
      return undefined;
    },
    remove: plan && (() => { store.update((s) => { const { plan: gone, ...rest } = s; return rest; }); toast('Månedsopsparingen er slettet'); }),
    removeLabel: 'Slet månedsopsparing',
  });
}

export function planCard(s) {
  const items = planItems(s);
  if (!items.length) {
    return card('Månedsopsparing', null, h('p', { class: 'muted' }, 'Få foreslået dine faste køb hver måned. Du godkender dem, før de gemmes.'),
      h('button', { class: 'btn', onclick: editPlan }, 'Opret månedsopsparing'));
  }
  const due = planDue(s, today());
  return card('Månedsopsparing', link('Ret', editPlan),
    h('div', null, h('div', { class: 'figure num' }, kr(items.reduce((n, i) => n + i.amount, 0))),
      h('p', { class: 'muted small' }, due ? `Købsdag ${dayMonth(s.plan.next)} venter på dig` : `Næste køb ${dayMonth(s.plan.next)}`)),
    h('table', { class: 'alloc' }, h('tbody', null, items.map((i) => h('tr', null, h('td', null, s.assets.find((a) => a.id === i.assetId).name), h('td', { class: 'num' }, krExact(i.amount)))))),
    due && h('button', { class: 'btn primary', onclick: reviewPlan }, 'Gennemgå køb'));
}
export const planNotice = (s) => planDue(s, today()) && h('div', { class: 'demo' }, h('span', null, `Månedsopsparing ${dayMonth(s.plan.next)} er klar`), h('button', { onclick: reviewPlan }, 'Gennemgå'));

export function editQuoteKey() {
  const { key } = quotes();
  const keep = (v) => setQuoteKey(v).catch((e) => { console.error(e); toast('Nøglen kunne ikke gemmes.'); });
  formSheet({
    title: 'Daglige kurser',
    intro: 'Kræver en gratis nøgle fra alphavantage.co. Appen sender kun fondenes koder og nøglen, aldrig antal eller beløb. Nøglen gemmes ukrypteret på denne telefon og kommer ikke med i backup.',
    fields: [{ name: 'key', label: key ? `Ny nøgle (den gemte slutter på ${key.slice(-4)})` : 'Nøgle', kind: 'secret', maxlength: 60 }],
    save: (o) => {
      if (!/^[A-Za-z0-9]{8,40}$/.test(o.key)) return 'Nøglen består kun af bogstaver og tal, typisk 16 tegn.';
      keep(o.key);
      return undefined;
    },
    remove: key && (() => { keep(''); }),
    removeLabel: 'Fjern nøgle',
  });
}

export function quotesCard(s) {
  const q = quotes();
  if (!q.key) {
    return card('Daglige kurser', null, h('p', { class: 'muted' }, 'Hent lukkekurser automatisk for fonde og aktier på den tyske børs, Xetra. Det er gratis, men kræver en nøgle.'),
      h('button', { class: 'btn', onclick: editQuoteKey }, 'Slå daglige kurser til'));
  }
  const list = s.assets.filter((a) => a.xetra);
  return card('Daglige kurser', link('Nøgle', editQuoteKey),
    list.length ? h('ul', { class: 'list' }, list.map((a) => {
      const st = q.status[a.id]?.code === a.xetra ? q.status[a.id] : null;
      return h('li', { class: 'row' }, h('span', null, a.name, h('small', null, st?.error ?? `${a.xetra} · ${st ? `lukkekurs ${dayMonth(st.date)}` : 'ikke hentet endnu'}`)), h('span', { class: 'num' }, st?.price ? krExact(st.price) : '–'));
    })) : h('p', { class: 'muted' }, 'Tryk på et aktiv, vælg "Ret aktiv og kurs", og skriv dets Xetra-kode.'),
    list.length > 0 && h('button', { class: 'btn', disabled: q.running, onclick: () => refreshQuotes(true) }, q.running ? 'Henter kurser …' : 'Hent kurser nu'));
}
