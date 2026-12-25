// Fælles byggeklodser til skærmene.
import { h } from './dom.js';
import { kr, percent } from './format.js';

export const tone = (n) => (n > 0 ? 'up' : n < 0 ? 'down' : 'muted');
export const arrow = (n) => (n > 0 ? '▲ ' : n < 0 ? '▼ ' : '');
export const card = (title, action, ...body) => h('section', { class: 'card' }, h('header', null, h('h2', null, title), action), ...body);
export const link = (text, onclick) => h('button', { class: 'link', onclick }, text);
export const row = (title, sub, value, onclick, valueSub) => h('li', null, h('button', { class: 'row', type: 'button', onclick },
  h('span', null, title, h('small', null, sub)), h('span', { class: 'num' }, value, valueSub && h('small', null, valueSub))));
export const gainText = (amount, pct) => `${arrow(amount)}${kr(amount, { plus: true })}${pct === null ? '' : ` (${percent(pct, { plus: true })})`}`;
/** Vælger med knapper. options: [[værdi, tekst]]. */
export const chips = (name, label, options, value, onchange) => h('div', { class: 'chips', role: 'radiogroup', 'aria-label': label }, options.map(([v, text]) =>
  h('label', null, h('input', { type: 'radio', name, value: v, checked: v === value, onchange: () => onchange(v) }), h('span', null, text))));
