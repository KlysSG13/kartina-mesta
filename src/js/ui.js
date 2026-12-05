/* БКМ · UI-ядро: хранилище состояния (в духе Zustand), помощники DOM. */
(function (root) {
  'use strict';
  const BKM = (root.BKM = root.BKM || {});
  const U = BKM.U;
  const UI = (BKM.UI = BKM.UI || { views: {} });

  UI.store = function (initial) {
    let state = initial;
    const subs = new Set();
    return {
      get: () => state,
      set(patch) {
        const next = typeof patch === 'function' ? patch(state) : patch;
        state = Object.assign({}, state, next);
        subs.forEach((fn) => fn(state, next));
      },
      subscribe(fn) {
        subs.add(fn);
        return () => subs.delete(fn);
      },
    };
  };

  UI.el = function (html) {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  };
  UI.$ = (sel, node) => (node || document).querySelector(sel);
  UI.$$ = (sel, node) => Array.from((node || document).querySelectorAll(sel));

  let toastTimer = null;
  UI.toast = function (msg, ms = 2600) {
    const t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), ms);
  };

  UI.esc = U.escapeHtml;
  UI.year = U.formatYear;
  UI.span = U.formatSpan;
  UI.num = U.formatNum;
  UI.pct = (x, d = 0) => (x == null || Number.isNaN(x) ? '—' : `${(100 * x).toFixed(d)}%`);
  UI.signed = (x, d = 2) => (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(d);

  /** Полоса-индикатор величины 0..1. */
  UI.bar = function (x, color = 'var(--accent)', d = 2) {
    const v = U.clamp(Number(x) || 0, 0, 1);
    return `<div class="bar" title="${(100 * v).toFixed(0)}%"><i style="width:${(100 * v).toFixed(1)}%;background:${color}"></i></div>`;
  };

  /** Отрицательные значения — красная полоса влево, положительные — зелёная вправо. */
  UI.signedBar = function (x, max) {
    const m = Math.max(1e-9, max || Math.abs(x) || 1);
    const w = U.clamp(Math.abs(x) / m, 0, 1) * 50;
    const left = x < 0 ? 50 - w : 50;
    const color = x < 0 ? 'var(--bad)' : 'var(--ok)';
    return `<div class="bar" style="position:relative;background:#0a0e13"><i style="width:${w}%;margin-left:${left}%;background:${color}"></i><b style="position:absolute;left:50%;top:-2px;bottom:-2px;width:1px;background:var(--line2)"></b></div>`;
  };

  UI.download = function (filename, text, type = 'application/json') {
    const blob = new Blob([text], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(url);
      a.remove();
    }, 500);
  };

  UI.readText = function (file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = reject;
      r.readAsText(file, 'utf-8');
    });
  };
})(typeof window !== 'undefined' ? window : globalThis);
