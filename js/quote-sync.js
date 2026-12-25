// Henter daglige kurser i baggrunden. Nøglen ligger uden for appens state, så den ikke kommer med i backup.
import * as db from './db.js';
import * as store from './store.js';
import { today } from './dates.js';
import { setPrices } from './invest.js';
import { fetchCloses, fetchRates, hoursBetween, QuoteError, QUOTE_TEXT, searchFunds, sourceOf, toPrices } from './quotes.js';

let settings = { key: '', tried: 0, status: {} };
let running = false;
let again = false; // et aktiv blev tilføjet, mens der blev hentet
let changed = () => {};
export const quotes = () => ({ ...settings, running });
const tracked = () => store.get().assets.filter((a) => a.xetra);
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

async function save(next) {
  settings = { ...settings, ...next };
  await db.write('kurser', settings);
}
export async function setQuoteKey(key) {
  await save({ key, tried: 0, status: {} });
  changed();
  if (key) refreshQuotes(true);
}

/** Søger på tekst og, hvis det ikke giver noget, på fondens kode. */
export async function findFunds(text, code) {
  const { key } = settings;
  const found = await searchFunds({ text, key });
  if (found.length || !code || code === text) return found;
  await sleep(1300);
  return searchFunds({ text: code, key });
}

/** Henter kurser, hvis der er en nøgle, og der er gået længe nok. force: brugeren har selv bedt om det. */
export async function refreshQuotes(force = false) {
  const assets = tracked();
  const waited = Date.now() - settings.tried;
  if (running && force) again = true;
  if (running || !settings.key || !assets.length || !store.isWritable()) return;
  if (!force && waited >= 0 && waited < hoursBetween(assets.length) * 36e5) return;
  running = true;
  changed();
  const status = {};
  const { key } = settings;
  try {
    const first = (id) => store.get().prices.reduce((m, p) => (p.assetId === id && p.date < m ? p.date : m), today());
    const rates = {}; // pr. valuta
    for (const [i, a] of assets.entries()) {
      const { symbol, currency } = sourceOf(a);
      try {
        if (i) await sleep(1300); // gratis nøgler må spørge én gang i sekundet
        const closes = await fetchCloses({ symbol, key });
        rates[currency] ??= await fetchRates({ from: closes.at(-1).date, currency });
        // Aktivet kan være rettet eller slettet imens.
        if (!store.get().assets.some((x) => x.id === a.id && x.xetra && sourceOf(x).symbol === symbol)) continue;
        const list = toPrices({ assetId: a.id, closes, rates: rates[currency], from: first(a.id), today: today() });
        if (!list.length) throw new QuoteError('failed');
        const known = new Map(store.get().prices.filter((p) => p.assetId === a.id).map((p) => [p.date, p.price]));
        const fresh = list.filter((p) => known.get(p.date) !== p.price);
        if (fresh.length) store.replace(setPrices(store.get(), fresh));
        status[a.id] = { code: symbol, date: list[0].date, price: list[0].price };
      } catch (e) {
        if (!(e instanceof QuoteError)) console.error(e);
        const code = e instanceof QuoteError ? e.code : 'failed';
        status[a.id] = { code: symbol, error: a.quote && code === 'symbol' ? 'Ikke fundet. Tryk her for at vælge en anden.' : QUOTE_TEXT[code] };
        if (['offline', 'limit', 'key'].includes(code)) {
          for (const b of assets.slice(i + 1)) status[b.id] = { code: sourceOf(b).symbol, error: QUOTE_TEXT[code] };
          break;
        }
      }
    }
    const offline = Object.values(status).some((x) => x.error === QUOTE_TEXT.offline);
    if (settings.key === key) await save({ status, tried: offline ? 0 : Date.now() });
  } catch (e) { console.error(e); }
  running = false;
  changed();
  if (again) { again = false; await sleep(1300); refreshQuotes(true); }
}

export async function startQuotes(onchange) {
  changed = onchange;
  try { settings = { ...settings, ...await db.read('kurser') }; } catch (e) { console.error(e); }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshQuotes(); });
  addEventListener('online', () => refreshQuotes());
  changed();
  refreshQuotes();
}
