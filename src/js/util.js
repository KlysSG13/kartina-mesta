/* БКМ · утилиты: математика, детерминированные хэши, UUID, форматирование. */
(function (root) {
  'use strict';
  const BKM = (root.BKM = root.BKM || {});
  const U = {};

  U.clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  U.lerp = (a, b, t) => a + (b - a) * t;
  U.sum = (arr) => arr.reduce((s, x) => s + x, 0);
  U.mean = (arr) => (arr.length ? U.sum(arr) / arr.length : 0);
  U.sigmoid = (x) => 1 / (1 + Math.exp(-x));

  /** Детерминированный ГПСЧ (mulberry32) — для воспроизводимых симуляций peer-review. */
  U.rng = function (seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  /** FNV-1a 32-бит. */
  U.hash32 = function (str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  };

  /** 64-битный композитный ключ как 16-символьный hex (два независимых FNV-1a с разными seed). */
  U.hash64 = function (str) {
    const h1 = U.hash32('BKM|' + str).toString(16).padStart(8, '0');
    const h2 = U.hash32('KEY|' + str).toString(16).padStart(8, '0');
    return (h1 + h2).toUpperCase();
  };

  /** UUID v4 (криптографический ГСЧ при наличии, иначе — детерминированный не используется: fallback на Math.random). */
  U.uuid = function () {
    const c = root.crypto;
    if (c && typeof c.getRandomValues === 'function') {
      const b = new Uint8Array(16);
      c.getRandomValues(b);
      b[6] = (b[6] & 0x0f) | 0x40;
      b[8] = (b[8] & 0x3f) | 0x80;
      const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
      return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
      const r = (Math.random() * 16) | 0;
      const v = ch === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  };

  /** Год (астрономическая нумерация: отрицательные — до н.э.) → человекочитаемая строка. */
  U.formatYear = function (y) {
    if (y === null || y === undefined || Number.isNaN(y)) return '—';
    const ay = Math.abs(y);
    if (ay >= 1e6) {
      const m = ay / 1e6;
      return `${m >= 10 ? Math.round(m) : m.toFixed(1).replace(/\.0$/, '')} млн лет ${y < 0 ? 'назад' : ''}`.trim();
    }
    if (ay >= 10000) return `${Math.round(ay / 1000)} тыс. лет ${y < 0 ? 'назад' : ''}`.trim();
    const rounded = Math.round(ay);
    if (y < 0) return `${rounded} г. до н.э.`;
    if (rounded <= 1500 && rounded >= 1000) return `${rounded} г. н.э.`;
    return `${rounded} г.`;
  };

  /** Короткий интервал времени для подписей. */
  U.formatSpan = function (t0, t1) {
    if (t0 === t1) return U.formatYear(t0);
    const short = (y, bare) => {
      const a = Math.abs(y);
      if (a >= 1e6) return `${(a / 1e6).toFixed(a >= 1e7 ? 0 : 1).replace(/\.0$/, '')} млн лет${y < 0 ? ' назад' : ''}`;
      if (a >= 10000) return `${Math.round(a / 1000)} тыс. лет${y < 0 ? ' назад' : ''}`;
      return `${Math.round(a)}${bare ? '' : ' г.'}`;
    };
    const big = (y) => Math.abs(y) >= 10000;
    if (t0 < 0 && t1 < 0 && !big(t0) && !big(t1)) return `${short(t1, true)}–${short(t0, true)} гг. до н.э.`;
    return `${short(t0)}${t0 < 0 && !big(t0) ? ' до н.э.' : ''} — ${short(t1)}${t1 > 0 && t1 < 1500 ? ' н.э.' : ''}`;
  };

  U.formatNum = function (x, d = 2) {
    if (x === null || x === undefined || Number.isNaN(x)) return '—';
    return Number(x).toFixed(d).replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
  };

  U.pct = (x, d = 0) => `${(100 * x).toFixed(d)}%`;

  U.escapeHtml = function (s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  };

  U.debounce = function (fn, ms) {
    let id = null;
    return function (...args) {
      clearTimeout(id);
      id = setTimeout(() => fn.apply(this, args), ms);
    };
  };

  U.range = (n) => Array.from({ length: n }, (_, i) => i);
  U.arange = (n) => {
    const a = new Int32Array(n);
    for (let i = 0; i < n; i++) a[i] = i;
    return a;
  };

  /** Сортировка с индексами (stable). */
  U.argsort = function (arr, desc = true) {
    const idx = arr.map((v, i) => [v, i]);
    idx.sort((a, b) => (desc ? b[0] - a[0] : a[0] - b[0]));
    return idx.map((x) => x[1]);
  };

  U.hexToRgb = function (hex) {
    const h = hex.replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  U.rgba = function (hex, a) {
    const [r, g, b] = U.hexToRgb(hex);
    return `rgba(${r},${g},${b},${a})`;
  };
  U.mixHex = function (h1, h2, t) {
    const a = U.hexToRgb(h1);
    const b = U.hexToRgb(h2);
    const c = a.map((v, i) => Math.round(U.lerp(v, b[i], t)));
    return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
  };

  BKM.U = U;
})(typeof window !== 'undefined' ? window : globalThis);
