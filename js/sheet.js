import { h } from './dom.js';
import { parseMoney, parseNumber } from './format.js';

const dialog = document.getElementById('sheet');
dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
export const closeSheet = () => dialog.close();

export function openSheet(title, ...content) {
  dialog.replaceChildren(h('form', { method: 'dialog', novalidate: true, onsubmit: (e) => e.preventDefault() },
    h('div', { class: 'sheet-head' }, h('h2', { id: 'sheet-title' }, title), h('button', { type: 'button', onclick: closeSheet }, 'Luk')),
    ...content));
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  return dialog.firstChild;
}

function fieldEl(f) {
  if (f.kind === 'choice') {
    return h('fieldset', { class: 'field' }, h('legend', null, f.label),
      h('div', { class: 'chips' }, f.options.map(([value, text]) => h('label', null,
        h('input', { type: 'radio', name: f.name, value, checked: value === f.value, onchange: () => f.onchange?.(value) }),
        h('span', null, text)))));
  }
  const numeric = f.kind === 'money' || f.kind === 'number';
  return h('label', { class: `field ${f.big ? 'big' : ''}` }, h('span', null, f.label),
    h('input', {
      name: f.name, value: f.value ?? '', type: f.kind === 'date' ? 'date' : 'text', max: f.max, autocomplete: 'off',
      inputmode: numeric ? 'decimal' : null, placeholder: numeric ? '0' : f.placeholder, autofocus: f.big,
    }));
}

/** Formularark. Felter: money (ører), number, text, date, choice. */
export function formSheet({ title, fields, save, remove, removeLabel = 'Slet' }) {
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
      const v = f.kind === 'money' ? parseMoney(raw) : f.kind === 'number' ? parseNumber(raw) : raw;
      if (v === null || (v === '' && !f.optional)) return fail(f, v === '' || raw === '' ? 'Feltet skal udfyldes.' : 'Skriv et tal, f.eks. 1.250,50.');
      if (f.min !== undefined && v < f.min) return fail(f, f.kind === 'date' ? `${f.label} kan ikke ligge i fortiden.` : f.min > 0 ? 'Beløbet skal være over 0.' : `${f.label} kan ikke være negativ.`);
      if (f.max && v > f.max) return fail(f, `${f.label} kan ikke ligge i fremtiden.`);
      out[f.name] = v;
    }
    save(out);
    closeSheet();
  };
  const form = openSheet(title, fields.map(fieldEl), error,
    h('button', { class: 'btn primary', type: 'submit' }, 'Gem'),
    remove && h('button', { class: 'btn danger', type: 'button', onclick: () => { remove(); closeSheet(); } }, removeLabel));
  form.addEventListener('submit', submit);
}

export function confirmSheet(title, text, action, run) {
  openSheet(title, h('p', { class: 'muted' }, text),
    h('button', { class: 'btn danger', type: 'button', onclick: () => { run(); closeSheet(); } }, action),
    h('button', { class: 'btn', type: 'button', onclick: closeSheet }, 'Annuller'));
}
