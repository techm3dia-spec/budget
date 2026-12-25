// Kort og ark til daglige kurser og månedsopsparing.
import * as store from './store.js';
import { h, toast } from './dom.js';
import { addMonths, dayIn, monthOf, today } from './dates.js';
import { qtyAt } from './calc.js';
import { dayMonth, inputNumber, kr, krExact } from './format.js';
import { advance, approve, planDue, planFund, planItems, proposal } from './plan.js';
import { cleanKey, codeProblem, QuoteError, QUOTE_TEXT, sourceOf, xetraCode } from './quotes.js';
import { findFunds, quotes, refreshQuotes, setQuoteKey } from './quote-sync.js';
import { closeSheet, formSheet, openSheet } from './sheet.js';
import { card, link, row } from './ui.js';
import { money, norm, uid } from './util.js';

export function reviewPlan() {
  const s0 = store.get();
  if (!planDue(s0, today())) return;
  const rows = proposal(s0);
  const { next } = s0.plan;
  formSheet({
    title: `Månedsopsparing ${dayMonth(next)}`,
    intro: rows.some((r) => !r.price)
      ? `Der mangler en kurs for mindst én fond. Skriv antal og kurs fra din bank, når købet ${dayMonth(next)} er gennemført.`
      : rows.some((r) => r.estimated)
      ? `Der er ikke en kurs fra ${dayMonth(next)} for alle fonde endnu, så tallene er et skøn. Ret dem, så de passer med din bank.`
      : 'Regnet ud fra lukkekursen på købsdagen. Ret antal og kurs, hvis din bank viser noget andet.',
    fields: [
      ...rows.flatMap((r, i) => [
        { name: `q${i}`, label: `${r.name}: antal for ${kr(r.amount)}`, kind: 'number', min: 0, value: r.price ? inputNumber(r.qty) : '' },
        { name: `p${i}`, label: `Kurs ${dayMonth(r.date)}, kr.${r.estimated && r.price ? ' (skøn)' : ''}`, kind: 'money', min: 1, value: r.price ? money(r.price) : '' },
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

export function addPlanFund() {
  const { plan } = store.get();
  formSheet({
    title: 'Planlæg månedligt køb',
    intro: 'Intet bliver købt eller trukket i dag. På købsdagen foreslår appen købet, og du godkender det.',
    fields: [
      { name: 'name', label: 'Fond', placeholder: 'Fondens navn' },
      { name: 'amount', label: 'Beløb pr. måned, kr.', kind: 'money', min: 1 },
      ...(plan ? [] : [{ name: 'next', label: 'Første købsdag', kind: 'date', min: today(), value: dayIn(addMonths(monthOf(today()), 1), 1) }]),
      { name: 'xetra', label: 'Xetra-kode til daglige kurser (valgfri)', optional: true, placeholder: 'Koden på den tyske børs' },
    ],
    saveLabel: 'Planlæg',
    save: (o) => {
      const s = store.get();
      if (s.assets.some((a) => norm(a.name) === norm(o.name))) return 'Du har allerede et aktiv med det navn. Luk, og tryk på Ret under Månedsopsparing for at give det et beløb.';
      const xetra = o.xetra ? xetraCode(o.xetra) : '';
      if (xetra === null) return codeProblem(o.xetra);
      store.update((x) => planFund(x, { id: uid(), name: o.name, xetra, amount: o.amount, next: o.next }));
      if (xetra) refreshQuotes(true);
      toast('Købet er planlagt');
      return undefined;
    },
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

export function planCard(s, open) {
  const items = planItems(s);
  if (!items.length) {
    return card('Månedsopsparing', null, h('p', { class: 'muted' }, 'Planlæg faste køb i fonde. Intet tæller med i din formue, før købsdagen er nået, og du har godkendt købet.'),
      h('button', { class: 'btn', onclick: addPlanFund }, 'Planlæg første fond'),
      s.assets.length > 0 && h('button', { class: 'btn', onclick: editPlan }, 'Vælg blandt dine aktiver'));
  }
  const due = planDue(s, today());
  return card('Månedsopsparing', link('Ret', editPlan),
    h('div', null, h('div', { class: 'figure num' }, kr(items.reduce((n, i) => n + i.amount, 0))),
      h('p', { class: 'muted small' }, due ? `Købsdag ${dayMonth(s.plan.next)} venter på dig` : `Planlagt · næste køb ${dayMonth(s.plan.next)} ${s.plan.next.slice(0, 4)}`)),
    h('ul', { class: 'list' }, items.map((i) => {
      const a = s.assets.find((x) => x.id === i.assetId);
      return row(a.name, qtyAt(s, a, today()) > 0 ? 'Købes månedligt' : 'Ikke købt endnu', kr(i.amount), () => open(a.id));
    })),
    due && h('button', { class: 'btn primary', onclick: reviewPlan }, 'Gennemgå køb'),
    h('button', { class: 'btn', onclick: addPlanFund }, 'Tilføj fond til planen'));
}
export const planNotice = (s) => planDue(s, today()) && h('div', { class: 'demo' }, h('span', null, `Månedsopsparing ${dayMonth(s.plan.next)} er klar`), h('button', { onclick: reviewPlan }, 'Gennemgå'));

export function editQuoteKey() {
  const { key } = quotes();
  const keep = (v) => setQuoteKey(v).catch((e) => { console.error(e); toast('Nøglen kunne ikke gemmes.'); });
  formSheet({
    title: 'Daglige kurser',
    intro: 'Kræver en gratis nøgle fra alphavantage.co. Appen sender kun nøglen, fondenes koder og det, du søger på, aldrig antal eller beløb. Nøglen gemmes ukrypteret på denne telefon og kommer ikke med i backup.',
    fields: [{ name: 'key', label: key ? `Ny nøgle (den gemte slutter på ${key.slice(-4)})` : 'Nøgle', kind: 'secret', maxlength: 200 }],
    save: (o) => {
      const { key: clean, problem } = cleanKey(o.key);
      if (problem) return problem;
      keep(clean);
      return undefined;
    },
    remove: key && (() => { keep(''); }),
    removeLabel: 'Fjern nøgle',
  });
}

/** Find fonden på en anden børs. Brugeren vælger selv, for samme kode kan være et andet papir. */
export function findFund(id) {
  const a = store.get().assets.find((x) => x.id === id);
  const input = h('input', { name: 'text', value: a.name, maxlength: 80, autocomplete: 'off' });
  const status = h('p', { class: 'muted', role: 'status' }, 'Søg på en del af navnet, og vælg den fond, der svarer til din.');
  const list = h('ul', { class: 'list' });
  const go = h('button', { class: 'btn primary', type: 'submit' }, 'Søg');
  const use = (quote) => {
    store.update((s) => ({ ...s, assets: s.assets.map((x) => {
      if (x.id !== id) return x;
      const { quote: _, ...rest } = x;
      return quote ? { ...rest, quote } : rest;
    }) }));
    closeSheet();
    refreshQuotes(true);
  };
  const form = openSheet(`Find ${a.name}`, h('label', { class: 'field' }, h('span', null, 'Fondens navn'), input), go, status, list,
    a.quote && h('button', { class: 'btn', type: 'button', onclick: () => use(null) }, `Brug Xetra-koden ${a.xetra} igen`));
  form.addEventListener('submit', async () => {
    const text = input.value.trim();
    if (!text || go.disabled) return;
    go.disabled = true;
    list.replaceChildren();
    status.textContent = 'Søger …';
    try {
      const found = await findFunds(text, a.xetra);
      status.textContent = found.length ? 'Vælg kun en fond med præcis samme navn. Sammenlign bagefter kursen med din bank.' : 'Ingen fundet. Prøv færre ord, f.eks. kun udbyder og emne.';
      list.replaceChildren(...found.map((m) => row(m.name, `${m.symbol} · ${m.region}`, m.currency, () => use({ symbol: m.symbol, currency: m.currency }))));
    } catch (e) {
      if (!(e instanceof QuoteError)) console.error(e);
      status.textContent = e instanceof QuoteError ? e.message : QUOTE_TEXT.failed;
    }
    go.disabled = false;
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
      const st = q.status[a.id]?.code === sourceOf(a).symbol ? q.status[a.id] : null;
      return row(a.name, st?.error ?? `${a.quote?.symbol ?? a.xetra} · ${st ? `lukkekurs ${dayMonth(st.date)}` : 'ikke hentet endnu'}`, st?.price ? krExact(st.price) : '–', () => findFund(a.id));
    })) : h('p', { class: 'muted' }, 'Tryk på et aktiv, vælg "Ret aktiv og kurs", og skriv dets Xetra-kode.'),
    list.length > 0 && h('button', { class: 'btn', disabled: q.running, onclick: () => refreshQuotes(true) }, q.running ? 'Henter kurser …' : 'Hent kurser nu'));
}
