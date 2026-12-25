import { h } from './dom.js';
import { dayMonth, kr } from './format.js';

const W = 354, H = 178, R = 8, T = 14, B = 26;

function ticks(min, max) {
  const raw = (max - min || Math.abs(max) || 100000) / 2;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].find((s) => s * mag >= raw) * mag;
  const out = [Math.floor(min / step) * step];
  while (out.at(-1) < max || out.length < 2) out.push(out.at(-1) + step);
  return out;
}

/**
 * Kurve, der aflæses ved at føre fingeren hen over den. Lodret rulning virker stadig.
 * points: [{ date, value, cost? }]. labels: [[indeks, tekst]]. Har alle punkter cost, vises købssummen som reference.
 */
export function lineChart(points, name, labels) {
  const last = points.length - 1;
  const withCost = points.every((p) => Number.isFinite(p.cost));
  const values = points.map((p) => p.value);
  const all = withCost ? values.concat(points.map((p) => p.cost)) : values;
  const ys = ticks(Math.min(...all), Math.max(...all));
  const tickText = ys.map((v) => kr(v, { unit: false }));
  const L = Math.max(...tickText.map((t) => t.length)) * 7 + 9;
  const x = (i) => L + (i / last) * (W - L - R);
  const y = (v) => H - B - ((v - ys[0]) / (ys.at(-1) - ys[0])) * (H - T - B);
  const path = (key) => points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p[key]).toFixed(1)}`).join('');
  const longSpan = points[0].date.slice(0, 4) !== points[last].date.slice(0, 4);

  const cross = h('line', { class: 'cross', y1: T, y2: H - B, visibility: 'hidden' });
  const dot = h('circle', { r: 5, cx: x(last), cy: y(values[last]) });
  const tip = h('div', { class: 'tip', hidden: true });
  let active = last;
  const place = (i) => { dot.setAttribute('cx', x(i)); dot.setAttribute('cy', y(values[i])); };
  const show = (i) => {
    active = i;
    const p = points[i];
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible');
    place(i);
    tip.replaceChildren(h('b', null, kr(p.value)), withCost ? h('div', null, `Købssum ${kr(p.cost)}`) : '', `${dayMonth(p.date)}${longSpan ? ` ${p.date.slice(0, 4)}` : ''}`);
    tip.hidden = false;
    tip.style.left = `${Math.min(box.clientWidth - tip.offsetWidth, Math.max(0, (x(i) / W) * box.clientWidth - tip.offsetWidth / 2))}px`;
  };
  const hide = () => { active = last; tip.hidden = true; cross.setAttribute('visibility', 'hidden'); place(last); };
  const move = (e) => {
    const r = svg.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    show(Math.min(last, Math.max(0, Math.round(((px - L) / (W - L - R)) * last))));
  };
  const svg = h('svg', {
    viewBox: `0 0 ${W} ${H}`, role: 'img', tabindex: 0,
    'aria-label': `${name}: fra ${kr(values[0])} til ${kr(values[last])}`,
    onpointerdown: move, onpointermove: move, onpointerleave: hide, onpointercancel: hide,
    onfocus: (e) => { if (e.target.matches(':focus-visible')) show(last); }, onblur: hide,
    onkeydown: (e) => {
      const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (step) { e.preventDefault(); show(Math.min(last, Math.max(0, active + step))); }
    },
  },
  ys.map((v, i) => [
    h('line', { class: 'grid', x1: L, x2: W - R, y1: y(v), y2: y(v) }),
    h('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end' }, tickText[i]),
  ]),
  labels.map(([i, text]) => h('text', { x: x(i), y: H - 6, 'text-anchor': i === last ? 'end' : i === 0 ? 'start' : 'middle' }, text)),
  h('path', { class: 'area', d: `${path('value')}L${x(last)} ${H - B}L${L} ${H - B}Z` }),
  withCost && h('path', { class: 'cost', d: path('cost') }),
  h('path', { class: 'linje', d: path('value') }), cross, dot);
  const box = h('div', { class: 'chart' }, svg, tip);
  return withCost ? h('div', null, box, h('p', { class: 'keys small muted' }, h('span', null, h('i', { class: 'key' }), 'Værdi'), h('span', null, h('i', { class: 'key cost' }), 'Købssum'))) : box;
}

/** Fordeling: tryk på et felt eller en række for at fremhæve den. items: [{ id, name, value, share, color }]. */
export function shareChart(items, selected, onselect) {
  const pick = (id) => onselect(id === selected ? null : id);
  const cls = (id, base) => `${base} ${selected && id !== selected ? 'dim' : ''}`;
  return h('div', { class: 'shares' },
    h('div', { class: 'stack tall', 'aria-hidden': 'true' }, items.map((a) => h('span', { class: cls(a.id, 'part'), style: { flex: `${a.share} 1 0` }, onclick: () => pick(a.id) }, h('i', { style: { background: a.color } })))),
    h('ul', { class: 'list' }, items.map((a) => h('li', null, h('button', { class: cls(a.id, 'share'), 'aria-pressed': a.id === selected ? 'true' : 'false', onclick: () => pick(a.id) },
      h('span', { class: 'share-name' }, h('i', { class: 'dot', style: { background: a.color } }), a.name), h('span', { class: 'num' }, kr(a.value)), h('span', { class: 'num muted' }, a.shareText))))));
}
