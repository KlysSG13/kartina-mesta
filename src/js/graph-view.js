/* БКМ · «Картина места»: пространственная раскладка графа K, рендер 2D (Canvas) и 3D (WebGL) с фолбэком.
 * Ось X — событийная шкала времени; узлы живут в 3D (y, z — семантическая раскладка), активация узла зависит от курсора t. */
(function (root) {
  'use strict';
  const BKM = (root.BKM = root.BKM || {});
  const U = BKM.U;
  const UI = BKM.UI;

  const VSH_POINT = `
    attribute vec3 aPos; attribute vec4 aCol; attribute float aSize;
    uniform mat4 uMVP; uniform float uScale; varying vec4 vCol;
    void main(){ gl_Position = uMVP * vec4(aPos, 1.0); gl_PointSize = clamp(aSize * uScale / max(0.2, gl_Position.w), 1.0, 80.0); vCol = aCol; }`;
  const FSH_POINT = `
    precision mediump float; varying vec4 vCol;
    void main(){ vec2 d = gl_PointCoord - vec2(0.5); float r = length(d); if (r > 0.5) discard; float a = smoothstep(0.5, 0.28, r); gl_FragColor = vec4(vCol.rgb, vCol.a * a); }`;
  const VSH_LINE = `
    attribute vec3 aPos; attribute vec4 aCol; uniform mat4 uMVP; varying vec4 vCol;
    void main(){ gl_Position = uMVP * vec4(aPos, 1.0); vCol = aCol; }`;
  const FSH_LINE = `precision mediump float; varying vec4 vCol; void main(){ gl_FragColor = vCol; }`;

  function mat4Mul(a, b) {
    const o = new Float32Array(16);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k];
    return o;
  }
  const perspective = (fov, aspect, near, far) => {
    const f = 1 / Math.tan(fov / 2);
    const nf = 1 / (near - far);
    return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
  };
  const rotX = (a) => new Float32Array([1, 0, 0, 0, 0, Math.cos(a), Math.sin(a), 0, 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 0, 1]);
  const rotY = (a) => new Float32Array([Math.cos(a), 0, -Math.sin(a), 0, 0, 1, 0, 0, Math.sin(a), 0, Math.cos(a), 0, 0, 0, 0, 1]);
  const trans = (x, y, z) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);

  function compile(gl, type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  }

  class GraphView {
    constructor(box, app) {
      this.box = box;
      this.app = app;
      this.engine = app.engine;
      this.canvas = box.querySelector('canvas.c2d');
      this.glCanvas = box.querySelector('canvas.c3d');
      this.tip = box.querySelector('.tooltip');
      this.ctx = this.canvas.getContext('2d');
      this.yaw = 0.55;
      this.pitch = 0.25;
      this.dist = 3.4;
      this.hover = null;
      this.layout();
      this.initGL();
      this.bindEvents();
      this.resize();
      this.running = true;
      this.loop = this.loop.bind(this);
      requestAnimationFrame(this.loop);
    }

    destroy() {
      this.running = false;
      window.removeEventListener('resize', this.onResize);
    }

    // ------------------------------------------------------------------ раскладка
    layout() {
      const E = this.engine;
      const n = E.knowledge.length;
      const rng = U.rng(20260);
      const asp = E.data.aspects;
      const ang = new Map(asp.map((a, i) => [a.id, (i / asp.length) * Math.PI * 2 - Math.PI / 2]));
      this.pos = E.knowledge.map((k) => {
        const a = ang.get(E.aspectOf(k).id) + (rng() - 0.5) * 0.6;
        const r = 0.45 + rng() * 0.55;
        return { x: U.clamp((k.xa + k.xb) / 2 + (k.xb - k.xa > 0.02 ? 0 : (rng() - 0.5) * 0.012), 0.01, 0.99), y: Math.sin(a) * r, z: Math.cos(a) * r };
      });
      const anchor = new Map(asp.map((a, i) => [a.id, { y: Math.sin((i / asp.length) * Math.PI * 2 - Math.PI / 2) * 0.8, z: Math.cos((i / asp.length) * Math.PI * 2 - Math.PI / 2) * 0.8 }]));
      const edges = E.graphEdges;
      for (let it = 0; it < 90; it++) {
        const fy = new Float32Array(n);
        const fz = new Float32Array(n);
        const dt = 0.9 * (1 - it / 110);
        for (let i = 0; i < n; i++) {
          const a = E.aspectOf(E.knowledge[i]).id;
          fy[i] += (anchor.get(a).y - this.pos[i].y) * 0.012;
          fz[i] += (anchor.get(a).z - this.pos[i].z) * 0.012;
          fy[i] -= this.pos[i].y * 0.006;
          fz[i] -= this.pos[i].z * 0.006;
          for (let j = i + 1; j < n; j++) {
            const dy = this.pos[i].y - this.pos[j].y;
            const dz = this.pos[i].z - this.pos[j].z;
            const d2 = dy * dy + dz * dz + 0.0025;
            const f = Math.min(0.12, 0.012 / d2) * dt;
            fy[i] += dy * f;
            fz[i] += dz * f;
            fy[j] -= dy * f;
            fz[j] -= dz * f;
          }
        }
        for (const { a, b, w } of edges) {
          const rest = 0.22 + 0.25 * (1 - w);
          const dy = this.pos[b].y - this.pos[a].y;
          const dz = this.pos[b].z - this.pos[a].z;
          const d = Math.sqrt(dy * dy + dz * dz) || 1e-6;
          const f = (d - rest) * 0.06 * dt * Math.min(1, w * 3);
          fy[a] += (dy / d) * f;
          fz[a] += (dz / d) * f;
          fy[b] -= (dy / d) * f;
          fz[b] -= (dz / d) * f;
        }
        for (let i = 0; i < n; i++) {
          this.pos[i].y = U.clamp(this.pos[i].y + fy[i], -1.1, 1.1);
          this.pos[i].z = U.clamp(this.pos[i].z + fz[i], -1.1, 1.1);
        }
      }
      let maxY = 0.3;
      for (const p of this.pos) maxY = Math.max(maxY, Math.abs(p.y));
      for (const p of this.pos) p.y /= maxY;
    }

    // ------------------------------------------------------------------ WebGL
    initGL() {
      this.gl = null;
      try {
        const gl = this.glCanvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: false }) || this.glCanvas.getContext('experimental-webgl');
        if (!gl) return;
        const mk = (vs, fs) => {
          const p = gl.createProgram();
          gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
          gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
          gl.linkProgram(p);
          if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return null;
          return { p, aPos: gl.getAttribLocation(p, 'aPos'), aCol: gl.getAttribLocation(p, 'aCol'), aSize: gl.getAttribLocation(p, 'aSize'), uMVP: gl.getUniformLocation(p, 'uMVP'), uScale: gl.getUniformLocation(p, 'uScale') };
        };
        this.progPoint = mk(VSH_POINT, FSH_POINT);
        this.progLine = mk(VSH_LINE, FSH_LINE);
        if (!this.progPoint || !this.progLine) return;
        this.bufPos = gl.createBuffer();
        this.bufCol = gl.createBuffer();
        this.bufSize = gl.createBuffer();
        this.bufLPos = gl.createBuffer();
        this.bufLCol = gl.createBuffer();
        this.gl = gl;
      } catch (e) {
        this.gl = null;
      }
    }

    resize() {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = this.box.clientWidth;
      const h = this.box.clientHeight;
      for (const c of [this.canvas, this.glCanvas]) {
        if (!c) continue;
        c.width = Math.max(1, Math.round(w * dpr));
        c.height = Math.max(1, Math.round(h * dpr));
      }
      this.dpr = dpr;
      this.w = w;
      this.h = h;
    }

    modelMatrix() {
      const aspect = this.w / Math.max(1, this.h);
      const proj = perspective(0.8, aspect, 0.1, 50);
      const view = mat4Mul(trans(0, 0, -this.dist), mat4Mul(rotX(this.pitch), rotY(this.yaw)));
      return mat4Mul(proj, view);
    }

    /** Мировые координаты узла: x — время (−1.1..1.1), y/z — семантика. */
    world(p) {
      return [(p.x - 0.5) * 2.2, p.y * 1.15, p.z * 1.15];
    }

    project(m, p) {
      const [x, y, z] = this.world(p);
      const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
      const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
      const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
      return [(cx / cw * 0.5 + 0.5) * this.w, (0.5 - cy / cw * 0.5) * this.h, cw];
    }

    // ------------------------------------------------------------------ события
    bindEvents() {
      const box = this.box;
      this.onResize = () => this.resize();
      window.addEventListener('resize', this.onResize);
      let drag = null;
      const local = (ev) => {
        const r = box.getBoundingClientRect();
        return [ev.clientX - r.left, ev.clientY - r.top];
      };
      box.addEventListener('pointerdown', (ev) => {
        if (ev.target.closest('.graph-tools')) return;
        drag = { x: ev.clientX, y: ev.clientY, moved: false, yaw: this.yaw, pitch: this.pitch };
        box.setPointerCapture(ev.pointerId);
      });
      box.addEventListener('pointermove', (ev) => {
        const [mx, my] = local(ev);
        if (drag) {
          const dx = ev.clientX - drag.x;
          const dy = ev.clientY - drag.y;
          if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
          if (this.is3d()) {
            this.yaw = drag.yaw + dx * 0.01;
            this.pitch = U.clamp(drag.pitch + dy * 0.01, -1.4, 1.4);
          } else {
            this.hover = this.hitTest(mx, my);
          }
          return;
        }
        this.hover = this.hitTest(mx, my);
        this.updateTip(ev, mx, my);
      });
      box.addEventListener('pointerup', (ev) => {
        const [mx, my] = local(ev);
        if (drag && !drag.moved) {
          const k = this.hitTest(mx, my);
          if (k) this.app.store.set({ selected: k.id, panel: 'k', cursor: (k.xa + k.xb) / 2 });
          else this.app.store.set({ selected: null, panel: this.app.store.get().showPresent ? 'present' : 'epoch' });
        }
        drag = null;
      });
      box.addEventListener('pointerleave', () => {
        this.hover = null;
        this.tip.style.display = 'none';
      });
      box.addEventListener('wheel', (ev) => {
        if (!this.is3d()) return;
        ev.preventDefault();
        this.dist = U.clamp(this.dist + ev.deltaY * 0.0025, 1.4, 9);
      }, { passive: false });
    }

    is3d() {
      return !!this.app.store.get().mode3d;
    }

    hitTest(mx, my) {
      const E = this.engine;
      const s = this.app.store.get();
      const m = this.is3d() ? this.modelMatrix() : null;
      let best = null;
      let bd = 14 * 14;
      const act = (k) => this.act(k, s);
      E.knowledge.forEach((k, i) => {
        if (s.aspectFilter && k.aspect !== s.aspectFilter) return;
        let px;
        let py;
        if (m) [px, py] = this.project(m, this.pos[i]);
        else [px, py] = this.xy(i);
        const d = (px - mx) ** 2 + (py - my) ** 2;
        const r = 8 + 14 * act(k);
        if (d < r * r && d < bd) {
          bd = d;
          best = k;
        }
      });
      return best;
    }

    updateTip(ev, mx, my) {
      const k = this.hover;
      if (!k) {
        this.tip.style.display = 'none';
        return;
      }
      const E = this.engine;
      const st = E.statusOf(k);
      this.tip.innerHTML = `<b>${UI.esc(k.title)}</b><br><span class="muted">${UI.esc(E.anPath(k).join(' · '))}</span><br>${UI.span(k.t0, k.t1)} · W ${k.W.toFixed(2)} · <span style="color:${st.color}">${st.label}</span>`;
      this.tip.style.display = 'block';
      this.tip.style.left = Math.min(mx + 14, this.w - 250) + 'px';
      this.tip.style.top = Math.max(8, my - 10) + 'px';
    }

    xy(i) {
      const p = this.pos[i];
      return [24 + p.x * (this.w - 48), 26 + (1 - (p.y + 1) / 2) * (this.h - 52)];
    }

    // ------------------------------------------------------------------ кадр
    loop(t) {
      if (!this.running) return;
      const s = this.app.store.get();
      if (this.box.clientWidth !== this.w || this.box.clientHeight !== this.h) this.resize();
      const use3d = this.is3d() && this.gl;
      this.canvas.classList.toggle('hidden', use3d);
      this.glCanvas.classList.toggle('hidden', !use3d);
      if (use3d) this.renderGL();
      else this.render2D();
      requestAnimationFrame(this.loop);
    }

    /** Плавное движение курсора: граф перестраивается без скачков. */
    cursorNow() {
      const target = this.app.store.get().cursor;
      if (this.cx == null) this.cx = target;
      this.cx += (target - this.cx) * 0.2;
      if (Math.abs(target - this.cx) < 0.0005) this.cx = target;
      return this.cx;
    }

    /** Активация с учётом фильтров аспектов и подъаспектов. */
    act(k, s) {
      let a = this.engine.activation(k, this.cursorNow());
      if (s.aspectFilter && k.aspect !== s.aspectFilter) a *= 0.08;
      if (s.anFilter && k.an !== s.anFilter) a *= 0.08;
      if (s.showPresent) a = Math.max(a, this.engine.present().normalized[k.index] * 6);
      return U.clamp(a, 0, 1);
    }

    render2D() {
      const ctx = this.ctx;
      const E = this.engine;
      const s = this.app.store.get();
      const dpr = this.dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, this.w, this.h);
      const n = E.knowledge.length;
      const acts = E.knowledge.map((k) => this.act(k, s));
      const epoch = s.epoch == null ? E.epochAt(this.cx == null ? s.cursor : this.cx) : s.epoch;
      const attr = E.attractor(epoch);
      const inAttr = new Set(attr.community);
      // отрезки жизни долгоживущих K
      E.knowledge.forEach((k, i) => {
        if (k.xb - k.xa < 0.012 || acts[i] < 0.03) return;
        const [, py] = this.xy(i);
        const x0 = 24 + k.xa * (this.w - 48);
        const x1 = 24 + k.xb * (this.w - 48);
        const col = E.aspectOf(k).color;
        ctx.strokeStyle = U.rgba(col, 0.05 + 0.2 * acts[i]);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x0, py);
        ctx.lineTo(x1, py);
        ctx.stroke();
      });
      // рёбра
      for (const { a, b, w } of E.graphEdges) {
        const al = acts[a] * acts[b];
        if (al < 0.015) continue;
        const [ax, ay] = this.xy(a);
        const [bx, by] = this.xy(b);
        const ca = E.aspectOf(E.knowledge[a]).color;
        ctx.strokeStyle = U.rgba(ca, Math.min(0.75, 0.06 + 0.9 * al * Math.min(1, w * 2.5)));
        ctx.lineWidth = 0.6 + 1.2 * Math.min(1, w * 2);
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();
      }
      // узлы
      const labels = [];
      const placed = [];
      E.knowledge.forEach((k, i) => {
        const a = acts[i];
        if (a < 0.02) return;
        const [px, py] = this.xy(i);
        const col = E.aspectOf(k).color;
        const r = (2.2 + 6.5 * k.W) * Math.pow(0.3 + 0.7 * a, 0.75);
        if (inAttr.has(k.id) && a > 0.2) {
          ctx.beginPath();
          ctx.arc(px, py, r + 4, 0, Math.PI * 2);
          ctx.strokeStyle = U.rgba(col, 0.35 * a);
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fillStyle = U.rgba(col, 0.25 + 0.75 * a);
        ctx.fill();
        if (E.statusOf(k).id === 'disputed') {
          ctx.setLineDash([3, 2]);
          ctx.strokeStyle = U.rgba('#e05a5c', 0.8);
          ctx.lineWidth = 1.2;
          ctx.stroke();
          ctx.setLineDash([]);
        }
        if (k.origin !== 'base') {
          ctx.beginPath();
          ctx.arc(px, py, Math.max(1.2, r * 0.3), 0, Math.PI * 2);
          ctx.fillStyle = '#fff';
          ctx.fill();
        }
        if (s.selected === k.id) {
          ctx.beginPath();
          ctx.arc(px, py, r + 3, 0, Math.PI * 2);
          ctx.strokeStyle = '#fff';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
        if (this.hover === k) {
          ctx.beginPath();
          ctx.arc(px, py, r + 6, 0, Math.PI * 2);
          ctx.strokeStyle = U.rgba('#fff', 0.5);
          ctx.lineWidth = 1;
          ctx.stroke();
        }
        labels.push({ k, px, py, r, a, score: a * (0.4 + 0.6 * k.W) + (s.selected === k.id ? 10 : 0) });
      });
      labels.sort((x, y) => y.score - x.score);
      ctx.font = '11.5px Inter, "Segoe UI", Roboto, "Noto Sans", sans-serif';
      ctx.textBaseline = 'middle';
      for (const L of labels) {
        if (placed.length >= 16) break;
        if (L.a < 0.42 && s.selected !== L.k.id) continue;
        const title = L.k.title.length > 34 ? L.k.title.slice(0, 33) + '…' : L.k.title;
        const tw = ctx.measureText(title).width;
        const box = { x: L.px + L.r + 5, y: L.py - 8, w: tw + 8, h: 16 };
        if (box.x + box.w > this.w - 6) box.x = L.px - L.r - 7 - box.w;
        if (placed.some((b) => !(box.x > b.x + b.w || box.x + box.w < b.x || box.y > b.y + b.h || box.y + box.h < b.y))) continue;
        placed.push(box);
        ctx.fillStyle = 'rgba(10,14,19,0.82)';
        ctx.fillRect(box.x, box.y, box.w, box.h);
        ctx.fillStyle = L.k.origin !== 'base' ? '#ffffff' : 'rgba(215,221,230,' + (0.55 + 0.45 * L.a) + ')';
        ctx.fillText(title, box.x + 4, L.py);
      }
    }

    renderGL() {
      const gl = this.gl;
      const E = this.engine;
      const s = this.app.store.get();
      const dpr = this.dpr;
      gl.viewport(0, 0, this.glCanvas.width, this.glCanvas.height);
      gl.clearColor(0.039, 0.055, 0.075, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.enable(gl.DEPTH_TEST);
      const m = this.modelMatrix();
      const n = E.knowledge.length;
      const acts = E.knowledge.map((k) => this.act(k, s));
      const epoch = s.epoch == null ? E.epochAt(this.cx == null ? s.cursor : this.cx) : s.epoch;
      const attr = E.attractor(epoch);
      const inAttr = new Set(attr.community);
      // линии
      const lp = [];
      const lc = [];
      for (const { a, b, w } of E.graphEdges) {
        const al = acts[a] * acts[b];
        if (al < 0.015) continue;
        const pa = this.world(this.pos[a]);
        const pb = this.world(this.pos[b]);
        lp.push(...pa, ...pb);
        const [r, g, bl] = U.hexToRgb(E.aspectOf(E.knowledge[a]).color);
        const alpha = Math.min(0.7, 0.05 + 0.8 * al * Math.min(1, w * 2.5));
        lc.push(r / 255, g / 255, bl / 255, alpha, r / 255, g / 255, bl / 255, alpha);
      }
      const pl = this.progLine;
      gl.useProgram(pl.p);
      gl.uniformMatrix4fv(pl.uMVP, false, m);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bufLPos);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(lp), gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(pl.aPos);
      gl.vertexAttribPointer(pl.aPos, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bufLCol);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(lc), gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(pl.aCol);
      gl.vertexAttribPointer(pl.aCol, 4, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.LINES, 0, lp.length / 3);
      // точки
      const pp = [];
      const pc = [];
      const ps = [];
      E.knowledge.forEach((k, i) => {
        const a = acts[i];
        pp.push(...this.world(this.pos[i]));
        const [r, g, b] = U.hexToRgb(E.aspectOf(k).color);
        const big = inAttr.has(k.id) && a > 0.2 ? 1.6 : 1;
        pc.push(r / 255, g / 255, b / 255, 0.2 + 0.8 * a);
        ps.push((2.4 + 6.5 * k.W) * Math.pow(0.3 + 0.7 * a, 0.75) * big * (s.selected === k.id ? 1.4 : 1) * dpr);
      });
      const pt = this.progPoint;
      gl.useProgram(pt.p);
      gl.uniformMatrix4fv(pt.uMVP, false, m);
      gl.uniform1f(pt.uScale, this.glCanvas.height * 0.9);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bufPos);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pp), gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(pt.aPos);
      gl.vertexAttribPointer(pt.aPos, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bufCol);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pc), gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(pt.aCol);
      gl.vertexAttribPointer(pt.aCol, 4, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bufSize);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(ps), gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(pt.aSize);
      gl.vertexAttribPointer(pt.aSize, 1, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.POINTS, 0, n);
      // подписи поверх (2D-слой)
      const ctx = this.ctx;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, this.w, this.h);
      ctx.font = '11.5px Inter, "Segoe UI", Roboto, "Noto Sans", sans-serif';
      ctx.textBaseline = 'middle';
      const order = E.knowledge.map((k, i) => i).sort((a, b) => acts[b] * E.knowledge[b].W - acts[a] * E.knowledge[a].W);
      const placed = [];
      let count = 0;
      for (const i of order) {
        const k = E.knowledge[i];
        if (count >= 14) break;
        if (acts[i] < 0.42 && s.selected !== k.id) continue;
        const [px, py, cw] = this.project(m, this.pos[i]);
        if (cw <= 0.1) continue;
        const title = k.title.length > 34 ? k.title.slice(0, 33) + '…' : k.title;
        const tw = ctx.measureText(title).width;
        const box = { x: px + 9, y: py - 8, w: tw + 8, h: 16 };
        if (box.x + box.w > this.w - 6) box.x = px - 11 - box.w;
        if (placed.some((b) => !(box.x > b.x + b.w || box.x + box.w < b.x || box.y > b.y + b.h || box.y + box.h < b.y))) continue;
        placed.push(box);
        count++;
        ctx.fillStyle = 'rgba(10,14,19,0.82)';
        ctx.fillRect(box.x, box.y, box.w, box.h);
        ctx.fillStyle = k.origin !== 'base' ? '#fff' : `rgba(215,221,230,${0.55 + 0.45 * acts[i]})`;
        ctx.fillText(title, box.x + 4, py);
      }
    }
  }

  BKM.GraphView = GraphView;
})(typeof window !== 'undefined' ? window : globalThis);
