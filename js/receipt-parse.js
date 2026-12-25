// Fra kvitteringstekst til felter. Rene funktioner uden netværk eller skærm.
import { iso, toDate } from './dates.js';

const CURRENCIES = /\b(DKK|SEK|NOK|EUR|USD|GBP)\b|([€$£])/i;
const SYMBOLS = { '€': 'EUR', $: 'USD', '£': 'GBP' };
const AMOUNT = /(?<![\d.,])-?(?:\d{1,3}(?:([.,])\d{3})(?:\1\d{3})*|\d+)[.,]\d{2}(?![\d]|[.,]\d)-?/g;

/** Beløb på en kvittering har altid to decimaler, så sidste tegn er decimaltegnet: 1.234,50 og 1,234.50. */
export function receiptAmount(text) {
  const digits = text.replace(/\D/g, '');
  const n = Number(digits);
  return Number.isSafeInteger(n) ? (/^-|-$/.test(text) ? -n : n) : null;
}
const amounts = (line) => [...line.matchAll(AMOUNT)].map((m) => receiptAmount(m[0]));

const TOTALS = [/\b(at betale|til betaling|beløb at betale)\b/i, /\b(total|totalt|i alt|ialt|totalbeløb)\b/i, /\b(sum|beløb)\b/i, /\b(dankort|visa|mastercard|mobilepay|betalingskort)\b/i];
const NOT_TOTAL = /(sub-?total|mellemsum|rabat|sparet|bespar|byttepenge|retur|afrunding|ekskl|excl|heraf)/i;
const isTax = (line) => /\bmoms/i.test(line) && !/in[ck]l/i.test(line);
const NOT_ITEM = /(moms|total|i alt|ialt|at betale|til betaling|\bsum\b|beløb|dankort|visa|mastercard|mobilepay|kontant|byttepenge|afrunding|kort)/i;

function findTotal(lines) {
  for (const word of TOTALS) {
    let hit = null;
    lines.forEach((line, i) => {
      if (!word.test(line) || NOT_TOTAL.test(line) || isTax(line)) return;
      let found = amounts(line);
      // Beløbet kan stå alene på næste linje.
      const next = lines[i + 1] ?? '';
      if (!found.length && !/[a-zæøå]{4}/i.test(next)) found = amounts(next);
      if (found.length) hit = { line: i, total: found.at(-1), text: `${line} ${next}` };
    });
    if (hit) return hit;
  }
  return { line: lines.length, total: null, text: '' };
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
/** Gyldig dato, der ikke ligger i fremtiden. Ellers null. */
function realDate(y, m, d, today) {
  const year = Number(y) < 100 ? 2000 + Number(y) : Number(y);
  const s = `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return year >= 2000 && iso(toDate(s)) === s && s <= today ? s : null;
}
function findDate(text, today) {
  const found = [
    ...[...text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)].map((m) => [m.index, m[1], m[2], m[3]]),
    ...[...text.matchAll(/(?<![\d.,-])(\d{1,2})([./-])(\d{1,2})\2(\d{4}|\d{2})(?!\d)/g)].map((m) => [m.index, m[4], m[3], m[1]]),
    ...[...text.matchAll(/\b(\d{1,2})\.? (jan|feb|mar|apr|maj|jun|jul|aug|sep|okt|nov|dec)[a-z]*\.? (\d{4}|\d{2})\b/gi)].map((m) => [m.index, m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, m[1]]),
  ].sort((a, b) => a[0] - b[0]);
  for (const [, y, m, d] of found) { const s = realDate(y, m, d, today); if (s) return s; }
  return null;
}

// Butik → art. Navnet er det, der skrives i noten.
const SHOPS = [
  ['dagligvarer', ['Netto', 'Rema 1000', 'Føtex', 'Bilka', 'Meny', 'SuperBrugsen', 'Kvickly', 'Dagli\'Brugsen', 'Brugsen', 'Coop 365', 'Lidl', 'Aldi', 'Spar', 'Min Købmand', 'Let-Køb', 'Løvbjerg', 'Irma', 'Nemlig.com', 'Normal']],
  ['cafe', ['McDonald\'s', 'Burger King', 'Sunset Boulevard', 'Espresso House', 'Joe & The Juice', 'Starbucks', 'Lagkagehuset', 'Max Burgers', 'Domino\'s', 'Wolt', 'Just Eat', '7-Eleven']],
  ['transport', ['Circle K', 'Q8', 'Shell', 'OK Benzin', 'Uno-X', 'F24', 'Ingo', 'DSB', 'Rejsekort', 'Movia', 'EasyPark', 'Apcoa', 'Parkman']],
  ['fritid', ['H&M', 'Zara', 'Magasin', 'Matas', 'Elgiganten', 'Power', 'Sport 24', 'Intersport', 'Bog & Idé', 'BR', 'Imerco', 'Søstrene Grene', 'Flying Tiger', 'Tiger', 'Nordisk Film', 'Cinemaxx']],
  ['bolig', ['IKEA', 'JYSK', 'Bauhaus', 'Silvan', 'Jem & Fix', 'Harald Nyborg', 'XL-BYG', 'Stark']],
];
const plain = (s) => s.toLocaleLowerCase('da').replace(/ø|ö/g, 'o').replace(/æ|ä/g, 'ae').replace(/å|aa/g, 'a').replace(/é/g, 'e').replace(/[^a-z0-9]+/g, ' ').trim();
const KNOWN = SHOPS.flatMap(([kind, list]) => list.map((name) => ({ kind, name, key: plain(name) }))).sort((a, b) => b.key.length - a.key.length);
/** Kendt butik i en tekst. Hele ord, så "Spar" ikke findes i "Sparet". */
export function knownShop(text) {
  const t = ` ${plain(text)} `;
  return KNOWN.find((s) => t.includes(` ${s.key} `)) ?? null;
}

function findMerchant(lines) {
  // Butikken står øverst. En kendt kæde i de første linjer vinder over et tilfældigt første ord.
  const head = lines.slice(0, 6);
  for (const line of head) { const shop = knownShop(line); if (shop) return shop.name; }
  return head.find((l) => /[a-zæøå]{3}/i.test(l) && !amounts(l).length && !/(kvittering|velkommen|tlf|telefon|cvr|www|dato|\d{4} [a-zæøå])/i.test(l)) ?? null;
}

const LINE = /^(.*?[a-zæøå]{2}.*?)\s+(-?(?:\d{1,3}(?:[.,]\d{3})+|\d+)[.,]\d{2}-?)(?: ?[a-z*]{1,3})?$/i;
function findItems(lines) {
  return lines.filter((l) => !NOT_ITEM.test(l)).map((l) => l.match(LINE)).filter(Boolean)
    .map(([, name, amount]) => ({ name, amount: /rabat|sparet/i.test(name) ? -Math.abs(receiptAmount(amount)) : receiptAmount(amount) }));
}

/** Læser rå kvitteringstekst med regler. Returnerer samme form som billedmodellen. */
export function parseReceiptText(text, today) {
  const lines = String(text).split(/\r?\n/).map((l) => l.replace(/[\t\u00a0 ]+/g, ' ').trim()).filter(Boolean);
  const { line, total, text: near } = findTotal(lines);
  const cur = near.match(CURRENCIES);
  return {
    readable: lines.join('').replace(/[^a-zæøå0-9]/gi, '').length >= 8,
    merchant: findMerchant(lines), date: findDate(lines.join('\n'), today), total,
    currency: /\bkr\b/i.test(near) || !cur ? 'DKK' : (cur[1] ?? SYMBOLS[cur[2]]).toUpperCase(),
    items: findItems(lines.slice(0, line)), kind: null,
  };
}

const ore = (v) => (Number.isSafeInteger(v) && Math.abs(v) <= 1e10 ? v : null);
/** Kontrollerer et svar fra enhver tjeneste, før appen bruger det. Tvivl bliver til null, aldrig til et gæt. */
export function cleanReceipt(raw, today) {
  const text = (v, max) => (typeof v === 'string' && v.trim() ? v.replace(/\s+/g, ' ').trim().slice(0, max) : null);
  const merchant = text(raw?.merchant, 60);
  const shop = merchant && knownShop(merchant);
  const [y, m, d] = /^\d{4}-\d{2}-\d{2}$/.test(raw?.date) ? raw.date.split('-') : [];
  const currency = text(raw?.currency, 3)?.toUpperCase() ?? 'DKK';
  const read = ore(raw?.total);
  const paid = read > 0 ? read : null;
  return {
    readable: raw?.readable !== false, merchant, date: y ? realDate(y, m, d, today) : null,
    // Et beløb i fremmed valuta må ikke bogføres som kroner.
    total: currency === 'DKK' ? paid : null, foreign: currency !== 'DKK' && paid ? { currency, amount: paid } : null,
    items: (Array.isArray(raw?.items) ? raw.items : []).map((i) => ({ name: text(i?.name, 80), amount: ore(i?.amount) })).filter((i) => i.name && i.amount !== null).slice(0, 150),
    kind: shop?.kind ?? (SHOPS.some(([k]) => k === raw?.kind) ? raw.kind : null),
  };
}
export const KINDS = SHOPS.map(([k]) => k);

const NAMES = { dagligvarer: /dagligvare|mad|supermarked|indkøb/i, cafe: /restaurant|caf|takeaway|spise/i, transport: /transport|bil|benzin|rejse/i, fritid: /fritid|tøj|fornøjelse|shopping/i, bolig: /bolig|hjem|hus/i };
/** Foreslår en af brugerens egne kategorier: først det, du plejer at vælge for butikken, så butikkens art. */
export function suggestCategory(receipt, state) {
  const own = state.categories.filter((c) => c.type === 'expense');
  const name = plain(receipt.merchant ?? '');
  const last = name && state.transactions.filter((t) => t.type === 'expense' && plain(t.note ?? '') === name).sort((a, b) => b.date.localeCompare(a.date))[0];
  if (last) return last.categoryId;
  if (!receipt.kind) return null;
  // Navnet tæller før id'et, så en omdøbt kategori ikke foreslås forkert.
  return (own.find((c) => c.id === receipt.kind && NAMES[receipt.kind].test(c.name)) ?? own.find((c) => NAMES[receipt.kind].test(c.name)))?.id ?? null;
}
