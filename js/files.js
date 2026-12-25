// Gem, del og læs filer.
import * as store from './store.js';
import { h, toast } from './dom.js';
import { today } from './dates.js';
import { dayMonth } from './format.js';
import { isBackupError, parseBackup, toBackup, toCsv } from './backup.js';
import { confirmSheet } from './sheet.js';

/** Returnerer true, når filen er afleveret til delingsarket eller browserens download. */
export async function deliver(name, type, content) {
  const file = new File([content], name, { type });
  // På telefonen giver delingsarket "Arkivér i Arkiver"; på computeren hentes filen.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; } catch (e) {
      if (e.name === 'AbortError') return false;
      console.error(e);
    }
  }
  const url = URL.createObjectURL(file);
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return true;
}

export async function saveBackup() {
  const snapshot = store.get();
  if (!await deliver(`budget-backup-${today()}.json`, 'application/json', toBackup(snapshot, today()))) return;
  const now = store.get();
  // Ændringer foretaget, mens delingsarket var åbent, er ikke med i filen.
  store.replace({ ...now, lastBackup: today(), unsaved: now === snapshot ? false : now.unsaved });
  toast('Backup lavet');
}

export const saveCsv = async () => { if (await deliver(`posteringer-${today()}.csv`, 'text/csv', toCsv(store.get()))) toast('CSV lavet'); };

export async function readBackup(file) {
  try {
    if (file.size > 20e6) return toast('Filen er for stor til at være en backup.');
    const { state, exported } = parseBackup(await file.text());
    confirmSheet('Gendan denne backup?',
      `Backup fra ${dayMonth(exported)} ${exported.slice(0, 4)} med ${state.transactions.length} posteringer og ${state.assets.length} aktiver. Alt, der ligger i appen nu, erstattes. Det kan ikke fortrydes.`,
      'Erstat og gendan', () => {
        store.replace({ ...state, lastBackup: exported, unsaved: false });
        store.refresh();
        toast('Backup gendannet');
      });
  } catch (e) {
    if (!isBackupError(e)) console.error(e);
    toast(isBackupError(e) ? e.message : 'Filen kunne ikke læses.');
  }
}
