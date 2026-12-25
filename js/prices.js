// Import af kurser fra CSV eller JSON. Intet gemmes her: resultatet vises til godkendelse først.
import { csvCell } from './backup.js';
import { parseNumber } from './format.js';
import { lastPriceDate, parseDate } from './invest.js';
import { priceAt } from './calc.js';
import { norm } from './util.js';

const COLUMNS = {
  ticker: ['ticker', 'symbol', 'kode', 'isin'],
  name: ['navn', 'name', 'aktiv', 'papir', 'værdipapir'],
  price: ['kurs', 'price', 'pris', 'close', 'lukkekurs'],
  date: ['dato', 'date'],
  currency: ['valuta', 'currency'],
};
const columnOf = (header) => Object.keys(COLUMNS).find((k) => COLUMNS[k].includes(norm(header)));

function splitCsv(text) {
  const first = text.split(/\r?\n/, 1)[0];
  const sep = [';', '\t', ','].find((c) => first.includes(c)) || ';';
  const rows = [[]];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === sep) { rows.at(-1).push(cell); cell = ''; } else if (c === '\n') { rows.at(-1).push(cell); cell = ''; rows.push([]); } else if (c !== '\r') cell += c;
  }
  rows.at(-1).push(cell);
  return { sep, rows: rows.filter((r) => r.some((x) => x.trim())) };
}

function fromCsv(text) {
  const { sep, rows } = splitCsv(text);
  let keys = rows[0]?.map(columnOf) ?? [];
  const hasHeader = keys.includes('price');
  if (!hasHeader) keys = ['any', 'price', 'date'];
  // I kommasepareret CSV er punktum altid decimaltegn; ellers læses tallet som dansk.
  const number = sep === ',' ? (v) => (/^\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : null) : parseNumber;
  return rows.slice(hasHeader ? 1 : 0).map((r) => {
    const o = {};
    keys.forEach((k, i) => { if (k && r[i]?.trim()) o[k] = r[i].trim(); });
    return { ...o, price: o.price === undefined ? null : number(o.price) };
  });
}

function fromJson(text) {
  const raw = JSON.parse(text);
  const list = Array.isArray(raw) ? raw : raw?.kurser ?? raw?.prices ?? Object.entries(raw ?? {}).map(([any, v]) => (v && typeof v === 'object' ? { any, ...v } : { any, price: v }));
  if (!Array.isArray(list)) throw new Error('format');
  return list.map((x) => {
    const o = {};
    for (const [k, v] of Object.entries(x && typeof x === 'object' ? x : {})) { const c = k === 'any' ? 'any' : columnOf(k); if (c) o[c] = v; }
    const p = o.price;
    return { ...o, price: typeof p === 'number' ? p : typeof p === 'string' ? (/^\d+(\.\d+)?$/.test(p) ? Number(p) : parseNumber(p)) : null };
  });
}

/** Returnerer { found: [{assetId, name, price, date, before}], problems: [tekst] }. */
export function parsePrices(raw, state, today) {
  const text = raw.replace(/^\ufeff/, '').trim();
  let rows;
  try { rows = /^[[{]/.test(text) ? fromJson(text) : fromCsv(text); } catch { return { found: [], problems: ['Indholdet er ikke gyldig CSV eller JSON.'] }; }
  const by = (field, v) => { const hits = v ? state.assets.filter((a) => a[field] && norm(a[field]) === norm(v)) : []; return hits.length === 1 ? hits[0] : null; };
  const found = new Map();
  const problems = [];
  for (const [i, r] of rows.entries()) {
    const label = String(r.ticker || r.name || r.any || `Række ${i + 1}`).slice(0, 60);
    const asset = by('ticker', r.ticker) || by('name', r.name) || by('ticker', r.any) || by('name', r.any);
    const date = r.date ? parseDate(r.date) : today;
    const price = Number.isFinite(r.price) ? Math.round(r.price * 100) : null;
    if (!asset) problems.push(`${label}: findes ikke blandt dine aktiver`);
    else if (r.currency && norm(r.currency) !== 'dkk') problems.push(`${label}: kursen er i ${String(r.currency).slice(0, 8)}, men skal være i DKK`);
    else if (price === null || !Number.isSafeInteger(price) || price <= 0) problems.push(`${label}: ugyldig kurs`);
    else if (!date) problems.push(`${label}: ugyldig dato`);
    else if (date > today) problems.push(`${label}: datoen ligger i fremtiden`);
    else found.set(`${asset.id}|${date}`, { assetId: asset.id, name: asset.name, price, date, before: priceAt(state, asset.id, date) });
  }
  if (!rows.length) problems.push('Der er ingen rækker.');
  return { found: [...found.values()], problems };
}

/** De nuværende kurser i importformatet, klar til at rette i Numbers eller Excel. */
export function pricesCsv(state, today) {
  const rows = state.assets.map((a) => {
    const p = priceAt(state, a.id, today);
    return [csvCell(a.ticker || ''), csvCell(a.name), `${Math.floor(p / 100)},${String(p % 100).padStart(2, '0')}`, lastPriceDate(state, a.id) || today].join(';');
  });
  return `\ufeff${['Ticker;Navn;Kurs;Dato', ...rows].join('\r\n')}\r\n`;
}
