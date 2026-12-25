import * as store from './store.js';
import { h, icon, toast } from './dom.js';
import { budgetView, moreView, overviewView, resetBudget } from './views.js';
import { investView } from './invest-view.js';
import { editTransaction } from './edit.js';
import { startOffline } from './offline.js';
import { startReceipts } from './receipts.js';
import { startQuotes } from './quote-sync.js';
import { shownTheme } from './themes.js';

const TABS = {
  overblik: ['Overblik', 'M4 11l8-7 8 7v9h-5v-6H9v6H4z', overviewView],
  budget: ['Budget', 'M4 6h16M4 12h11M4 18h7', budgetView],
  add: null,
  invest: ['Investeringer', 'M4 17l5-6 4 4 7-9M15 6h5v5', investView],
  mere: ['Mere', 'M5 11.5v1M12 11.5v1M19 11.5v1', moreView],
};
const view = document.getElementById('view');
const light = matchMedia('(prefers-color-scheme: light)');
let tab = 'overblik';

function render() {
  const s = store.get();
  document.documentElement.dataset.theme = shownTheme(s.theme, light.matches);
  document.querySelector('meta[name="theme-color"]').content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  view.replaceChildren(...TABS[tab][2](s, go, render).filter(Boolean));
  document.getElementById('tabs').replaceChildren(...Object.entries(TABS).map(([id, t]) => (t
    ? h('button', { 'aria-current': id === tab ? 'page' : null, onclick: () => go(id) }, icon(t[1]), t[0])
    : h('button', { class: 'add', 'aria-label': 'Tilføj postering', onclick: () => editTransaction() }, h('span', null, icon('M12 5v14M5 12h14'))))));
}
function go(id) { if (tab !== id) resetBudget(); tab = id; render(); scrollTo(0, 0); }

store.subscribe(render);
light.addEventListener('change', render);
document.addEventListener('visibilitychange', () => { if (!document.hidden && store.get()) store.refresh(); });
startOffline();
await store.init(() => toast('Dine ændringer kunne ikke gemmes på enheden.'));
await startReceipts();
await startQuotes(render);
