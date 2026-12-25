// Kvitteringsflow i bundarket: billede → scanning → udfyldt formular. Intet gemmes, før brugeren godkender.
import * as store from './store.js';
import { h, toast } from './dom.js';
import { today } from './dates.js';
import { krExact, parseMoney } from './format.js';
import { money } from './util.js';
import { formSheet, holdSheet, onSheetGone, openSheet } from './sheet.js';
import { prepareImage } from './receipt-image.js';
import { suggestCategory } from './receipt-parse.js';
import { SAMPLES, scanReceipt } from './receipt-service.js';
import { scanner, setScanner } from './receipts.js';

const TIMEOUT = 60000;

/** To knapper: kamera og fotobibliotek. onphoto(file) kaldes med det valgte billede. */
function photoButtons(onphoto, problem, [camera, library]) {
  const button = (text, capture) => {
    const input = h('input', {
      type: 'file', accept: 'image/*', capture: capture && 'environment', hidden: true,
      onchange: () => { const file = input.files[0]; input.value = ''; if (file) onphoto(file); },
      // Afvist kameraadgang ser for en webapp ud som et annulleret valg.
      oncancel: () => { problem(capture ? 'Der blev ikke taget et billede. Virker kameraet ikke, så tjek kameraadgangen i iPhones Indstillinger, vælg et foto, eller tast beløbet selv.' : ''); },
    });
    return [h('button', { type: 'button', class: 'btn', onclick: () => input.click() }, text), input];
  };
  return h('div', { class: 'pair' }, button(camera, true), button(library, false));
}

/** Vises øverst i "Ny postering". draft() giver det, der allerede er tastet. */
export function scanButtons(draft, edit) {
  const message = h('p', { class: 'muted small', role: 'status' });
  return h('div', { class: 'scan' }, photoButtons((file) => openPhoto(file, draft(), edit, (t) => { message.textContent = t; }), (t) => { message.textContent = t; }, ['Scan kvittering', 'Vælg foto']), message);
}

async function openPhoto(file, draft, edit, problem) {
  let photo;
  problem('Åbner billedet …');
  try { photo = await prepareImage(file); } catch (e) {
    console.error(e);
    return problem('Billedet kunne ikke åbnes. Prøv et andet, eller tast beløbet selv.');
  }
  // Er arket lukket imens, skal det ikke dukke op igen.
  if (!document.getElementById('sheet').open) return undefined;
  return previewSheet(photo, draft, edit);
}

const photoEl = (image, big) => {
  const img = h('img', { src: image, alt: 'Billede af kvitteringen' });
  const el = h('button', { type: 'button', class: `receipt ${big ? 'big' : ''}`, 'aria-label': 'Vis kvitteringen større eller mindre', 'aria-expanded': String(Boolean(big)),
    onclick: () => el.setAttribute('aria-expanded', String(el.classList.toggle('big'))) }, img);
  return el;
};

function previewSheet(photo, draft, edit) {
  const isTest = scanner().provider === 'test';
  const status = h('p', { class: 'scan-status', role: 'status' });
  const frame = h('div', { class: 'preview' }, h('img', { src: photo.image, alt: 'Billede af kvitteringen' }));
  const own = h('textarea', { class: 'search paste', rows: 5, hidden: true, 'aria-label': 'Kvitteringens tekst', placeholder: 'Indsæt teksten fra en kvittering' });
  let sample = 'netto';
  const samples = isTest && h('div', { class: 'scan' },
    h('p', { class: 'muted small' }, 'Testtilstand: dit billede bliver ikke læst. Vælg et eksempel.'),
    h('div', { class: 'chips' }, [...Object.entries(SAMPLES).map(([id, [name]]) => [id, name]), ['egen', 'Egen tekst']].map(([id, name]) => h('label', null,
      h('input', { type: 'radio', name: 'sample', value: id, checked: id === sample, onchange: () => { sample = id; own.hidden = id !== 'egen'; } }), h('span', null, name)))), own);
  const again = h('div', { class: 'scan' }, photoButtons((file) => openPhoto(file, draft, edit, say), say, ['Tag nyt billede', 'Vælg andet']));
  const start = h('button', { type: 'button', class: 'btn primary', onclick: run }, 'Scan kvittering');
  const manual = h('button', { type: 'button', class: 'btn', onclick: () => edit({ ...draft, receipt: { image: photo.image, items: [] } }) }, 'Tast beløbet selv');
  let control = null;
  function say(text) { status.textContent = text; }

  async function run() {
    control = new AbortController();
    const mine = control;
    const timer = setTimeout(() => mine.abort(new DOMException('', 'TimeoutError')), TIMEOUT);
    frame.classList.add('busy');
    start.hidden = again.hidden = true;
    if (samples) samples.hidden = true;
    say('Scanner kvittering …');
    try {
      const found = await scanReceipt({ provider: scanner().provider, key: scanner().key, image: photo.image, today: today(), sample, text: own.value, signal: mine.signal });
      if (!mine.signal.aborted && document.getElementById('sheet').open) edit(filled(found, draft, photo, isTest && sample));
    } catch (e) {
      if (mine.signal.aborted && mine.signal.reason?.name !== 'TimeoutError') return;
      if (!e.code) console.error(e);
      say(e.code ? e.message : 'Kvitteringen kunne ikke aflæses.');
      start.textContent = 'Prøv igen';
      start.hidden = again.hidden = false;
      if (samples) samples.hidden = false;
    } finally { clearTimeout(timer); frame.classList.remove('busy'); }
  }

  openSheet('Kvittering', frame, status, samples, start, again, manual);
  holdSheet();
  onSheetGone(() => control?.abort());
  if (photo.blurry) say('Billedet ser sløret eller tomt ud. Tag et nyt, eller scan det alligevel.');
  else if (!isTest) run();
}

/** Det, brugeren selv har tastet, vinder over scanningen. */
function filled(r, draft, photo, sample) {
  const categoryId = suggestCategory(r, store.get());
  const sum = r.items.reduce((n, i) => n + i.amount, 0);
  const typed = draft.amountText?.trim();
  const old = r.date && (new Date(today()) - new Date(r.date)) / 864e5 > 90;
  const notes = [
    sample && (sample === 'egen' ? 'Læst fra den tekst, du indsatte, ikke fra billedet.' : 'Testdata: tallene er et eksempel og er ikke læst fra dit billede.'),
    r.foreign && `Beløbet er ${krExact(r.foreign.amount).replace('kr.', r.foreign.currency)}. Skriv det i kroner.`,
    !r.total && !r.foreign && 'Totalbeløbet kunne ikke læses. Skriv det selv.',
    typed && r.total && parseMoney(typed) !== r.total && `Dit eget beløb er beholdt. Kvitteringen siger ${krExact(r.total)}`,
    r.total && r.items.length > 0 && Math.abs(sum - r.total) > 100 && `Varelinjerne giver ${krExact(sum)}, så tjek beløbet.`,
    !r.date && 'Datoen kunne ikke læses. Tjek den nedenfor.',
    old && 'Datoen ligger langt tilbage. Tjek den.',
    !categoryId && 'Butikken er ukendt. Vælg selv kategori.',
  ].filter(Boolean);
  return {
    ...draft, type: 'expense', categoryId: categoryId ?? draft.categoryId, amountText: typed || (r.total ? money(r.total) : ''),
    note: draft.note?.trim() || r.merchant || '', date: r.date ?? draft.date,
    receipt: { image: photo.image, items: r.items, notes },
  };
}

/** Billede, forbehold og varelinjer øverst i formularen. */
export const receiptBlock = (receipt) => h('div', { class: 'scan' },
  h('div', { class: 'receipt-row' }, photoEl(receipt.image),
    h('div', { class: 'small' }, receipt.notes?.length ? h('ul', { class: 'notes' }, receipt.notes.map((n) => h('li', null, n)))
      : h('p', { class: 'muted' }, receipt.notes ? 'Tjek tallene, og godkend. Tryk på billedet for at gøre det større.' : 'Tryk på billedet for at gøre det større.'))),
  receipt.items.length > 0 && h('details', null, h('summary', null, receipt.items.length === 1 ? '1 varelinje' : `${receipt.items.length} varelinjer`),
    h('table', null, h('tbody', null, receipt.items.map((i) => h('tr', null, h('td', null, i.name), h('td', { class: 'num' }, krExact(i.amount))))))));

/** Indstilling under Mere. */
export function editKey(done) {
  const { key } = scanner();
  const keep = async (next) => { try { await setScanner(next); } catch (e) { console.error(e); toast('Nøglen kunne ikke gemmes.'); } done(); };
  formSheet({
    title: 'Claude API-nøgle',
    intro: 'Billedet sendes til Anthropic, når du scanner, og hver scanning koster lidt på din egen API-konto. Nøglen gemmes ukrypteret på denne telefon og kommer ikke med i backup. Brug en separat nøgle med et lavt forbrugsloft.',
    fields: [{ name: 'key', label: key ? `Ny nøgle (den gemte slutter på ${key.slice(-4)})` : 'Nøgle', kind: 'secret', placeholder: 'sk-ant-…', maxlength: 300 }],
    save: (o) => {
      if (!/^sk-ant-[\w-]{10,}$/.test(o.key)) return 'Det ligner ikke en Claude API-nøgle. Den begynder med sk-ant-.';
      if (o.key.startsWith('sk-ant-admin')) return 'Det er en administratornøgle. Brug en almindelig API-nøgle.';
      keep({ provider: 'claude', key: o.key });
      return undefined;
    },
    remove: key && (() => { keep({ provider: 'test', key: '' }); }),
    removeLabel: 'Fjern nøgle',
  });
}
