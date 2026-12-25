// Lille nøgle/værdi-lager i IndexedDB, kun på denne enhed.
let opened;
const db = () => (opened ||= new Promise((resolve, reject) => {
  const req = indexedDB.open('budget-investering', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('kv');
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
}));

export async function read(key) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const req = d.transaction('kv').objectStore('kv').get(key);
    req.onsuccess = () => resolve(req.result ?? null);
    req.onerror = () => reject(req.error);
  });
}
async function change(run) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction('kv', 'readwrite');
    run(tx.objectStore('kv'));
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}
export const write = (key, value) => change((kv) => kv.put(value, key));
/** Sletter nøgler, der begynder med prefix, og som keep siger nej til. */
export const prune = (prefix, keep) => change((kv) => {
  kv.getAllKeys().onsuccess = (e) => e.target.result.filter((k) => k.startsWith(prefix) && !keep(k.slice(prefix.length))).forEach((k) => kv.delete(k));
});
