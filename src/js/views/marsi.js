/* МАРСИ · вид: монолит → аспекты → симптомы-ячейки A_n (дерево в стиле рис. 3) → микро-методы → план-клей.
 * Красный V — целостная картина; синие пунктирные стрелки — расширение; зелёная ячейка — корневая причина;
 * фиолетовые стрелки — зона валентности; жёлтый пунктир — «чёрный ящик» (ε). */
(function (root) {
  'use strict';
  const BKM = (root.BKM = root.BKM || {});
  const U = BKM.U;
  const UI = BKM.UI;
  const esc = UI.esc;
  const MP = BKM.MARSI;

  /** Геометрия дерева. Колонки аспектов переносятся на следующую полосу, чтобы дерево умещалось по ширине контейнера;
   * каждая полоса начинается своим узлом V (монолит) и читается сверху вниз. */
  function layout(M, D, width) {
    const cells = M.cells;
    const aspectsUsed = D.aspects.filter((a) => cells.some((c) => c.aspect === a.id));
    const perBand = Math.max(1, Math.min(aspectsUsed.length, Math.floor((width - 32) / 168)));
    const colW = U.clamp((width - 32) / perBand, 168, 260);
    const totalW = Math.round(colW * perBand + 32);
    const nodeW = Math.round(colW - 24);
    const rowH = 64;
    const nodeH = 36;
    const bands = [];
    aspectsUsed.forEach((a, i) => {
      const b = Math.floor(i / perBand);
      (bands[b] = bands[b] || []).push(a);
    });
    const rows = {};
    cells.forEach((c) => (rows[c.aspect] = (rows[c.aspect] || 0) + 1));
    const used = {};
    const pos = {};
    const order = [];
    const aspectX = {};
    const aspectY = {};
    const bandTop = [];
    let top = 8;
    bands.forEach((list, b) => {
      bandTop[b] = top;
      const vY = top + (b === 0 ? 20 : 12);
      const aY = vY + (b === 0 ? 46 : 32);
      const offset = (totalW - list.length * colW) / 2;
      list.forEach((a, j) => {
        aspectX[a.id] = Math.round(offset + j * colW + colW / 2);
        aspectY[a.id] = aY;
      });
      const nRows = Math.max(1, ...list.map((a) => rows[a.id] || 0));
      top = aY + 48 + (nRows - 1) * rowH + 18 + 26;
    });
    const place = (c) => {
      const r = used[c.aspect] || 0;
      used[c.aspect] = r + 1;
      pos[c.id] = { x: aspectX[c.aspect], y: aspectY[c.aspect] + 48 + r * rowH };
      order.push(c);
      c.children.forEach((id) => place(cells.find((z) => z.id === id)));
    };
    cells.filter((c) => !c.parent).forEach(place);
    const vY = (b) => bandTop[b] + (b === 0 ? 20 : 12);
    return { pos, order, totalW, totalH: top - 26 + 6, nodeW, nodeH, aspectsUsed, aspectX, aspectY, bands, vY, colW };
  }

  UI.views.marsi = {
    mount(root, app) {
      this.app = app;
      this.root = root;
      root.innerHTML = `<div class="three">
        <div class="col">
          <div class="panel">
            <h3>Монолит</h3>
            <p class="small muted" style="margin-bottom:6px">Опишите целостную картину своими словами. Система разобьёт её на аспекты и симптомы-ячейки, нормирует параметры в 0..1 и подберёт микро-методы.</p>
            <div class="row" style="margin-bottom:6px" id="ms-samples"></div>
            <textarea id="ms-text" placeholder="Например: у меня пекарня, падает выручка, я не высыпаюсь…" style="min-height:190px"></textarea>
            <div class="row" style="margin-top:8px">
              <button class="btn primary" data-act="parse">Разобрать монолит</button>
              <button class="btn" data-act="clear">Очистить</button>
            </div>
            <label class="field" style="margin-top:12px">Бюджет ресурсов (влияет на r_obj и план): <span class="val" id="ms-budget-v"></span>
              <input type="range" id="ms-budget" min="0" max="1" step="0.05" value="0.5">
            </label>
          </div>
          <div class="panel" id="ms-summary"></div>
        </div>
        <div class="col">
          <div class="panel" style="padding:8px 12px">
            <div class="legend">
              <span><i style="background:#e05a5c;border-radius:3px"></i>V — целостная картина (монолит)</span>
              <span><i style="background:var(--accent);border-radius:3px"></i>A_n — выбранная (текущая) ячейка</span>
              <span><i style="background:#79c0ff;width:6px;height:6px"></i>начало зоны валентности</span>
              <span><i style="background:transparent;border:1.5px dashed var(--accent);border-radius:0"></i>синие стрелки — расширение</span>
              <span><i style="background:#5fbf6f"></i>корневая причина</span>
              <span><i style="background:#b78ab6"></i>зона валентности</span>
              <span><i style="background:transparent;border:1.5px dashed var(--warn);border-radius:0"></i>чёрный ящик (ε)</span>
            </div>
          </div>
          <div class="svgwrap" id="ms-svgwrap"></div>
        </div>
        <div class="col" id="ms-right"></div>
      </div>`;
      this.el = {
        samples: root.querySelector('#ms-samples'),
        text: root.querySelector('#ms-text'),
        budget: root.querySelector('#ms-budget'),
        budgetV: root.querySelector('#ms-budget-v'),
        summary: root.querySelector('#ms-summary'),
        svgwrap: root.querySelector('#ms-svgwrap'),
        right: root.querySelector('#ms-right'),
      };
      this.el.samples.innerHTML = `<span class="small muted">Образцы:</span>` + BKM.MARSI_DATA.samples.map((s) => `<button class="btn sm" data-sample="${s.id}">${esc(s.label)}</button>`).join('');
      this.onClick = (ev) => {
        const smp = ev.target.closest('[data-sample]');
        if (smp) return this.loadSample(smp.dataset.sample);
        const cell = ev.target.closest('[data-cell]');
        if (cell) return app.store.set((s) => ({ marsi: { ...s.marsi, selected: cell.dataset.cell } }));
        const act = ev.target.closest('[data-act]');
        if (!act) return;
        const a = act.dataset.act;
        const id = act.dataset.id;
        if (a === 'parse') return this.parse();
        if (a === 'clear') return this.clear();
        if (a === 'apply') return this.apply(id);
        if (a === 'expand') return this.expand();
        if (a === 'bb') return this.toggleBB();
        if (a === 'runplan') return this.runPlan();
        if (a === 'reset') return this.reset();
        if (a === 'cell') return app.store.set((st) => ({ marsi: { ...st.marsi, selected: id } }));
      };
      root.addEventListener('click', this.onClick);
      this.onInput = (ev) => {
        if (ev.target.id === 'ms-budget') {
          app.marsi.setBudget(parseFloat(ev.target.value));
          this.el.budgetV.textContent = U.formatNum(parseFloat(ev.target.value), 2);
          return this.renderLive(true);
        }
        const p = ev.target.closest('[data-param]');
        if (p) {
          app.marsi.setParam(p.dataset.cell, p.dataset.param, parseFloat(ev.target.value));
          this.renderLive(false);
        }
      };
      root.addEventListener('input', this.onInput);
      this.unsub = app.store.subscribe(() => this.update());
      const ms = app.store.get().marsi;
      this.el.text.value = ms.text || '';
      if (app.marsi.model) {
        this.el.budget.value = app.marsi.model.budget;
      }
      this.el.budgetV.textContent = U.formatNum(parseFloat(this.el.budget.value), 2);
      this.renderAll();
    },

    unmount() {
      this.unsub();
      this.root.removeEventListener('click', this.onClick);
      this.root.removeEventListener('input', this.onInput);
    },

    setMarsi(patch) {
      this.app.store.set((s) => ({ marsi: Object.assign({}, s.marsi, typeof patch === 'function' ? patch(s.marsi) : patch) }));
    },

    parse() {
      const text = this.el.text.value;
      if (!text.trim()) return UI.toast('Сначала опишите ситуацию');
      this.run(text);
    },

    run(text) {
      const app = this.app;
      const M = app.marsi.parse(text);
      this.el.budget.value = M.budget;
      this.el.budgetV.textContent = U.formatNum(M.budget, 2);
      this.setMarsi({ text, selected: M.root, tick: 0 });
      UI.toast(`Разобрано: ячеек ${M.cells.length}, корневая причина — «${(app.marsi.cellById(M.root) || {}).name}»`);
    },

    clear() {
      this.el.text.value = '';
      this.app.marsi.model = null;
      this.setMarsi({ text: '', selected: null, tick: 0 });
    },

    loadSample(id) {
      const s = BKM.MARSI_DATA.samples.find((x) => x.id === id);
      if (!s) return;
      this.el.text.value = s.text;
      this.run(s.text);
    },

    apply(methodId) {
      const app = this.app;
      const before = app.marsi.model ? app.marsi.model.damage : null;
      const res = app.marsi.applyMethod(methodId);
      if (!res) return UI.toast('Метод уже выполнен');
      this.setMarsi((m) => ({ tick: m.tick + 1, selected: res.touched[0] || m.selected }));
      UI.toast(`Выполнено: «${res.method.name}». Суммарный ущерб: ${U.formatNum(before, 2)} → ${U.formatNum(res.damage, 2)}`);
    },

    expand() {
      const app = this.app;
      const id = app.store.get().marsi.selected;
      const inp = this.el.right.querySelector('#ms-child');
      const name = inp && inp.value.trim();
      if (!id) return UI.toast('Выберите ячейку');
      if (!name) return UI.toast('Введите название дочерней ячейки');
      const c = app.marsi.expand(id, name);
      this.setMarsi((m) => ({ tick: m.tick + 1, selected: c.id }));
      UI.toast(`Ячейка «${name}» углубляет «${app.marsi.cellById(id).name}» и остаётся связанной с родителем`);
    },

    toggleBB() {
      const app = this.app;
      const id = app.store.get().marsi.selected;
      const c = app.marsi.cellById(id);
      if (!c) return;
      app.marsi.markBlackBox(id, !c.blackBox);
      this.setMarsi((m) => ({ tick: m.tick + 1 }));
      UI.toast(c.blackBox ? '«Чёрный ящик» снят: неопределённость ε уменьшена' : 'Ячейка помечена как «чёрный ящик»: ε поглощает неизвестное');
    },

    runPlan() {
      const app = this.app;
      const plan = app.marsi.model && app.marsi.model.plan;
      if (!plan || !plan.items.length) return UI.toast('План пуст');
      const ids = plan.items.map((it) => it.method.id);
      ids.forEach((id, i) => setTimeout(() => this.apply(id), i * 160));
    },

    reset() {
      const app = this.app;
      const text = app.store.get().marsi.text;
      if (text) this.run(text);
    },

    // ------------------------------------------------------------------ отрисовка
    update() {
      const app = this.app;
      const ms = app.store.get().marsi;
      if (ms.tick !== this.lastTick || ms.selected !== this.lastSel) this.renderAll();
    },

    renderAll() {
      const app = this.app;
      const ms = app.store.get().marsi;
      this.lastTick = ms.tick;
      this.lastSel = ms.selected;
      const M = app.marsi.model;
      if (!M) {
        this.el.summary.innerHTML = '<div class="empty">Разберите монолит — здесь появятся ячейки, корневая причина и зона валентности.</div>';
        this.el.svgwrap.innerHTML = '<div class="empty" style="padding:40px;text-align:center">Дерево ячеек появится после разбора монолита.</div>';
        this.el.right.innerHTML = '';
        return;
      }
      if (ms.selected && !app.marsi.cellById(ms.selected)) this.setMarsi({ selected: M.root });
      this.renderSummary();
      this.renderTree();
      this.renderCard();
      this.renderPlan();
      this.renderHistory();
    },

    renderSummary() {
      const app = this.app;
      const M = app.marsi.model;
      const root = app.marsi.cellById(M.root);
      const start = app.marsi.cellById(M.valenceStart);
      const eps = U.mean(M.cells.map((c) => c.epsilon));
      this.el.summary.innerHTML = `<h3>Состояние разбора</h3>
        <div class="grid2">
          <div class="stat"><b>${M.cells.length}</b><span>ячеек A_n</span></div>
          <div class="stat"><b>${U.formatNum(M.damage, 2)}</b><span>суммарный ущерб Σ S·y</span></div>
          <div class="stat"><b style="font-size:12.5px;color:#5fbf6f">${esc(root ? root.name : '—')}</b><span>корневая причина Z_n</span></div>
          <div class="stat"><b style="font-size:12.5px;color:#79c0ff">${esc(start ? start.name : '—')}</b><span>верх зоны валентности</span></div>
        </div>
        <dl class="kv" style="margin-top:8px">
          <dt>Итерация</dt><dd>${M.iteration}</dd>
          <dt>Выполнено методов</dt><dd>${M.done.length}</dd>
          <dt>Средняя неопределённость ε</dt><dd>${U.formatNum(eps, 3)}</dd>
          <dt>Ресурсы r_obj (диапазон)</dt><dd>${U.formatNum(Math.min(...M.cells.map((c) => c.rObj)), 2)} — ${U.formatNum(Math.max(...M.cells.map((c) => c.rObj)), 2)}</dd>
        </dl>
        <div class="note">Шаг i → i+1 выполняется после одного микро-метода и обратной связи: параметры ячейки меняются, состояния пересчитываются, веса фрактальной формулы обучаются.</div>`;
    },

    renderTree() {
      const app = this.app;
      const M = app.marsi.model;
      const D = BKM.MARSI_DATA;
      const sel = app.store.get().marsi.selected || M.root;
      const width = Math.max(320, this.el.svgwrap.clientWidth || 700);
      const L = layout(M, D, width);
      const valSet = new Set(M.valencePath || []);
      let edges = '';
      let nodes = '';
      const cx = L.totalW / 2;
      const nodeW = L.nodeW;
      const h = L.nodeH;
      const byId = {};
      M.cells.forEach((c) => (byId[c.id] = c));
      const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
      const maxChars = Math.floor((nodeW - 22) / 6.4);
      // полосы: узел V (монолит) → аспекты своей полосы
      L.bands.forEach((list, b) => {
        const first = b === 0;
        const vy = L.vY(b);
        const vb = vy + (first ? 18 : 10);
        list.forEach((a) => {
          const ax = L.aspectX[a.id];
          const at = L.aspectY[a.id] - 14;
          edges += `<path class="edge mono" d="M${cx},${vb} C${cx},${vb + 12} ${ax},${at - 12} ${ax},${at}" />`;
          nodes += `<g class="aspectnode" transform="translate(${ax},${L.aspectY[a.id]})"><title>${esc(a.name)}</title><rect x="${-L.colW / 2 + 12}" y="-14" width="${L.colW - 24}" height="28" rx="6" fill="${U.rgba(a.color, 0.18)}" stroke="${a.color}" stroke-width="1" /><text text-anchor="middle" y="4" fill="#e9eef5" font-size="11.5">${esc(cut(a.name, Math.floor((L.colW - 40) / 6.6)))}</text></g>`;
        });
        const vw = first ? 96 : 78;
        nodes += `<g class="cell mono" transform="translate(${cx},${vy})"><rect x="${-vw}" y="${first ? -18 : -10}" width="${2 * vw}" height="${first ? 36 : 20}" rx="8" fill="#5a1f22" stroke="#e05a5c" stroke-width="1.5" />${
          first
            ? `<text x="0" y="-2" text-anchor="middle" fill="#ffd9da" font-size="12.5" font-weight="700">V — целостная картина</text><text x="0" y="12" text-anchor="middle" fill="#e9a9aa" font-size="10">монолит: ${M.cells.length} симптомов, ${M.edges.length} связей</text>`
            : `<text x="0" y="4" text-anchor="middle" fill="#ffd9da" font-size="11" font-weight="700">V · продолжение разбора</text>`
        }</g>`;
      });
      // аспект → ячейки (расширение) и родители → дети
      L.order.forEach((c) => {
        const p = L.pos[c.id];
        const ax = L.aspectX[c.aspect];
        if (!c.parent) edges += `<line class="edge expand" x1="${ax}" y1="${L.aspectY[c.aspect] + 14}" x2="${p.x}" y2="${p.y - h / 2 - 2}" marker-end="url(#m-arrow-b)" />`;
        else {
          const pp = L.pos[c.parent];
          edges += `<line class="edge expand" x1="${pp.x}" y1="${pp.y + h / 2}" x2="${p.x}" y2="${p.y - h / 2 - 2}" marker-end="url(#m-arrow-b)" />`;
        }
      });
      // причинные связи: ортогональные маршруты идут в просветах между колонками и между рядами, не пересекая ячейки
      const colIndex = {};
      L.bands.forEach((list, b) => list.forEach((a, j) => (colIndex[a.id] = { b, j })));
      const rightEdge = (asp) => L.aspectX[asp] + nodeW / 2;
      const leftEdge = (asp) => L.aspectX[asp] - nodeW / 2;
      const lanes = {};
      const laneRight = (asp) => {
        const { b, j } = colIndex[asp];
        const next = L.bands[b][j + 1];
        const k = lanes[b + ':' + j] || 0;
        lanes[b + ':' + j] = k + 1;
        const center = next ? (rightEdge(asp) + leftEdge(next.id)) / 2 : rightEdge(asp) + 12;
        return center + [-9, -4, 1, 6][k % 4];
      };
      const margin = L.totalW - 7;
      M.edges.forEach((e) => {
        const ca = byId[e.from];
        const cb = byId[e.to];
        const a = L.pos[e.from];
        const b = L.pos[e.to];
        if (!ca || !cb || !a || !b) return;
        const isVal = valSet.has(e.from) && valSet.has(e.to) && (M.valence || []).some((v) => v.from === e.from && v.to === e.to);
        const sameBand = colIndex[ca.aspect].b === colIndex[cb.aspect].b;
        const dir = b.y >= a.y ? 1 : -1;
        const yh1 = dir > 0 ? a.y + 32 : a.y - 26;
        const yh2 = dir > 0 ? b.y - 26 : b.y + 32;
        const la = laneRight(ca.aspect);
        const lb = laneRight(cb.aspect);
        const pts = [[rightEdge(ca.aspect), a.y], [la, a.y], [la, yh1]];
        if (sameBand) pts.push([lb, yh1]);
        else pts.push([margin, yh1], [margin, yh2], [lb, yh2]);
        pts.push([lb, b.y], [rightEdge(cb.aspect), b.y]);
        const d = pts.map((p, i) => (i ? ' L' : 'M') + p[0].toFixed(1) + ',' + p[1].toFixed(1)).join('');
        const near = sameBand && Math.abs(lb - la) < 20;
        const lx = near ? Math.max(la, lb) + 12 : sameBand ? (la + lb) / 2 : (la + margin) / 2;
        edges += `<path class="edge ${isVal ? 'valence' : 'causal'} ${e.w >= 0.6 ? 'strong' : ''}" d="${d}" marker-end="url(#${isVal ? 'm-arrow-v' : 'm-arrow'})" /><text class="wlabel" x="${lx.toFixed(1)}" y="${yh1 - 4}" text-anchor="${near ? 'start' : 'middle'}">${U.formatNum(e.w, 2)}</text>`;
      });
      // ячейки
      L.order.forEach((c) => {
        const p = L.pos[c.id];
        const color = app.marsi.aspect(c.aspect).color;
        const w = nodeW;
        const cls = ['cell', c.isRoot ? 'root' : '', c.id === sel ? 'sel' : '', c.blackBox ? 'bb' : ''].join(' ');
        nodes += `<g class="${cls}" data-cell="${esc(c.id)}" transform="translate(${p.x},${p.y})">
          <rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="7" />
          <rect x="${-w / 2}" y="${-h / 2}" width="5" height="${h}" rx="2" fill="${color}" />
          <title>${esc(c.name)}</title>
          <text x="${-w / 2 + 12}" y="-3">${esc(cut(c.name, maxChars))}</text>
          <text class="sub" x="${-w / 2 + 12}" y="11">S ${U.formatNum(c.S, 2)} · Wn ${U.formatNum(c.Wn, 2)} · B ${U.formatNum(c.B, 2)}</text>
          ${c.isRoot ? `<circle cx="${w / 2 - 11}" cy="${-9}" r="7" fill="#5fbf6f" /><text x="${w / 2 - 11}" y="-5.5" text-anchor="middle" font-size="9" fill="#0d1117" font-weight="700">Z</text>` : ''}
          ${c.blackBox ? `<text x="${w / 2 - 9}" y="${h / 2 - 5}" text-anchor="middle" font-size="10" fill="#e3c04b" font-weight="700">ε</text>` : ''}
          ${c.id === M.valenceStart ? `<circle cx="${w / 2 - 11}" cy="${h / 2 - 9}" r="5" fill="#79c0ff" />` : ''}
        </g>`;
      });
      this.el.svgwrap.innerHTML = `<svg width="${L.totalW}" height="${L.totalH}" viewBox="0 0 ${L.totalW} ${L.totalH}" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <marker id="m-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#6b7a90" /></marker>
          <marker id="m-arrow-b" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#58a6ff" /></marker>
          <marker id="m-arrow-v" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#b78ab6" /></marker>
        </defs>
        ${edges}
        ${nodes}
      </svg>`;
    },

    renderCard() {
      const app = this.app;
      const M = app.marsi.model;
      const id = app.store.get().marsi.selected || M.root;
      const c = app.marsi.cellById(id);
      if (!c) {
        this.el.right.innerHTML = '';
        return;
      }
      const D = BKM.MARSI_DATA;
      const parent = c.parent ? app.marsi.cellById(c.parent) : null;
      const sliders = MP.PARAMS.map((k) => {
        const letter = MP.LETTER[k];
        return `<div class="param wide" title="${esc(MP.PARAM_NAMES[k])}"><span style="color:var(--accent2)">${letter}<sup>${k}</sup> · ${esc(MP.PARAM_NAMES[k].split(' ')[0])}</span><input type="range" min="0" max="1" step="0.01" value="${U.formatNum(c.params[k], 2)}" data-param="${k}" data-cell="${esc(c.id)}"><span class="v" id="ms-p-${k}">${U.formatNum(c.params[k], 2)}</span></div>`;
      }).join('');
      const methods = (c.methods || [])
        .filter((m) => m.effect > 0 || m.sim > 0.1)
        .slice(0, 6)
        .map((m) => {
          const done = M.done.includes(m.method.id);
          return `<div style="padding:6px 0;border-bottom:1px solid var(--line)">
            <div class="row" style="justify-content:space-between;gap:6px"><div class="t small"><b>${esc(m.method.name)}</b> <span class="dim">· цена r ${U.formatNum(m.method.r, 2)}</span></div><button class="btn sm ${done ? '' : 'primary'}" data-act="apply" data-id="${esc(m.method.id)}" ${done ? 'disabled' : ''}>${done ? 'выполнено' : 'Применить'}</button></div>
            <div class="s">${esc(m.method.desc)}</div>
            <div class="s mono">эффект ${U.formatNum(m.effect, 2)} · близость ${U.formatNum(m.sim, 2)} · доверие ${U.formatNum(m.trust, 2)} · счёт ${U.formatNum(m.score, 2)}${m.method.side ? ' · <span style="color:var(--warn)">есть побочный вред</span>' : ''}</div>
          </div>`;
        })
        .join('');
      this.el.right.innerHTML = `<div class="card">
        <div class="row" style="justify-content:space-between;align-items:flex-start;gap:6px"><h3 style="margin:0;flex:1 1 auto;min-width:0">${esc(c.name)}</h3><span class="tag">${esc(app.marsi.aspect(c.aspect).name)}</span></div>
        <div class="row" style="margin:4px 0 6px">
          ${c.isRoot ? '<span class="tag ok">корневая причина Z_n</span>' : ''}
          ${c.id === M.valenceStart ? '<span class="tag" style="color:#79c0ff;border-color:#2d65b8">верх зоны валентности</span>' : ''}
          ${c.blackBox ? '<span class="tag warn">чёрный ящик</span>' : ''}
          <span class="tag">уровень ${c.depth + 1}</span>
        </div>
        <div class="small muted">${parent ? `Родитель: ${esc(parent.name)} · ` : ''}Ущерб ячейки: S·y = ${U.formatNum(c.S * c.params.y, 2)}</div>
        ${c.evidence.length ? `<details style="margin:8px 0"><summary class="small" style="cursor:pointer">Из чего взято (${c.evidence.length} фраз)</summary>${c.evidence.slice(0, 4).map((e) => `<div class="small muted" style="margin-top:4px">«${esc(e)}»</div>`).join('')}</details>` : ''}
        <h4>Параметры ячейки (нормированы 0..1)</h4>
        <div class="col" style="gap:4px">${sliders}</div>
        <div id="ms-live"></div>
        <div class="row" style="margin-top:10px">
          <input type="text" id="ms-child" placeholder="Название дочерней ячейки" style="flex:1 1 160px">
          <button class="btn sm" data-act="expand">Углубнить</button>
          <button class="btn sm" data-act="bb">${c.blackBox ? 'Снять чёрный ящик' : 'Чёрный ящик'}</button>
        </div>
      </div>
      <div class="card">
        <h4 style="margin-top:0">Микро-методы для ячейки</h4>
        <div class="small muted" style="margin-bottom:4px">Подбор по векторам (косинусная близость описания метода и ячейки), эффекту и индексу доверия.</div>
        <div class="list">${methods || '<div class="empty">Методов не найдено</div>'}</div>
      </div>
      <div id="ms-plan"></div>
      <div id="ms-history"></div>`;
      this.renderLive(true);
    },

    /** Живые значения без перерисовки ползунков. */
    renderLive(full) {
      const app = this.app;
      const M = app.marsi.model;
      const id = app.store.get().marsi.selected || M.root;
      const c = app.marsi.cellById(id);
      const live = this.el.right.querySelector('#ms-live');
      if (!c || !live) return;
      MP.PARAMS.forEach((k) => {
        const el = this.el.right.querySelector('#ms-p-' + k);
        if (el) el.textContent = U.formatNum(c.params[k], 2);
      });
      const p = c.params;
      const staticSum = U.sum(MP.PARAMS.map((k) => MP.COEF[k] * p[k]));
      const fractSum = U.sum(MP.PARAMS.map((k) => M.weights[k] * p[k]));
      live.innerHTML = `<dl class="kv" style="margin-top:10px">
        <dt>ε неопределённость</dt><dd>${U.formatNum(c.epsilon, 3)}</dd>
        <dt>r цена · r_obj · R</dt><dd>${U.formatNum(c.r, 2)} · ${U.formatNum(c.rObj, 3)} · ${U.formatNum(c.R, 2)}</dd>
        <dt>A измеренное</dt><dd>${U.formatNum(c.A, 3)}</dd>
        <dt>Â прогноз (фрактал)</dt><dd>${U.formatNum(c.Ahat, 3)}</dd>
        <dt>W вес ячейки · Wn</dt><dd>${U.formatNum(c.W, 2)} · ${U.formatNum(c.Wn, 3)}</dd>
        <dt>O входящий поток причин</dt><dd>${U.formatNum(c.O, 3)}</dd>
        <dt>S эффективная тяжесть</dt><dd>${U.formatNum(c.S, 3)}</dd>
        <dt>Z корневая причина</dt><dd>${U.formatNum(c.Z, 3)}</dd>
        <dt>B приоритет · P вмешательства</dt><dd>${U.formatNum(c.B, 3)} · ${U.formatNum(c.P, 3)}</dd>
      </dl>
      <div class="formula" style="margin-top:8px">A = (${MP.PARAMS.map((k) => `${U.formatNum(MP.COEF[k], 2)}·${U.formatNum(p[k], 2)}`).join(' + ')})·${U.formatNum(c.rObj, 3)} + ${U.formatNum(c.epsilon, 3)} = ${U.formatNum(c.A, 3)}</div>
      <div class="formula" style="margin-top:4px">Â = (${MP.PARAMS.map((k) => `${U.formatNum(M.weights[k], 2)}·${U.formatNum(p[k], 2)}`).join(' + ')})·${U.formatNum(c.rObj, 3)}·${U.formatNum(M.rObs, 2)} + ${U.formatNum(c.epsilon, 3)} = ${U.formatNum(c.Ahat, 3)}</div>`;
      if (!full) {
        // при движении ползунка обновляем дерево и план, но не саму карточку
        this.renderTree();
        this.renderSummary();
        this.renderPlan();
      }
    },

    renderPlan() {
      const app = this.app;
      const M = app.marsi.model;
      const plan = M.plan;
      const box = this.el.right.querySelector('#ms-plan');
      if (!box) return;
      const items = plan.items
        .map((it) => `<div style="padding:6px 0;border-bottom:1px solid var(--line)"><div class="t small"><b>${esc(it.method.name)}</b> → ${esc(it.cellName)}</div><div class="s mono">приоритет P ${U.formatNum(it.P, 2)} · счёт ${U.formatNum(it.score, 2)} · r ${U.formatNum(it.method.r, 2)}${M.done.includes(it.method.id) ? ' · выполнено' : ''}</div></div>`)
        .join('');
      const pairs = plan.pairs
        .map((pp) => {
          const name = (id) => (D_method(app, id) || {}).name || id;
          return `<div class="small"><span class="mono" style="color:${pp.phi > 0 ? 'var(--ok)' : 'var(--bad)'}">Φ = ${pp.phi === -Infinity ? '−∞' : UI.signed(pp.phi, 2)}</span> · ${esc(name(pp.a))} + ${esc(name(pp.b))}: ${esc(pp.note || '')}</div>`;
        })
        .join('');
      box.innerHTML = `<div class="card">
        <div class="row" style="justify-content:space-between;align-items:baseline"><h4 style="margin:0">План-клей · итерация ${M.iteration}</h4><button class="btn sm primary" data-act="runplan" ${plan.items.length ? '' : 'disabled'}>Выполнить весь план</button></div>
        <div class="list">${items || '<div class="empty">В бюджет не поместилось ни одного метода — увеличьте бюджет.</div>'}</div>
        <h4 style="margin-top:10px">Формула клея</h4>
        <div class="formula">КЛЕЙ = ΣW_i − Σr_i + ΣΦ_jk − ε</div>
        <div class="formula" style="margin-top:4px">= ${U.formatNum(plan.sumW, 2)} − ${U.formatNum(plan.sumR, 2)} + (${UI.signed(plan.sumPhi, 2)}) − ${U.formatNum(plan.eps, 3)} = <b style="color:var(--accent2)">${U.formatNum(plan.glue, 2)}</b></div>
        <div class="small muted" style="margin-top:6px">Бюджет плана: ${U.formatNum(plan.spent, 2)} из ${U.formatNum(plan.budget, 2)}. ${pairs ? 'Взаимодействия Φ:' : 'Ненулевых взаимодействий Φ в плане нет.'}</div>
        ${pairs}
      </div>`;
    },

    renderHistory() {
      const app = this.app;
      const M = app.marsi.model;
      const box = this.el.right.querySelector('#ms-history');
      if (!box) return;
      const maxD = Math.max(1e-9, ...M.history.map((h) => h.damage), M.damage);
      const rows = M.history
        .slice()
        .reverse()
        .map((h) => {
          const names = h.touched.map((id) => (app.marsi.cellById(id) || {}).name).filter(Boolean).join(', ');
          return `<div style="padding:6px 0;border-bottom:1px solid var(--line)"><div class="t small"><b>${esc(h.method)}</b> <span class="dim">· шаг ${h.iteration}</span></div><div class="s">ущерб ${U.formatNum(h.damage, 2)} · затронуто: ${esc(names)}</div></div>`;
        })
        .join('');
      box.innerHTML = `<div class="card">
        <h4 style="margin-top:0">Итерации i → i+1</h4>
        <div class="history">${M.history.map((h) => `<i style="height:${Math.max(4, (100 * h.damage) / maxD)}%" title="${esc(h.method)}: ущерб ${U.formatNum(h.damage, 2)}"></i>`).join('')}<i style="height:${Math.max(4, (100 * M.damage) / maxD)}%;background:var(--ok)" title="текущий ущерб ${U.formatNum(M.damage, 2)}"></i></div>
        <div class="list" style="margin-top:6px">${rows || '<div class="empty">Микро-методы ещё не выполнялись.</div>'}</div>
        <h4 style="margin-top:10px">Веса фрактальной формулы (обучаются)</h4>
        <div class="small mono">${MP.PARAMS.map((k) => `${MP.LETTER[k]}<sup>${k}</sup> ${U.formatNum(M.weights[k], 3)}`).join(' · ')}</div>
        <div class="row" style="margin-top:10px"><button class="btn sm" data-act="reset">Начать разбор заново</button></div>
      </div>`;
    },
  };

  function D_method(app, id) {
    return BKM.MARSI_DATA.methods.find((m) => m.id === id);
  }
})(typeof window !== 'undefined' ? window : globalThis);
