import { h } from './dom.js';
import { dayMonth, kr, monthShort } from './format.js';

const W = 354, H = 168, L = 58, R = 8, T = 14, B = 26;

function ticks(min, max) {
  const raw = (max - min || Math.abs(max) || 100000) / 2;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].find((s) => s * mag >= raw) * mag;
  const lo = Math.floor(min / step) * step;
  const out = [lo];
  while (out.at(-1) < max || out.length < 2) out.push(out.at(-1) + step);
  return out;
}

export function wealthChart(points) {
  const values = points.map((p) => p.value);
  const ys = ticks(Math.min(...values), Math.max(...values));
  const x = (i) => L + (i / (points.length - 1)) * (W - L - R);
  const y = (v) => H - B - ((v - ys[0]) / (ys.at(-1) - ys[0])) * (H - T - B);
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`).join('');
  const last = points.length - 1;

  const cross = h('line', { class: 'cross', y1: T, y2: H - B, visibility: 'hidden' });
  const dot = h('circle', { r: 5, cx: x(last), cy: y(values[last]) });
  const tip = h('div', { class: 'tip', hidden: true });
  let active = last;
  const show = (i) => {
    active = i;
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible');
    dot.setAttribute('cx', x(i)); dot.setAttribute('cy', y(values[i]));
    tip.replaceChildren(h('b', null, kr(values[i])), dayMonth(points[i].date));
    tip.hidden = false;
    const max = box.clientWidth - tip.offsetWidth;
    tip.style.left = `${Math.min(max, Math.max(0, (x(i) / W) * box.clientWidth - tip.offsetWidth / 2))}px`;
  };
  const hide = () => {
    active = last; tip.hidden = true; cross.setAttribute('visibility', 'hidden');
    dot.setAttribute('cx', x(last)); dot.setAttribute('cy', y(values[last]));
  };
  const move = (e) => {
    const r = svg.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    show(Math.min(last, Math.max(0, Math.round(((px - L) / (W - L - R)) * last))));
  };
  const svg = h('svg', {
    viewBox: `0 0 ${W} ${H}`, role: 'img', tabindex: 0,
    'aria-label': `Formue over 12 måneder: fra ${kr(values[0])} til ${kr(values[last])}`,
    onpointerdown: move, onpointermove: move, onpointerleave: hide, onpointercancel: hide,
    onfocus: (e) => { if (e.target.matches(':focus-visible')) show(last); }, onblur: hide,
    onkeydown: (e) => {
      const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (step) { e.preventDefault(); show(Math.min(last, Math.max(0, active + step))); }
    },
  },
  ys.map((v) => [
    h('line', { class: 'grid', x1: L, x2: W - R, y1: y(v), y2: y(v) }),
    h('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end' }, kr(v, { unit: false })),
  ]),
  points.map((p, i) => ((last - i) % 3 === 0
    ? h('text', { x: x(i), y: H - 6, 'text-anchor': i === last ? 'end' : 'middle' }, i === last ? 'i dag' : monthShort(p.date)) : null)),
  h('path', { class: 'area', d: `${path}L${x(last)} ${H - B}L${L} ${H - B}Z` }),
  h('path', { class: 'linje', d: path }), cross, dot);
  const box = h('div', { class: 'chart' }, svg, tip);
  return box;
}
