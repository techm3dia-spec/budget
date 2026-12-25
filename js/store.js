// Hele appens state gemmes som ét dokument i IndexedDB, kun på denne enhed.
import { demoState } from './mock.js';
import { postDue } from './calc.js';
import { today } from './dates.js';
import * as db from './db.js';

let state = null;
let queue = Promise.resolve();
const listeners = new Set();
let onError = () => {};
let writable = true;

function commit(next) {
  state = next;
  queue = queue.then(() => {
    if (!writable) throw new Error('Lageret kunne ikke læses');
    return db.write('state', next);
  }).catch((e) => { console.error(e); onError(); });
  listeners.forEach((f) => f(state));
}

export const get = () => state;
export const isWritable = () => writable;
export const subscribe = (f) => listeners.add(f);

/** Ændring foretaget af brugeren. Forfaldne faste posteringer bogføres samtidig. */
export function update(fn) {
  commit(postDue({ ...fn(state), touched: true, unsaved: true }, today()));
  navigator.storage?.persist?.();
}
/** Venter, til alle ændringer er skrevet. */
export const flush = () => queue;
export const replace = (next) => commit(next);

/** Kaldes, når appen åbnes igen: ny dag kan betyde nye posteringer. */
export function refresh() {
  const date = today();
  if (state.demo && !state.touched && state.demoDate !== date) commit({ ...demoState(date), theme: state.theme });
  else {
    const next = postDue(state, date);
    if (next !== state) commit(next);
    else listeners.forEach((f) => f(state));
  }
}

export async function init(errorHandler) {
  onError = errorHandler;
  try {
    state = await db.read('state');
  } catch (e) {
    // Overskriv aldrig data, vi ikke kunne læse: vis demo uden at gemme.
    console.error(e);
    writable = false;
    state = demoState(today());
    onError();
    listeners.forEach((f) => f(state));
    return;
  }
  if (state) refresh();
  else commit(demoState(today()));
}
