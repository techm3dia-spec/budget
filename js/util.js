// Små fælles hjælpere til redigeringsarkene.
import { inputNumber } from './format.js';

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);
/** Ører som redigerbar tekst i kroner. */
export const money = (ore) => (ore % 100 ? (ore / 100).toFixed(2).replace('.', ',') : inputNumber(ore / 100));
export const norm = (v) => String(v ?? '').trim().toLocaleLowerCase('da');
export const upsert = (list, item) => (list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item]);
export const without = (list, id) => list.filter((x) => x.id !== id);
