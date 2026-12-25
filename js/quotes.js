// Daglige lukkekurser fra Alpha Vantage (Xetra, eller en anden børs brugeren har valgt) og valutakurs fra Frankfurter (ECB).
// Ren service: intet gemmes her. En anden kurskilde kan erstatte fetchCloses.
import { addDays, iso, toDate } from './dates.js';

export class QuoteError extends Error {
  constructor(code) { super(QUOTE_TEXT[code]); this.code = code; }
}
export const QUOTE_TEXT = {
  offline: 'Ingen forbindelse til kurstjenesten.',
  key: 'Nøglen blev afvist. Tjek den.',
  limit: 'Dagens gratis opslag er brugt, eller der blev spurgt for hurtigt. Prøv igen senere.',
  symbol: 'Ikke fundet på Xetra. Tryk her for at søge efter fonden.',
  premium: 'Kurstjenesten kræver betaling for denne kurs.',
  failed: 'Kurstjenesten svarede ikke som ventet.',
};

// Kopieret tekst har ofte mellemrum og usynlige tegn med.
const squeeze = (text) => String(text ?? '').normalize('NFKC').replace(/[\s\p{Cf}\p{Cc}]/gu, '');

/** Hvorfor en Xetra-kode afvises. Tom tekst, hvis den er i orden. */
export function codeProblem(text) {
  if (xetraCode(text)) return '';
  const t = squeeze(text);
  if (/^[A-Za-z]{2}[A-Za-z0-9]{9}\d$/.test(t)) return 'Det ligner et ISIN-nummer. Her skal du bruge den korte kode fra den tyske børs, typisk 4 tegn.';
  if (/^[A-Za-z0-9]{9,}$/.test(t)) return 'Koden er for lang. Den er typisk 4 tegn. Nøglen fra Alpha Vantage skal ikke stå her, men under Daglige kurser.';
  return 'Xetra-koden må kun være bogstaver og tal, f.eks. ABCD.';
}

/** Nøglen uden mellemrum, usynlige tegn og punktum til sidst, eller { problem }. */
export function cleanKey(text) {
  const key = squeeze(text).replace(/[.,;]+$/, '');
  if (/^[A-Za-z0-9]{8,40}$/.test(key)) return { key };
  if (/^[A-Za-z0-9]{1,7}$/.test(key)) return { problem: 'Det er for kort til at være nøglen, som typisk er 16 tegn. Fondens kode skal stå på selve fonden.' };
  if (/^[A-Za-z0-9]+$/.test(key)) return { problem: 'Det er for langt til at være nøglen, som typisk er 16 tegn. Indsæt kun selve nøglen.' };
  return { problem: 'Der er andet end bogstaver og tal med. Indsæt kun selve nøglen, typisk 16 tegn.' };
}

/** "abcd", "ABCD.DE" og "ABCD.DEX" bliver til "ABCD". Null, hvis det ikke er en kode. */
export function xetraCode(text) {
  const code = squeeze(text).toUpperCase().replace(/\.(DEX?|XETRA)$/, '');
  return /^[A-Z0-9]{1,8}$/.test(code) ? code : null;
}

const validDate = (d) => /^\d{4}-\d\d-\d\d$/.test(d) && iso(toDate(d)) === d;

async function json(fetcher, url) {
  let res;
  try { res = await fetcher(url, { signal: globalThis.AbortSignal?.timeout?.(20000), credentials: 'omit', referrerPolicy: 'no-referrer' }); } catch { throw new QuoteError('offline'); }
  if (res.status === 429) throw new QuoteError('limit');
  if (!res.ok) throw new QuoteError('failed');
  try { return await res.json(); } catch { throw new QuoteError('failed'); }
}

/** Valutaer, der kan regnes om. GBX er pence. */
export const CURRENCIES = ['EUR', 'USD', 'GBP', 'GBX', 'CHF'];
export const validSymbol = (t) => typeof t === 'string' && /^[A-Z0-9-]{1,12}(\.[A-Z]{2,4})?$/.test(t);
/** Hvor kursen hentes: brugerens eget valg, ellers Xetra-koden. */
export const sourceOf = (asset) => asset.quote ?? { symbol: `${asset.xetra}.DEX`, currency: 'EUR' };

/** Spørger kurstjenesten og oversætter dens fejl. */
async function ask(fetcher, query, key) {
  const body = await json(fetcher, `https://www.alphavantage.co/query?${query}&apikey=${encodeURIComponent(key)}`);
  // Fejl kommer som tekst med status 200. Teksten kan indeholde nøglen og vises derfor aldrig.
  const error = String(body?.['Error Message'] ?? '');
  const info = String(body?.Information ?? body?.Note ?? '');
  if (error) throw new QuoteError(/apikey/i.test(error) ? 'key' : 'symbol');
  if (/demo\b.*api key/i.test(info)) throw new QuoteError('key');
  if (info) throw new QuoteError(/premium (endpoint|feature)/i.test(info) ? 'premium' : 'limit');
  return body;
}

/** Fonde og aktier, der ligner teksten: [{ symbol, name, region, currency }]. Kun valutaer, vi kan regne om. */
export async function searchFunds({ text, key, fetcher = (...a) => fetch(...a) }) {
  const body = await ask(fetcher, `function=SYMBOL_SEARCH&keywords=${encodeURIComponent(text)}`, key);
  if (!Array.isArray(body?.bestMatches)) throw new QuoteError('failed');
  return body.bestMatches.map((m) => ({ symbol: m?.['1. symbol'], name: String(m?.['2. name'] ?? '').slice(0, 80), region: String(m?.['4. region'] ?? '').slice(0, 40), currency: m?.['8. currency'] }))
    .filter((m) => validSymbol(m.symbol) && CURRENCIES.includes(m.currency)).slice(0, 10);
}

/** Op til 100 dages lukkekurser i børsens valuta: [{ date, close }], nyeste først. */
export async function fetchCloses({ symbol, key, fetcher = (...a) => fetch(...a) }) {
  const body = await ask(fetcher, `function=TIME_SERIES_DAILY&symbol=${encodeURIComponent(symbol)}&outputsize=compact`, key);
  const series = body?.['Time Series (Daily)'];
  if (!series || typeof series !== 'object') throw new QuoteError('symbol');
  const list = Object.entries(series).map(([date, v]) => ({ date, close: Number(v?.['4. close']) }))
    .filter((x) => validDate(x.date) && Number.isFinite(x.close) && x.close > 0 && x.close < 1e7);
  if (!list.length) throw new QuoteError('failed');
  return list.sort((a, b) => b.date.localeCompare(a.date));
}

/** Kroner pr. enhed af valutaen pr. dato fra og med from. */
export async function fetchRates({ from, currency = 'EUR', fetcher = (...a) => fetch(...a) }) {
  const unit = currency === 'GBX' ? 'GBP' : currency;
  const body = await json(fetcher, `https://api.frankfurter.dev/v1/${addDays(from, -10)}..?base=EUR&symbols=DKK${unit === 'EUR' ? '' : `,${unit}`}`);
  const list = Object.entries(body?.rates ?? {}).map(([date, v]) => ({ date, euro: Number(v?.DKK), per: unit === 'EUR' ? 1 : Number(v?.[unit]) }))
    .filter((x) => validDate(x.date) && x.euro > 5 && x.euro < 10 && x.per > 0)
    .map(({ date, euro, per }) => ({ date, rate: euro / per / (currency === 'GBX' ? 100 : 1) }));
  if (!list.length) throw new QuoteError('failed');
  return list.sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * Kurser i ører fra den dag, aktivet blev oprettet, og altid den nyeste.
 * Weekender og helligdage bruger seneste valutakurs.
 */
export function toPrices({ assetId, closes, rates, from, today }) {
  const past = closes.filter((c) => c.date <= today);
  return past.filter((c, i) => i === 0 || c.date >= from).flatMap(({ date, close }) => {
    const rate = rates.find((r) => r.date <= date)?.rate;
    const price = rate ? Math.round(close * rate * 100) : 0;
    return price > 0 ? [{ assetId, date, price }] : [];
  });
}

/** Timer mellem automatiske hentninger, så de 25 gratis opslag om dagen rækker. */
export const hoursBetween = (funds) => Math.max(6, Math.ceil((funds * 24) / 20));
