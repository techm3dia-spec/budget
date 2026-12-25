// Kvitteringsbilleder og scannerens indstillinger. Ligger uden for appens state, så hverken billeder eller nøgle kommer med i backup.
import * as db from './db.js';
import * as store from './store.js';

const PREFIX = 'kvittering:';
export const saveReceipt = (transactionId, receipt) => db.write(PREFIX + transactionId, receipt);
export const readReceipt = (transactionId) => db.read(PREFIX + transactionId);

let settings = { provider: 'test', key: '' };
export const scanner = () => settings;
export async function setScanner(next) {
  await db.write('scanner', { ...settings, ...next });
  settings = { ...settings, ...next };
}

/** Sletter billeder, hvis postering ikke længere findes. */
async function tidy() {
  await store.flush();
  if (!store.isWritable()) return;
  const ids = new Set(store.get().transactions.map((t) => t.id));
  await db.prune(PREFIX, (id) => ids.has(id));
}

export async function startReceipts() {
  try {
    settings = { ...settings, ...await db.read('scanner') };
    await tidy();
  } catch (e) { console.error(e); }
  let before = store.get().transactions.length;
  store.subscribe((s) => {
    const fewer = s.transactions.length < before;
    before = s.transactions.length;
    if (fewer) tidy().catch(console.error);
  });
}
