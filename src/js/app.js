/* БКМ · запуск приложения: движки, состояние, вкладки, сохранение в localStorage, импорт и экспорт JSON. */
(function () {
  'use strict';
  const BKM = window.BKM;
  const U = BKM.U;
  const UI = BKM.UI;
  const KEY = 'bkm-kartina-mesta-v1';
  const TABS = [
    ['place', 'Картина места'],
    ['research', 'Исследование'],
    ['review', 'Экспертиза'],
    ['marsi', 'МАРСИ'],
    ['method', 'Метод'],
  ];

  function loadSaved() {
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  const saved = loadSaved();
  const engine = new BKM.Engine(BKM.DATA, saved);
  const marsi = new BKM.Marsi(BKM.MARSI_DATA);
  const store = UI.store({
    tab: 'place',
    cursor: 0.47,
    epoch: null,
    selected: null,
    panel: 'epoch',
    aspectFilter: null,
    anFilter: null,
    mode3d: false,
    showPresent: false,
    research: { input: '', items: [], proposals: [], active: 0, draft: null, mode: 'confirm', qResult: null, learned: [] },
    review: { added: {}, open: null, checked: {}, tick: 0, skipped: {} },
    marsi: { text: '', selected: null, tick: 0 },
  });
  const app = (BKM.app = { engine, marsi, store, view: null, setTab, exportJSON, reset });

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(engine.serialize()));
    } catch (e) {
      /* квота хранилища — не критично */
    }
  }
  store.subscribe(U.debounce(save, 600));

  const viewEl = () => document.getElementById('view');
  const statsEl = () => document.getElementById('topstats');

  function renderTabs() {
    const tab = store.get().tab;
    UI.$$('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  }

  function renderStats() {
    const el = statsEl();
    if (!el) return;
    const s = store.get();
    const e = s.epoch == null ? engine.epochAt(s.cursor) : s.epoch;
    const seg = engine.segments[e];
    const attr = engine.attractor(e);
    const core = engine.kById(attr.core[0]);
    const qr = s.research.qResult;
    el.innerHTML = `<span>Фактов K: <b>${engine.knowledge.length}</b></span><span>Эпоха: <b>${esc(seg.name)}</b></span><span>Ядро аттрактора: <b>${core ? esc(core.title) : '—'}</b></span>${
      qr && qr.result ? `<span>q последнего исследования: <b>${U.formatNum(qr.result.q, 2)}</b></span>` : ''
    }`;
  }
  const esc = U.escapeHtml;

  function setTab(tab) {
    if (!UI.views[tab]) tab = 'place';
    if (app.view && app.view.unmount) app.view.unmount();
    store.set({ tab });
    app.view = UI.views[tab];
    app.view.mount(viewEl(), app);
    renderTabs();
    renderStats();
    window.scrollTo(0, 0);
  }
  app.setTab = setTab;

  function exportJSON() {
    const payload = { format: 'bkm-kartina-mesta', version: 1, exportedAt: new Date().toISOString(), place: BKM.DATA.place.name, state: engine.serialize() };
    UI.download('bkm-kartina-mesta.json', JSON.stringify(payload, null, 1));
    UI.toast('Картина места выгружена в JSON');
  }

  function reset() {
    if (!confirm('Сбросить все изменения: ваши факты, рецензии и обучение системы?')) return;
    try {
      localStorage.removeItem(KEY);
    } catch (e) {
      /* ignore */
    }
    location.reload();
  }

  function boot() {
    const tabs = document.getElementById('tabs');
    if (tabs) tabs.addEventListener('click', (ev) => {
      const b = ev.target.closest('button[data-tab]');
      if (b) setTab(b.dataset.tab);
    });
    const be = document.getElementById('btn-export');
    if (be) be.addEventListener('click', exportJSON);
    const br = document.getElementById('btn-reset');
    if (br) br.addEventListener('click', reset);
    const bi = document.getElementById('btn-import');
    const fi = document.getElementById('file-import');
    if (bi && fi) {
      bi.addEventListener('click', () => fi.click());
      fi.addEventListener('change', () => {
        const f = fi.files[0];
        if (!f) return;
        UI.readText(f)
          .then((t) => {
            const obj = JSON.parse(t);
            const state = obj && obj.state ? obj.state : obj;
            if (!state || !Array.isArray(state.knowledge)) throw new Error('это не выгрузка Картины места');
            localStorage.setItem(KEY, JSON.stringify(state));
            location.reload();
          })
          .catch((e) => UI.toast('Импорт не удался: ' + e.message));
      });
    }
    // стрелки ← → двигают курсор времени на шкале
    document.addEventListener('keydown', (ev) => {
      if (store.get().tab !== 'place') return;
      const tag = (ev.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      const step = ev.shiftKey ? 0.05 : 0.01;
      if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') {
        ev.preventDefault();
        store.set((s) => ({ cursor: U.clamp(s.cursor + (ev.key === 'ArrowLeft' ? -step : step), 0, 1), epoch: null }));
      }
    });
    store.subscribe(renderStats);
    setTab('place');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
