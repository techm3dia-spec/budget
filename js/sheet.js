import { h } from './dom.js';
import { krExact, parseMoney, parseNumber, qty } from './format.js';

const dialog = document.getElementById('sheet');
let edited = false;
dialog.addEventListener('input', () => { edited = true; });
// Et tryk ved siden af lukker kun, hvis der ikke er indtastet noget, som ville gå tabt.
dialog.addEventListener('click', (e) => { if (e.target === dialog && !edited) dialog.close(); });

// Hold arket og Gem-knappen over iPhones tastatur, som ellers dækker bunden.
const viewport = window.visualViewport;
function fitKeyboard() {
  const covered = dialog.open && viewport.scale === 1 ? Math.max(0, innerHeight - viewport.height - viewport.offsetTop) : 0;
  dialog.style.setProperty('--kb', `${Math.round(covered)}px`);
}
if (viewport) for (const type of ['resize', 'scroll']) viewport.addEventListener(type, fitKeyboard);
// close-hændelsen kan komme forsinket, så oprydningen sker med det samme.
export const closeSheet = () => { leave(); dialog.close(); };
/** Indholdet er værd at beholde, selv om der ikke er tastet: luk ikke ved tryk ved siden af. */
export const holdSheet = () => { edited = true; };
let gone = null;
/** Kaldes én gang, når det nuværende ark lukkes eller erstattes. */
export const onSheetGone = (f) => { gone = f; };
const leave = () => { const f = gone; gone = null; f?.(); };
dialog.addEventListener('close', () => { if (!dialog.open) leave(); });

export function openSheet(title, ...content) {
  leave();
  dialog.replaceChildren(h('form', { method: 'dialog', novalidate: true, onsubmit: (e) => e.preventDefault() },
    h('div', { class: 'sheet-head' }, h('h2', { id: 'sheet-title' }, title), h('button', { type: 'button', onclick: closeSheet }, 'Luk')),
    ...content.filter(Boolean)));
  edited = false;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  return dialog.firstChild;
}

const OLDEST = '1970-01-01';
function fieldEl(f) {
  if (f.kind === 'choice') {
    return h('fieldset', { class: 'field' }, h('legend', null, f.label),
      h('div', { class: 'chips' }, f.options.map(([value, text]) => h('label', null,
        h('input', { type: 'radio', name: f.name, value, checked: value === f.value, onchange: () => f.onchange?.(value) }),
        h('span', null, text)))),
      f.hint && h('small', { class: 'muted small' }, f.hint));
  }
  const numeric = f.kind === 'money' || f.kind === 'number';
  const read = numeric && h('small', { class: 'muted small', 'aria-live': 'polite' });
  // Punktum kan både være tusinder og decimaler, så vis hvordan tallet bliver læst.
  const explain = (e) => {
    const n = e.target.value.includes('.') ? parseNumber(e.target.value) : null;
    read.textContent = n === null ? '' : `Læses som ${f.kind === 'money' ? krExact(Math.round(n * 100)) : qty(n)}`;
  };
  return h('label', { class: `field ${f.big ? 'big' : ''}` }, h('span', null, f.label),
    h('input', {
      oninput: numeric && explain, maxlength: numeric ? 20 : f.maxlength ?? 80, min: f.kind === 'date' ? f.min ?? OLDEST : null,
      name: f.name, value: f.value ?? '', type: f.kind === 'date' ? 'date' : f.kind === 'secret' ? 'password' : 'text', max: f.max, autocomplete: 'off',
      inputmode: numeric ? 'decimal' : null, placeholder: numeric ? '0' : f.placeholder, autofocus: f.big,
    }), read);
}

/**
 * Formularark. Felter: money (ører), number, text, date, choice.
 * save kan returnere en fejltekst; remove kan returnere true, hvis den selv har åbnet et nyt ark.
 */
export function formSheet({ title, fields, intro, top, sticky, save, saveLabel = 'Gem', danger, remove, removeLabel = 'Slet' }) {
  const error = h('p', { class: 'error', role: 'alert' });
  const submit = () => {
    const out = {};
    const fail = (f, text) => {
      error.textContent = text;
      const el = form.elements[f.name];
      if (el instanceof HTMLInputElement) { el.setAttribute('aria-invalid', 'true'); el.focus(); }
    };
    form.querySelectorAll('[aria-invalid]').forEach((el) => el.removeAttribute('aria-invalid'));
    for (const f of fields) {
      const raw = form.elements[f.name].value.trim();
      if (raw === '' && f.optional) { out[f.name] = f.kind === 'money' || f.kind === 'number' ? null : ''; continue; }
      const v = f.kind === 'money' ? parseMoney(raw) : f.kind === 'number' ? parseNumber(raw) : raw;
      if (v === null || v === '') return fail(f, v === '' || raw === '' ? 'Feltet skal udfyldes.' : 'Skriv et tal, f.eks. 1.250,50.');
      if (f.kind === 'date' && v < OLDEST) return fail(f, 'Tjek årstallet i datoen.');
      if (f.min !== undefined && v < f.min) return fail(f, f.kind === 'date' ? `${f.label} kan ikke ligge i fortiden.` : f.min > 0 ? 'Tallet skal være over 0.' : `${f.label} kan ikke være negativ.`);
      if (f.max && v > f.max) return fail(f, `${f.label} kan ikke ligge i fremtiden.`);
      out[f.name] = v;
    }
    const problem = save(out);
    if (typeof problem === 'string') { error.textContent = problem; return undefined; }
    return closeSheet();
  };
  const form = openSheet(title, intro && h('p', { class: 'muted' }, intro), top, fields.map(fieldEl), error,
    h('button', { class: `btn ${danger ? 'danger' : 'primary'} ${sticky ? 'sticky' : ''}`, type: 'submit' }, saveLabel),
    remove && h('button', { class: 'btn danger', type: 'button', onclick: () => { if (remove() !== true) closeSheet(); } }, removeLabel));
  form.addEventListener('submit', submit);
  return form;
}

export function confirmSheet(title, text, action, run) {
  openSheet(title, h('p', { class: 'muted' }, text),
    h('button', { class: 'btn danger', type: 'button', onclick: () => { run(); closeSheet(); } }, action),
    h('button', { class: 'btn', type: 'button', onclick: closeSheet }, 'Annuller'));
}
