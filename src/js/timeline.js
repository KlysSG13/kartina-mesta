/* БКМ · событийная шкала времени t: ширина эпохи зависит от плотности событий (числа K), а не от длительности. */
(function (root) {
  'use strict';
  const BKM = (root.BKM = root.BKM || {});
  const U = BKM.U;
  const UI = BKM.UI;

  const shortYear = (y) => {
    const a = Math.abs(y);
    if (a >= 1e6) return `${Math.round(a / 1e6)} млн`;
    if (a >= 1e4) return `${Math.round(a / 1e3)} тыс.`;
    if (y < 0) return `${Math.round(a)} до н.э.`;
    if (y > 0 && y < 1000) return `${Math.round(a)} н.э.`;
    return `${Math.round(a)}`;
  };

  class Timeline {
    constructor(container, app) {
      this.app = app;
      this.engine = app.engine;
      this.canvas = container.querySelector('canvas');
      this.ctx = this.canvas.getContext('2d');
      this.legend = container.querySelector('.tl-legend');
      this.drag = null;
      this.pending = null;
      this.draw = this.draw.bind(this);
      this.bind();
      this.onResize = () => {
        this.resize();
        this.draw();
      };
      window.addEventListener('resize', this.onResize);
      this.unsub = app.store.subscribe(() => this.schedule());
      this.resize();
      this.draw();
    }

    destroy() {
      this.unsub();
      window.removeEventListener('resize', this.onResize);
      if (this.pending) cancelAnimationFrame(this.pending);
    }

    resize() {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      this.w = this.canvas.clientWidth || 600;
      this.h = this.canvas.clientHeight || 118;
      this.canvas.width = Math.round(this.w * dpr);
      this.canvas.height = Math.round(this.h * dpr);
      this.dpr = dpr;
    }

    schedule() {
      if (this.pending) return;
      this.pending = requestAnimationFrame(() => {
        this.pending = null;
        this.draw();
      });
    }

    pad() {
      return 12;
    }
    x2px(x) {
      return this.pad() + x * (this.w - 2 * this.pad());
    }
    px2x(px) {
      return U.clamp((px - this.pad()) / Math.max(1, this.w - 2 * this.pad()), 0, 1);
    }

    bind() {
      const c = this.canvas;
      const local = (ev) => {
        const r = c.getBoundingClientRect();
        return [ev.clientX - r.left, ev.clientY - r.top];
      };
      c.addEventListener('pointerdown', (ev) => {
        const [mx] = local(ev);
        this.drag = { x0: mx, moved: false };
        c.setPointerCapture(ev.pointerId);
      });
      c.addEventListener('pointermove', (ev) => {
        const [mx, my] = local(ev);
        this.hover = [mx, my];
        if (!this.drag) return;
        if (Math.abs(mx - this.drag.x0) > 3) this.drag.moved = true;
        if (this.drag.moved) this.app.store.set({ cursor: this.px2x(mx), epoch: null });
      });
      c.addEventListener('pointerup', (ev) => {
        const [mx, my] = local(ev);
        if (this.drag && !this.drag.moved) {
          const x = this.px2x(mx);
          const e = this.engine.epochAt(x);
          if (my < 20) {
            // клик по имени эпохи — закрепить/открепить выделение эпохи
            const s = this.app.store.get();
            this.app.store.set(s.epoch === e ? { epoch: null } : { epoch: e, cursor: (this.engine.segments[e].x0 + this.engine.segments[e].x1) / 2 });
          } else {
            this.app.store.set({ cursor: x, epoch: null });
          }
        }
        this.drag = null;
      });
      c.addEventListener('pointerleave', () => {
        this.hover = null;
        this.draw();
      });
    }

    currentEpoch(s) {
      return s.epoch == null ? this.engine.epochAt(s.cursor) : s.epoch;
    }

    draw() {
      const ctx = this.ctx;
      const E = this.engine;
      const s = this.app.store.get();
      const dpr = this.dpr;
      const w = this.w;
      const h = this.h;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const segs = E.segments;
      const cur = this.currentEpoch(s);
      const maxEv = Math.max(1, ...segs.map((g) => g.events));
      const baseY = h - 24;
      const bandTop = 22;
      // отрезки по близости весов W: каждой группе фактов со схожим W — своя полоса над шкалой;
      // голубая полоса — та, где лежит большинство ядра аттрактора текущей эпохи (выделенный отрезок состояния)
      const ws = E.wSegmentOf(cur);
      const laneH = 7;
      let mainTop = bandTop;
      ws.lanes.forEach((ln, i) => {
        const y = bandTop + i * laneH + laneH / 2;
        const isCur = !!ws.current && ws.current.b === ln.b;
        ctx.strokeStyle = isCur ? '#79c0ff' : `rgba(215,221,230,${(0.2 + 0.7 * ln.meanW).toFixed(3)})`;
        ctx.lineWidth = isCur ? 2 : 1.2;
        ln.runs.forEach(([ra, rb]) => {
          const x0 = this.x2px(ra);
          const x1 = this.x2px(rb);
          ctx.beginPath();
          ctx.moveTo(x0, y);
          ctx.lineTo(x1, y);
          ctx.moveTo(x0, y - 2.5);
          ctx.lineTo(x0, y + 2.5);
          ctx.moveTo(x1, y - 2.5);
          ctx.lineTo(x1, y + 2.5);
          ctx.stroke();
        });
        mainTop = y + laneH / 2;
      });
      mainTop += 3;
      // фон эпох: яркость ∝ плотности событий
      segs.forEach((g) => {
        const x0 = this.x2px(g.x0);
        const x1 = this.x2px(g.x1);
        const dens = g.events / maxEv;
        ctx.fillStyle = g.i === cur ? 'rgba(88,166,255,0.10)' : `rgba(215,221,230,${0.02 + 0.05 * dens})`;
        ctx.fillRect(x0, mainTop, x1 - x0, baseY - mainTop);
        if (g.i === cur) {
          ctx.fillStyle = 'rgba(88,166,255,0.9)';
          ctx.fillRect(x0, mainTop - 2, x1 - x0, 2);
          if (s.epoch === g.i) {
            // закреплённая эпоха
            ctx.beginPath();
            ctx.arc(x1 - 7, mainTop + 7, 3.2, 0, Math.PI * 2);
            ctx.fillStyle = '#58a6ff';
            ctx.fill();
          }
        }
        ctx.strokeStyle = 'rgba(48,59,77,0.9)';
        ctx.beginPath();
        ctx.moveTo(x1, mainTop);
        ctx.lineTo(x1, h - 20);
        ctx.stroke();
      });
      // отрезки жизни долгоживущих K и «рождения» (вспышки)
      E.knowledge.forEach((k) => {
        const xa = this.x2px(k.xa);
        const xb = this.x2px(k.xb);
        const col = E.aspectOf(k).color;
        const active = k.t0 <= E.xToTime(s.cursor) && k.t1 >= E.xToTime(s.cursor);
        if (xb - xa > 3) {
          ctx.strokeStyle = U.rgba(col, active ? 0.35 : 0.12);
          ctx.lineWidth = active ? 2 : 1;
          ctx.beginPath();
          ctx.moveTo(xa, baseY - 3);
          ctx.lineTo(xb, baseY - 3);
          ctx.stroke();
        }
        const ht = 7 + 30 * k.W;
        ctx.strokeStyle = U.rgba(col, E.statusOf(k).id === 'disputed' ? 0.4 : 0.85);
        ctx.lineWidth = E.segmentOf(k.t0).i === cur ? 2 : 1.2;
        ctx.beginPath();
        ctx.moveTo(xa, baseY);
        ctx.lineTo(xa, baseY - ht);
        ctx.stroke();
      });
      // подписи эпох
      ctx.font = '11px Inter, "Segoe UI", Roboto, "Noto Sans", sans-serif';
      ctx.textBaseline = 'middle';
      segs.forEach((g) => {
        const x0 = this.x2px(g.x0);
        const x1 = this.x2px(g.x1);
        const cw = x1 - x0 - 6;
        let label = g.name;
        while (label.length > 2 && ctx.measureText(label).width > cw) label = label.slice(0, -1);
        if (ctx.measureText(label).width > cw) label = label.slice(0, 1) + '…';
        ctx.fillStyle = g.i === cur ? '#ffffff' : 'rgba(139,151,168,0.95)';
        ctx.textAlign = 'center';
        ctx.fillText(label, (x0 + x1) / 2, 11);
      });
      // линейка времени на границах эпох
      ctx.textAlign = 'center';
      ctx.font = '10px Inter, "Segoe UI", Roboto, "Noto Sans", sans-serif';
      let lastRight = -10;
      segs.forEach((g, i) => {
        const x = this.x2px(g.x0);
        const label = shortYear(g.t0);
        const tw = ctx.measureText(label).width;
        if (x - tw / 2 < lastRight + 4) return;
        ctx.fillStyle = 'rgba(93,107,126,1)';
        ctx.fillText(label, x, h - 9);
        lastRight = x + tw / 2;
      });
      const xr = this.x2px(1);
      const lr = shortYear(segs[segs.length - 1].t1);
      if (xr - ctx.measureText(lr).width / 2 > lastRight + 4) {
        ctx.fillStyle = 'rgba(93,107,126,1)';
        ctx.fillText(lr + ' · наст.', xr - ctx.measureText(lr + ' · наст.').width / 2, h - 9);
      }
      // курсор
      const cx = this.x2px(s.cursor);
      const t = E.xToTime(s.cursor);
      ctx.strokeStyle = '#79c0ff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx, 4);
      ctx.lineTo(cx, h - 20);
      ctx.stroke();
      ctx.fillStyle = '#79c0ff';
      ctx.beginPath();
      ctx.moveTo(cx - 5, 4);
      ctx.lineTo(cx + 5, 4);
      ctx.lineTo(cx, 11);
      ctx.closePath();
      ctx.fill();
      const label = `${U.formatYear(t)} · ${segs[cur].name}`;
      ctx.font = '11px Inter, "Segoe UI", Roboto, "Noto Sans", sans-serif';
      const tw = ctx.measureText(label).width;
      let lx = cx + 8;
      if (lx + tw + 10 > w) lx = cx - 8 - tw - 6;
      ctx.fillStyle = 'rgba(13,17,23,0.92)';
      ctx.fillRect(lx, 3, tw + 8, 16);
      ctx.fillStyle = '#e9eef5';
      ctx.textAlign = 'left';
      ctx.fillText(label, lx + 4, 11.5);
      ctx.textAlign = 'center';
      // легенда
      if (this.legend) {
        const ev = segs[cur].events;
        const lane = ws.current;
        this.legend.innerHTML = `<span>Ширина эпохи ∝ плотности событий (числа K)<sup>0.85</sup></span><span>Полосы над шкалой — отрезки фактов с близкими W (шаг 0,2, сверху — самые тяжёлые)${lane ? `; <b style="color:#79c0ff">голубая</b> — выделенный отрезок состояния: W ${lane.lo.toFixed(1)}–${lane.hi.toFixed(1)}, ${lane.ks.length} K, ${UI.span(lane.t0, lane.t1)}` : ''}</span><span>Сейчас: <b style="color:var(--text)">${UI.esc(segs[cur].name)}</b> · рождений K: ${segs[cur].births} · событий: ${ev.toFixed(1)}</span>`;
      }
    }
  }

  BKM.Timeline = Timeline;
})(typeof window !== 'undefined' ? window : globalThis);
