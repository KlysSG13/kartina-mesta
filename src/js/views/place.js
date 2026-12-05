/* БКМ · вид «Картина места»: место M, аспекты A и подъаспекты An, граф K (2D/3D), шкала t, инспектор эпохи/аттрактора. */
(function (root) {
  'use strict';
  const BKM = (root.BKM = root.BKM || {});
  const U = BKM.U;
  const UI = BKM.UI;
  const esc = UI.esc;

  const dur = (t0, t1) => {
    const y = t1 - t0;
    if (y >= 1e6) return `${Math.round(y / 1e6)} млн лет`;
    if (y >= 1e3) return `${(y / 1e3).toFixed(y >= 1e4 ? 0 : 1).replace(/\.0$/, '')} тыс. лет`;
    return `${Math.round(y)} лет`;
  };

  const paramRow = (name, label, v, color) => `<div class="param" title="${esc(label)}"><span>${name}</span>${UI.bar(v, color)}<span class="v">${U.formatNum(v, 2)}</span></div>`;

  function paramBlock(k) {
    const c = BKM.Engine && k;
    return (
      paramRow('M', 'связь с местом', k.w.M, '#3d9bd6') +
      paramRow('t', 'точность времени', k.w.t, '#e3c04b') +
      paramRow('A', 'уверенность в аспекте', k.w.A, '#e05a5c') +
      paramRow('An', 'уверенность в подъаспекте', k.w.An, '#9b7fe0') +
      paramRow('g', 'надёжность источника', k.g, '#5fbf6f')
    );
  }

  const originLabel = (k) => (k.origin === 'base' ? 'учебная база' : k.origin === 'student' ? 'ваша работа' : 'работа ученика');

  function kCard(app, k) {
    const E = app.engine;
    const st = E.statusOf(k);
    const { c, conf, disp } = E.consensus(k);
    const asp = E.aspectOf(k);
    const path = E.anPath(k);
    const cls = st.id === 'fundamental' ? 'ok' : st.id === 'disputed' ? 'bad' : 'warn';
    // ближайшие по смыслу K (текстовая близость)
    const near = E.knowledge
      .filter((o) => o !== k)
      .map((o) => ({ o, s: E.simText[k.index][o.index] }))
      .sort((a, b) => b.s - a.s)
      .slice(0, 5);
    const histMax = Math.max(0.01, ...k.history.map((h) => h.W));
    const present = E.present();
    const infl = present.normalized[k.index];
    const maxInfl = Math.max(1e-9, ...present.ranking.map((p) => p.influence));
    const src = k.src || [];
    return `<div class="card">
      <div class="row" style="justify-content:space-between;align-items:flex-start;gap:6px">
        <h3 style="margin:0;flex:1 1 auto;min-width:0">${esc(k.title)}</h3>
        <span class="tag ${cls}">${st.label}</span>
      </div>
      <div class="row" style="margin:6px 0 4px">
        <span class="chip"><i style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${asp.color}"></i>${esc(asp.name)}</span>
        <span class="chip">${esc(path[path.length - 1])}</span>
      </div>
      <dl class="kv">
        <dt>Время t</dt><dd>${UI.span(k.t0, k.t1)}</dd>
        <dt>Подъаспект An</dt><dd style="text-align:left">${esc(path.join(' › '))}</dd>
        <dt>Источник K</dt><dd style="text-align:left">${esc(originLabel(k))} · ${esc(k.author)}</dd>
        ${k.lat != null ? `<dt>Координаты</dt><dd>${U.formatNum(k.lat, 4)}, ${U.formatNum(k.lon, 4)}</dd>` : ''}
      </dl>
      <p class="small" style="margin:8px 0">${esc(k.text)}</p>
      <div class="grid3" style="margin:8px 0">
        <div class="stat"><b>${U.formatNum(k.W, 3)}</b><span>вес W</span></div>
        <div class="stat"><b>${U.formatNum(c, 2)}</b><span>консенсус c</span></div>
        <div class="stat"><b>${U.formatNum(infl / maxInfl, 2)}</b><span>влияние на наст.</span></div>
      </div>
      <div class="col" style="gap:5px">${paramBlock(k)}</div>
      <div class="formula" style="margin-top:8px">W = √[4]{w<sub>M</sub>·w<sub>t</sub>·w<sub>A</sub>·w<sub>An</sub>} · g · c = ${U.formatNum(k.W, 3)}</div>
      <div class="small muted" style="margin-top:4px">Консенсус: подтверждений ${U.formatNum(conf, 2)}, оспариваний ${U.formatNum(disp, 2)} → c = ${U.formatNum(c, 2)}</div>
      <h4 style="margin-top:12px">Ключи записи</h4>
      <div class="small mono" style="word-break:break-all">Hash(M+t+A+An) = ${k.composite}</div>
      <div class="small mono">UUID = ${esc(k.id)}</div>
      ${src.length ? `<h4 style="margin-top:12px">Источники</h4>${src.map((s) => `<div class="small"><a href="${esc(s)}" target="_blank" rel="noopener">${esc(s.replace('https://', ''))}</a></div>`).join('')}` : ''}
      <h4 style="margin-top:12px">Связи по смыслу (косинусная близость)</h4>
      <div class="list">${near.map(({ o, s }) => `<div class="item" data-k="${esc(o.id)}"><div class="t">${esc(o.title)}</div><div class="s">${U.formatNum(s, 2)} · ${esc(E.anPath(o).slice(-1)[0])} · W ${U.formatNum(o.W, 2)}</div></div>`).join('') || '<div class="empty">Связей пока нет</div>'}</div>
      <h4 style="margin-top:12px">Экспертиза сообщества</h4>
      ${
        k.reviews.length
          ? `<div class="list">${k.reviews
              .slice(-6)
              .reverse()
              .map((r) => `<div><div class="t small">${esc(r.reviewer)} <span class="tag ${r.decision === 'confirm' ? 'ok' : 'bad'}">${r.decision === 'confirm' ? 'подтвердил(а)' : 'оспорил(а)'}</span> <span class="dim">вес ${U.formatNum(r.weight, 2)}</span></div><div class="s">${esc(r.note || '')}</div></div>`)
              .join('')}</div>`
          : '<div class="empty">Рецензий ещё нет — K не станет фундаментальным, пока сообщество его не подтвердит.</div>'
      }
      <h4 style="margin-top:12px">Динамика веса W</h4>
      <div class="history">${k.history.map((h) => `<i style="height:${Math.max(4, (100 * h.W) / histMax)}%" title="${esc(h.event)}: W=${U.formatNum(h.W, 3)}${h.delta != null ? ' (' + UI.signed(h.delta, 3) + ')' : ''}"></i>`).join('')}</div>
      <div class="small dim">${k.history.map((h) => esc(h.event)).join(' → ')}</div>
      <div class="row" style="margin-top:10px">
        <button class="btn sm" data-goto-review="${esc(k.id)}">Открыть в экспертизе</button>
        <button class="btn sm" data-center="${esc(k.id)}">К времени рождения</button>
      </div>
    </div>`;
  }

  function anCard(app, anId) {
    const E = app.engine;
    const an = E.anById.get(anId);
    if (!an) return '';
    const ks = E.knowledge.filter((k) => k.an === anId).sort((a, b) => b.W - a.W);
    return `<div class="card">
      <h3 style="margin:0">Подъаспект An</h3>
      <div class="small muted">${esc(an.path.join(' › '))}</div>
      <div class="small" style="margin-top:6px">Профиль ячейки задан семантикой (векторным описанием) — отношения An ↔ K вероятностные, без жёстких границ.</div>
      <h4 style="margin-top:10px">Факты K в ячейке · ${ks.length}</h4>
      <div class="list">${ks.map((k) => `<div class="item" data-k="${esc(k.id)}"><div class="t">${esc(k.title)}</div><div class="s">${UI.span(k.t0, k.t1)} · W ${U.formatNum(k.W, 2)} · ${esc(E.statusOf(k).label)}</div></div>`).join('') || '<div class="empty">В ячейке пока нет фактов</div>'}</div>
      <div class="row" style="margin-top:10px"><button class="btn sm" data-an-clear="1">Снять фильтр</button></div>
    </div>`;
  }

  function epochCard(app, e) {
    const E = app.engine;
    const seg = E.segments[e];
    const attr = E.attractor(e);
    const ws = E.wSegmentOf(e);
    const core = attr.core.map((id) => E.kById(id)).filter(Boolean);
    const met = (v, l) => `<div class="stat"><b>${U.formatNum(v, 2)}</b><span>${l}</span></div>`;
    let transition = '';
    if (e < E.segments.length - 1) {
      const tr = E.transition(e);
      const maxU = Math.max(1e-9, ...tr.byAn.map((b) => Math.abs(b.u)));
      transition = `<div class="card">
        <h4 style="margin-top:0">Переход M: ${esc(seg.name)} → ${esc(E.segments[e + 1].name)}</h4>
        <div class="grid3" style="margin-bottom:6px">
          ${met(tr.Y, 'изменение состояния Y')}
          ${met(tr.Yrel, 'относительное Y')}
          ${met(tr.sumU, 'Σ коэффициентов u')}
        </div>
        <div class="small muted" style="margin-bottom:4px">Коэффициенты влияния связок «A, An + K» на смену состояния места (положительные — усиливают переход, отрицательные — тормозят):</div>
        <div class="list">${tr.byAn
          .slice(0, 7)
          .map((b) => `<div><div class="t small">${esc(b.an)} <span class="dim">· ${b.items.length} K</span></div><div style="display:grid;grid-template-columns:56px 1fr;gap:8px;align-items:center;margin-top:2px"><span class="mono small" style="color:${b.u >= 0 ? 'var(--ok)' : 'var(--bad)'}">u = ${UI.signed(b.u, 3)}</span>${UI.signedBar(b.u, maxU)}</div></div>`)
          .join('')}</div>
        <div class="note">Y = ‖S₁ − S₀‖, где S — вектор состояния эпохи (сумма векторов K с весами принадлежности и W). u<sub>k</sub> = δ<sub>k</sub>·W<sub>k</sub>·⟨v<sub>k</sub>, ΔS⟩ / Y²; сумма u по всем связкам равна 1.</div>
      </div>`;
    }
    return `<div class="card">
      <div class="row" style="justify-content:space-between;align-items:baseline">
        <h3 style="margin:0">${esc(seg.name)}</h3>
        <span class="tag">${e + 1} / ${E.segments.length}</span>
      </div>
      <div class="small muted">${UI.span(seg.t0, seg.t1)} · длительность ${dur(seg.t0, seg.t1)} · ширина на шкале ${UI.pct(seg.x1 - seg.x0, 1)}</div>
      <div class="grid3" style="margin-top:8px">
        <div class="stat"><b>${seg.births}</b><span>рождений K</span></div>
        <div class="stat"><b>${seg.members.length}</b><span>живых K</span></div>
        <div class="stat"><b>${U.formatNum(seg.events, 1)}</b><span>событий (плотность)</span></div>
      </div>
      <h4 style="margin-top:12px">Отрезки по близости весов W</h4>
      <div class="small muted">Факты группируются по весу (полосы шириной 0,2); каждая группа занимает на шкале t отрезок от рождения своего первого факта до конца последнего. Выделенный отрезок состояния — полоса, где лежит ядро аттрактора (${ws.coreInBand} из ${ws.coreSize} узлов ядра).</div>
      <div class="list" style="margin-top:4px">${ws.lanes
        .map((ln) => `<div class="item" style="${ws.current && ws.current.b === ln.b ? 'color:#fff' : ''}"><div class="t small">W ${ln.lo.toFixed(1)}–${ln.hi.toFixed(1)} <span class="dim">· ${ln.ks.length} K · средний W ${U.formatNum(ln.meanW, 2)}</span>${ws.current && ws.current.b === ln.b ? ' <span class="tag warn">выделенный</span>' : ''}</div><div class="s">${UI.span(ln.t0, ln.t1)} · ${UI.pct(ln.xb - ln.xa, 1)} ширины шкалы${ln.runs.length > 1 ? ` · отдельных частей: ${ln.runs.length}` : ''}</div></div>`)
        .join('')}</div>
      <h4 style="margin-top:12px">Устойчивый аттрактор эпохи</h4>
      <div class="small muted">Кластер K с наибольшей долей PageRank, плотностью внутренних связей и коэффициентом кластеризации:</div>
      <div class="list" style="margin-top:4px">${core.map((k) => `<div class="item" data-k="${esc(k.id)}"><div class="t">${esc(k.title)}</div><div class="s">${esc(E.anPath(k).slice(-1)[0])} · W ${U.formatNum(k.W, 2)}</div></div>`).join('')}</div>
      <div class="grid3" style="margin-top:8px">
        ${met(attr.score, 'счёт аттрактора')}
        ${met(attr.community.length, 'узлов в кластере')}
        ${met(attr.density, 'плотность связей')}
        ${met(attr.clustering, 'кластеризация')}
        ${met(attr.pagerankShare, 'доля PageRank')}
        ${met(attr.persistence, 'устойчивость 1 − p(out)')}
        ${met(attr.stability, 'стабильность (шум ±15%)')}
      </div>
      <div class="note">PageRank — стационарное распределение цепи Маркова: блуждание по рёбрам K–K с возвратом к фактам, живущим в эпоху. Устойчивость = 1 − вероятность выйти из кластера; стабильность = пересечение Жаккара с кластером, найденным на графе с зашумлёнными весами рёбер.</div>
    </div>${transition}`;
  }

  function presentCard(app) {
    const E = app.engine;
    const P = E.present();
    const maxP = Math.max(1e-9, ...P.presentNodes.map((p) => p.influence), 1e-9);
    const maxR = Math.max(1e-9, ...P.ranking.map((p) => p.influence), 1e-9);
    return `<div class="card">
      <h4 style="margin-top:0">Аттрактор относительно настоящего</h4>
      <div class="small muted">Обратный ход времени: рёбра ведут от поздних K к ранним, блуждание стартует из фактов, живых в настоящем (t ≥ ${E.data.NOW - 2}). Доля стационарного распределения = влияние прошлого факта на нынешнее состояние места.</div>
      <h4 style="margin-top:8px">Живые в настоящем</h4>
      <div class="list">${P.presentNodes
        .slice(0, 6)
        .map((p) => `<div class="item" data-k="${esc(p.k.id)}"><div class="t">${esc(p.k.title)}</div><div style="display:grid;grid-template-columns:56px 1fr;gap:8px;align-items:center"><span class="mono small">${U.formatNum(p.influence, 3)}</span>${UI.bar(p.influence / maxP, '#79c0ff')}</div></div>`)
        .join('')}</div>
      <h4 style="margin-top:10px">Прошлое, влияющее на настоящее</h4>
      <div class="list">${P.ranking
        .slice(0, 8)
        .map((p) => `<div class="item" data-k="${esc(p.k.id)}"><div class="t">${esc(p.k.title)}</div><div style="display:grid;grid-template-columns:56px 1fr;gap:8px;align-items:center"><span class="mono small">${U.formatNum(p.influence, 3)}</span>${UI.bar(p.influence / maxR, '#b78ab6')}</div></div>`)
        .join('')}</div>
      <div class="note">Вместе с исследованиями E это отношение даёт ценность работы ученика q (см. вкладку «Исследование»).</div>
    </div>`;
  }

  UI.views.place = {
    mount(root, app) {
      this.app = app;
      root.innerHTML = `<div class="place">
        <aside class="panel scroll" id="pl-left"></aside>
        <div class="center">
          <div class="graphbox" id="pl-graph">
            <div class="graph-tools">
              <div class="seg"><button data-mode="2d" class="active">2D</button><button data-mode="3d">3D</button></div>
              <button class="btn sm" data-present="1">Настоящее</button>
              <button class="btn sm" data-clear="1">Сброс фильтров</button>
              <button class="btn sm" data-home="1" id="pl-home">Камера</button>
            </div>
            <canvas class="c2d"></canvas>
            <canvas class="c3d hidden"></canvas>
            <div class="tooltip"></div>
            <div class="graph-hint" id="pl-hint"></div>
          </div>
          <div class="timeline" id="pl-tl"><canvas></canvas><div class="tl-legend"></div></div>
        </div>
        <aside class="panel scroll inspector" id="pl-right"></aside>
      </div>`;
      this.root = root;
      this.left = root.querySelector('#pl-left');
      this.right = root.querySelector('#pl-right');
      this.graph = new BKM.GraphView(root.querySelector('#pl-graph'), app);
      this.tl = new BKM.Timeline(root.querySelector('#pl-tl'), app);
      this.n = app.engine.knowledge.length;
      this.onLeft = (ev) => {
        const a = ev.target.closest('[data-aspect]');
        const an = ev.target.closest('[data-an]');
        const all = ev.target.closest('[data-all]');
        if (all) app.store.set({ aspectFilter: null, anFilter: null, panel: 'epoch' });
        else if (a) app.store.set((s) => ({ aspectFilter: s.aspectFilter === a.dataset.aspect ? null : a.dataset.aspect, anFilter: null, panel: 'epoch' }));
        else if (an) app.store.set((s) => ({ anFilter: s.anFilter === an.dataset.an ? null : an.dataset.an, panel: s.anFilter === an.dataset.an ? 'epoch' : 'an' }));
      };
      this.onRight = (ev) => {
        const kEl = ev.target.closest('[data-k]');
        if (kEl) {
          const k = app.engine.kById(kEl.dataset.k);
          if (k) app.store.set({ selected: k.id, panel: 'k', cursor: (k.xa + k.xb) / 2, epoch: null });
          return;
        }
        const rv = ev.target.closest('[data-goto-review]');
        if (rv) {
          app.store.set({ selected: rv.dataset.gotoReview, panel: 'k' });
          app.setTab('review');
          return;
        }
        const go = ev.target.closest('[data-center]');
        if (go) {
          const k = app.engine.kById(go.dataset.center);
          if (k) app.store.set({ cursor: (k.xa + k.xb) / 2, epoch: null });
          return;
        }
        if (ev.target.closest('[data-an-clear]')) app.store.set({ anFilter: null, panel: 'epoch' });
      };
      this.onTools = (ev) => {
        const m = ev.target.closest('[data-mode]');
        if (m) {
          app.store.set({ mode3d: m.dataset.mode === '3d' });
          if (m.dataset.mode === '3d' && !this.graph.gl) UI.toast('WebGL недоступен — показана проекция 3D на Canvas 2D');
          return;
        }
        if (ev.target.closest('[data-present]')) return app.store.set((s) => ({ showPresent: !s.showPresent, panel: s.showPresent ? (s.selected ? 'k' : 'epoch') : 'present' }));
        if (ev.target.closest('[data-clear]')) return app.store.set({ aspectFilter: null, anFilter: null, selected: null, panel: 'epoch' });
        if (ev.target.closest('[data-home]')) {
          this.graph.yaw = 0.55;
          this.graph.pitch = 0.25;
          this.graph.dist = 3.4;
          return app.store.set({ mode3d: false, cursor: 0.47, epoch: null });
        }
      };
      this.left.addEventListener('click', this.onLeft);
      this.right.addEventListener('click', this.onRight);
      root.querySelector('.graph-tools').addEventListener('click', this.onTools);
      this.unsub = app.store.subscribe(() => this.schedule());
      this.update();
    },

    /** Панели перерисовываются не чаще одного раза за кадр (курсор шкалы двигается непрерывно). */
    schedule() {
      if (this.raf) return;
      this.raf = requestAnimationFrame(() => {
        this.raf = 0;
        this.update();
      });
    },

    update() {
      const app = this.app;
      const E = app.engine;
      const s = app.store.get();
      if (this.n !== E.knowledge.length) {
        this.n = E.knowledge.length;
        this.graph.layout();
      }
      // левая панель: место + дерево A → An
      const D = E.data;
      const counts = {};
      const anCounts = {};
      E.knowledge.forEach((k) => {
        counts[k.aspect] = (counts[k.aspect] || 0) + 1;
        anCounts[k.an] = (anCounts[k.an] || 0) + 1;
      });
      let left = `<div class="card">
        <div class="row" style="justify-content:space-between;align-items:baseline"><b>${esc(D.place.name)}</b><span class="tag">Место M</span></div>
        <p class="small muted" style="margin:6px 0">${esc(D.place.description)}</p>
        <dl class="kv">
          <dt>Рождение места</dt><dd style="text-align:left">${esc(D.place.birthLabel)}</dd>
          <dt>Координаты</dt><dd>${U.formatNum(D.place.lat, 4)}°, ${U.formatNum(D.place.lon, 4)}°</dd>
          <dt>Фактов K</dt><dd>${E.knowledge.length}</dd>
          <dt>Эпох на шкале</dt><dd>${E.segments.length}</dd>
        </dl>
        <div class="small" style="margin-top:6px"><a href="${esc(D.place.src)}" target="_blank" rel="noopener">Источник о месте</a></div>
      </div>
      <h4>Аспекты A → подъаспекты An</h4>
      <div class="aspect ${s.aspectFilter == null ? 'active' : ''}" data-all="1"><span>Все аспекты</span><span class="n">${E.knowledge.length}</span></div>`;
      D.aspects.forEach((a) => {
        left += `<div class="aspect ${s.aspectFilter === a.id ? 'active' : ''}" data-aspect="${a.id}" title="${esc(a.desc)}"><i class="dot" style="background:${a.color}"></i><span>${esc(a.name)}</span><span class="n">${counts[a.id] || 0}</span></div>`;
        if (s.aspectFilter === a.id) {
          const list = D.ans.filter((an) => an.path[0] === a.name);
          left += `<div class="ans">${list.map((an) => `<div class="an ${s.anFilter === an.id ? 'active' : ''}" data-an="${an.id}"><span>${esc(an.path.slice(1).join(' › '))}</span><span class="n">${anCounts[an.id] || 0}</span></div>`).join('')}</div>`;
        }
      });
      this.left.innerHTML = left;
      // правая панель
      const e = s.epoch == null ? E.epochAt(s.cursor) : s.epoch;
      let right = '';
      const k = s.selected ? E.kById(s.selected) : null;
      if (k && (s.panel === 'k' || s.panel === 'present')) right += kCard(app, k);
      if (s.anFilter && s.panel === 'an') right += anCard(app, s.anFilter);
      if (s.panel === 'present') right += presentCard(app);
      else right += epochCard(app, e);
      this.right.innerHTML = right;
      // инструменты
      const box = this.root;
      box.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('active', (b.dataset.mode === '3d') === !!s.mode3d));
      const pb = box.querySelector('[data-present]');
      pb.classList.toggle('primary', !!s.showPresent);
      const stCount = {};
      E.knowledge.forEach((x) => {
        const id = E.statusOf(x).id;
        stCount[id] = (stCount[id] || 0) + 1;
      });
      box.querySelector('#pl-hint').innerHTML = `Перетаскивайте курсор на шкале — граф перестраивается, аттракторы сменяются. · фундаментальные: <b style="color:#5fbf6f">${stCount.fundamental || 0}</b> · проверяются: <b style="color:#e3c04b">${(stCount.checking || 0) + (stCount.new || 0)}</b> · оспорены: <b style="color:#e05a5c">${stCount.disputed || 0}</b> · белая сердцевина = работа ученика${!this.graph.gl ? ' · WebGL недоступен: 3D показано проекцией на Canvas 2D' : ''}`;
    },

    unmount() {
      this.unsub();
      if (this.raf) cancelAnimationFrame(this.raf);
      this.graph.destroy();
      this.tl.destroy();
      this.left.removeEventListener('click', this.onLeft);
      this.right.removeEventListener('click', this.onRight);
    },
  };
})(typeof window !== 'undefined' ? window : globalThis);
