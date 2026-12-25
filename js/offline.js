import * as store from './store.js';

/** Registrerer offline-laget. En ny version tages i brug, når intet ark er åbent, og alt er gemt. */
export function startOffline() {
  if (!('serviceWorker' in navigator)) return;
  const hadVersion = Boolean(navigator.serviceWorker.controller);
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadVersion || reloading) return;
    reloading = true;
    const reload = async () => { await store.flush(); location.reload(); };
    const sheet = document.getElementById('sheet');
    sheet.addEventListener('close', () => { if (!sheet.open) reload(); });
    if (!sheet.open) reload();
  });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch((e) => console.error('Offline er ikke tilgængelig', e));
}
