/* БКМ · вид «Исследование»: загрузка E (текст / карта / набор данных), предложение ассистента,
 * тренажёр разложения на M, t, A, An, K (согласен / исправить / оспорить), обучение системы, ценность q. */
(function (root) {
  'use strict';
  const BKM = (root.BKM = root.BKM || {});
  const U = BKM.U;
  const UI = BKM.UI;
  const esc = UI.esc;
  const C0 = BKM.CONST.C0;

  // ------------------------------------------------------------------ разбор входных файлов
  function detectKind(text) {
    const t = String(text).trim();
    if (/^[\[{]/.test(t)) return 'json';
    const first = t.split(/\n/)[0] || '';
    if (/^\s*[-−]?\d+\s*[;\t,]/.test(first)) return 'csv';
    if ([/год/i, /year/i, /дата/i, /date/i].some((r) => r.test(first)) && /;|\t/.test(first)) return 'csv';
    return 'text';
  }

  function parseYearCell(v) {
    if (v == null || v === '') return null;
    let s = String(v).trim().replace(/−/g, '-').replace(/\s+/g, ' ');
    const m = s.match(/^(-?\d{1,7})/);
    if (!m) return null;
    let y = parseInt(m[1], 10);
    if (/до\s*н\.?\s*э/i.test(s) && y > 0) y = -y;
    return y;
  }

  function parseCSV(text) {
    const lines = String(text).split(/\r?\n/).filter((l) => l.trim().length);
    if (!lines.length) return null;
    const counts = [';', '\t', ',', '|'].map((d) => lines[0].split(d).length - 1);
    const delim = [';', '\t', ',', '|'][counts.indexOf(Math.max(...counts))];
    const rows = lines.map((l) => l.split(delim).map((c) => c.trim().replace(/^"|"$/g, '')));
    const head = rows[0].map((h) => h.toLowerCase());
    const col = (re) => head.findIndex((h) => re.test(h));
    const ci = { year: col(/год|year|^t0$|дата|date/), title: col(/назван|событ|title|^name$|name/), desc: col(/описан|desc|текст|text|note|примечан|коммент/), lat: col(/lat|шир/), lon: col(/lon|lng|долг/), t1: col(/^t1$|конец|end/) };
    const hasHeader = ci.year >= 0 || ci.title >= 0;
    const body = hasHeader ? rows.slice(1) : rows;
    const items = [];
    body.forEach((r, i) => {
      if (!r.length) return;
      const title = ci.title >= 0 ? r[ci.title] : hasHeader ? `Запись ${i + 1}` : r[1] || r[0];
      const desc = ci.desc >= 0 ? r[ci.desc] : '';
      const year = ci.year >= 0 ? parseYearCell(r[ci.year]) : parseYearCell(r[0]);
      const y1 = ci.t1 >= 0 ? parseYearCell(r[ci.t1]) : null;
      items.push({
        label: `${title} · ${year == null ? 'без даты' : U.formatYear(year)}`,
        meta: { title, t0: year, t1: y1, tConf: 0.9, tags: [title].filter(Boolean), g: 0.6, lat: ci.lat >= 0 ? parseFloat(r[ci.lat]) : undefined, lon: ci.lon >= 0 ? parseFloat(r[ci.lon]) : undefined },
        text: `${title}. ${desc}`.trim(),
      });
    });
    return { items, delim };
  }

  function parseJson(text) {
    let obj;
    try {
      obj = JSON.parse(text);
    } catch (e) {
      return { error: 'JSON не читается: ' + e.message };
    }
    const items = [];
    const feats = obj && obj.type === 'FeatureCollection' && Array.isArray(obj.features) ? obj.features : null;
    if (feats) {
      feats.forEach((f, i) => {
        const p = f.properties || {};
        const g = f.geometry || {};
        const name = p.name || p.title || p.название || `Точка ${i + 1}`;
        const note = p.note || p.description || p.desc || p.описание || '';
        const year = p.year != null ? p.year : p.t0 != null ? p.t0 : p.год != null ? p.год : p.date != null ? p.date : null;
        const c = Array.isArray(g.coordinates) ? g.coordinates : [];
        items.push({
          label: `${name} · ${year != null ? U.formatYear(parseYearCell(year)) : 'без даты'}`,
          meta: { title: String(name), t0: parseYearCell(year), tConf: 0.9, placeHit: true, tags: [String(name)], g: 0.6, lat: c[1], lon: c[0] },
          text: `${name}. ${note}`.trim(),
        });
      });
      return { items, kind: 'geojson' };
    }
    const arr = Array.isArray(obj) ? obj : [obj];
    arr.forEach((o, i) => {
      if (o && typeof o === 'object') {
        const title = o.title || o.name || o.название || `Запись ${i + 1}`;
        const desc = o.text || o.description || o.desc || o.описание || '';
        const year = o.year != null ? o.year : o.t0 != null ? o.t0 : o.год;
        items.push({ label: `${title} · ${year != null ? U.formatYear(parseYearCell(year)) : 'без даты'}`, meta: { title: String(title), t0: parseYearCell(year), t1: o.t1 != null ? parseYearCell(o.t1) : undefined, tConf: 0.9, tags: [String(title)], g: 0.6 }, text: `${title}. ${desc}`.trim() });
      } else items.push({ label: `Запись ${i + 1}`, meta: {}, text: String(o) });
    });
    return { items, kind: 'json' };
  }

  function toItems(text) {
    const kind = detectKind(text);
    if (kind === 'json') return parseJson(text);
    if (kind === 'csv') {
      const r = parseCSV(text);
      if (r && r.items.length) return { items: r.items, kind: 'csv' };
    }
    return { items: [{ label: 'Текст исследования', meta: {}, text: String(text) }], kind: 'text' };
  }

  // ------------------------------------------------------------------ черновик тренажёра
  function draftFrom(p) {
    return {
      title: p.title,
      text: p.statement,
      t0: p.t.t0,
      t1: p.t.t1,
      aspect: p.A.aspectId,
      an: p.An.anId,
      w: { ...p.w },
      g: p.g == null ? 0.5 : p.g,
      tags: p.tags.slice(),
      lat: p.lat,
      lon: p.lon,
    };
  }

  const kindLabel = { text: 'текст', csv: 'таблица (CSV)', geojson: 'карта (GeoJSON)', json: 'JSON' };

  UI.views.research = {
    mount(root, app) {
      this.app = app;
      this.root = root;
      root.innerHTML = `<div class="two">
        <div class="col">
          <div class="panel" id="rs-input">
            <h3>Исследование E</h3>
            <p class="small muted" style="margin-bottom:8px">Загрузите текст, карту (GeoJSON) или набор данных (CSV/JSON) — ассистент предложит разложение работы на Место M, время t, Аспект A, подъаспект An и Факт K. Решение всегда за вами.</p>
            <div class="row" id="rs-samples" style="margin-bottom:8px"></div>
            <label class="field" style="margin-bottom:8px">Файл .txt / .csv / .json / .geojson<input type="file" id="rs-file" accept=".txt,.csv,.json,.geojson,text/plain,application/json,text/csv"></label>
            <textarea id="rs-text" placeholder="Вставьте текст исследования, таблицу или GeoJSON…" style="min-height:170px"></textarea>
            <div class="row" style="margin-top:8px">
              <button class="btn primary" data-act="parse">Разобрать исследование</button>
              <button class="btn" data-act="clear">Очистить</button>
              <span class="small muted" id="rs-kind"></span>
            </div>
          </div>
          <div id="rs-items"></div>
          <div id="rs-proposal"></div>
          <div id="rs-trainer"></div>
        </div>
        <div class="col">
          <div id="rs-q"></div>
          <div class="panel" id="rs-mine"></div>
          <div class="panel" id="rs-learn"></div>
        </div>
      </div>`;
      this.el = {
        input: root.querySelector('#rs-input'),
        items: root.querySelector('#rs-items'),
        proposal: root.querySelector('#rs-proposal'),
        trainer: root.querySelector('#rs-trainer'),
        q: root.querySelector('#rs-q'),
        mine: root.querySelector('#rs-mine'),
        learn: root.querySelector('#rs-learn'),
        text: root.querySelector('#rs-text'),
        kind: root.querySelector('#rs-kind'),
        samples: root.querySelector('#rs-samples'),
        file: root.querySelector('#rs-file'),
      };
      this.el.samples.innerHTML = `<span class="small muted">Образцы:</span>` + BKM.DATA.samples.map((s) => `<button class="btn sm" data-sample="${s.id}">${esc(s.label)}</button>`).join('');
      this.onRoot = (ev) => {
        const act = ev.target.closest('[data-act]');
        if (act) {
          const a = act.dataset.act;
          if (a === 'parse') this.parse();
          else if (a === 'clear') this.clear();
          else if (a === 'agree') this.agree();
          else if (a === 'edit') this.edit('edit');
          else if (a === 'dispute') this.edit('dispute');
          else if (a === 'save') this.saveDraft();
          else if (a === 'reset') this.resetDraft();
          else if (a === 'cancel') this.cancelEdit();
          else if (a === 'addall') this.addAll();
          else if (a === 'show') {
            const r = app.store.get().research;
            if (r.qResult) app.store.set({ selected: r.qResult.kId, panel: 'k', epoch: null });
            app.setTab('place');
          } else if (a === 'epoch') {
            const d = app.store.get().research.draft;
            if (!d) return;
            const seg = app.engine.segments[+act.dataset.epoch];
            d.t0 = seg.t0;
            d.t1 = seg.t1;
            this.renderTrainer();
          } else if (a === 'alt') {
            const p = this.activeProposal();
            const an = app.engine.anById.get(act.dataset.alt);
            if (!p || !an) return;
            const d = app.store.get().research.draft || draftFrom(p);
            d.an = an.id;
            d.aspect = (app.engine.data.aspects.find((x) => x.name === an.path[0]) || {}).id || d.aspect;
            this.setResearch({ draft: d, mode: 'edit' });
          }
          return;
        }
        const smp = ev.target.closest('[data-sample]');
        if (smp) return this.loadSample(smp.dataset.sample);
        const it = ev.target.closest('[data-item]');
        if (it) {
          app.store.set((s) => ({ research: { ...s.research, active: +it.dataset.item, draft: null, mode: 'confirm' } }));
          return;
        }
        const k = ev.target.closest('[data-k]');
        if (k) {
          const kk = app.engine.kById(k.dataset.k);
          if (kk) {
            app.store.set({ selected: kk.id, panel: 'k', cursor: (kk.xa + kk.xb) / 2, epoch: null });
            app.setTab('place');
          }
          return;
        }
      };
      root.addEventListener('click', this.onRoot);
      this.el.file.addEventListener('change', () => {
        const f = this.el.file.files[0];
        if (!f) return;
        UI.readText(f)
          .then((t) => {
            this.el.text.value = t;
            this.parse(f.name);
          })
          .catch(() => UI.toast('Не удалось прочитать файл'));
      });
      this.unsub = app.store.subscribe(() => this.update());
      const r = app.store.get().research;
      this.el.text.value = r.input || '';
      this.update();
    },

    unmount() {
      this.unsub();
      this.root.removeEventListener('click', this.onRoot);
    },

    setResearch(patch) {
      this.app.store.set((s) => ({ research: Object.assign({}, s.research, typeof patch === 'function' ? patch(s.research) : patch) }));
    },

    clear() {
      this.el.text.value = '';
      this.el.kind.textContent = '';
      this.setResearch({ input: '', items: [], proposals: [], active: 0, draft: null, mode: 'confirm' });
    },

    loadSample(id) {
      const s = BKM.DATA.samples.find((x) => x.id === id);
      if (!s) return;
      const raw = s.geojson ? JSON.stringify(s.geojson, null, 1) : s.text;
      this.el.text.value = raw;
      this.parse(s.filename);
    },

    parse(fileName) {
      const text = this.el.text.value;
      if (!text.trim()) return UI.toast('Сначала вставьте текст исследования или выберите образец');
      const r = toItems(text);
      if (r.error) return UI.toast(r.error);
      const proposals = r.items.map((it) => this.app.engine.propose(it.text, it.meta));
      this.el.kind.textContent = `Распознано: ${kindLabel[r.kind] || r.kind} · записей: ${r.items.length}${fileName ? ' · ' + fileName : ''}`;
      this.setResearch({ input: text, items: r.items, kind: r.kind, proposals, active: 0, draft: null, mode: 'confirm' });
    },

    activeProposal() {
      const r = this.app.store.get().research;
      return r.proposals[r.active] || null;
    },

    // ------------------------------------------------------------------ решение ученика
    agree() {
      const p = this.activeProposal();
      if (!p) return;
      if (p.t.t0 == null) return UI.toast('В тексте не найдено время t — исправьте разложение в тренажёре');
      if (p.duplicateOf) {
        const go = confirm(`Это уже известно: «${p.duplicateOf.title}» (близость ${U.formatNum(p.duplicateOf.sim, 2)}). Всё равно добавить новый K?`);
        if (!go) return;
      }
      const d = draftFrom(p);
      this.commit(d, p, 'agree');
    },

    edit(mode) {
      const p = this.activeProposal();
      if (!p) return;
      const app = this.app;
      if (mode === 'dispute') {
        // ученик оспаривает предложение: система учится на отрицательном примере
        app.engine.learn(p.An.anId, p.text, p.tags, -1);
        this.logLearn(-1, p.An.anId, p.title);
      }
      this.setResearch({ draft: draftFrom(p), mode });
    },

    cancelEdit() {
      this.setResearch({ draft: null, mode: 'confirm' });
    },

    resetDraft() {
      const p = this.activeProposal();
      if (p) this.setResearch({ draft: draftFrom(p) });
    },

    saveDraft() {
      const p = this.activeProposal();
      const d = this.app.store.get().research.draft;
      if (!p || !d) return;
      if (!d.title || !d.title.trim()) return UI.toast('Укажите название факта K');
      if (d.t0 == null || Number.isNaN(d.t0)) return UI.toast('Укажите время t: без него факт не встанет на шкалу');
      if (d.t1 == null || Number.isNaN(d.t1)) d.t1 = d.t0;
      if (d.t1 < d.t0) [d.t0, d.t1] = [d.t1, d.t0];
      this.commit({ ...d }, p, this.app.store.get().research.mode);
    },

    logLearn(sign, anId, title) {
      const app = this.app;
      const an = app.engine.anById.get(anId);
      this.setResearch((r) => ({ learned: [{ sign, an: an ? an.path.join(' › ') : anId, title, at: Date.now() }, ...r.learned].slice(0, 12) }));
    },

    /** Добавить K в Картины места, дообучить профили An и оценить ценность q. */
    commit(d, p, how) {
      const app = this.app;
      const E = app.engine;
      const rec = { title: d.title.trim(), text: d.text, tags: d.tags, aspect: d.aspect, an: d.an, t0: d.t0, t1: d.t1, w: { ...d.w }, g: d.g, src: [], origin: 'student', author: 'вы', lat: d.lat, lon: d.lon };
      const k = E.addKnowledge(rec);
      if (how === 'agree') {
        E.learn(p.An.anId, p.text, p.tags, 1);
        this.logLearn(1, p.An.anId, k.title);
      } else {
        // при оспаривании отрицательный пример уже добавлен; при исправлении — отучаемся от исходного An, если он изменился
        if (how === 'edit' && d.an !== p.An.anId) {
          E.learn(p.An.anId, p.text, p.tags, -1);
          this.logLearn(-1, p.An.anId, k.title);
        }
        E.learn(d.an, d.title + '. ' + d.text, d.tags, 1);
        this.logLearn(1, d.an, k.title);
      }
      const result = E.evaluateResearch([k.id]);
      this.setResearch({ qResult: { kId: k.id, title: k.title, result }, draft: null, mode: 'confirm' });
      app.store.set({ selected: k.id, panel: 'k', cursor: k.xa, epoch: null });
      UI.toast(`Факт «${k.title}» добавлен: W = ${U.formatNum(k.W, 3)}, q = ${U.formatNum(result ? result.q : 0, 2)}`);
    },

    addAll() {
      const r = this.app.store.get().research;
      const E = this.app.engine;
      const ids = [];
      r.proposals.forEach((p, i) => {
        if (p.t.t0 == null || p.duplicateOf) return;
        const d = draftFrom(p);
        const k = E.addKnowledge({ title: d.title, text: d.text, tags: d.tags, aspect: d.aspect, an: d.an, t0: d.t0, t1: d.t1, w: { ...d.w }, g: d.g, origin: 'student', author: 'вы', lat: d.lat, lon: d.lon });
        E.learn(p.An.anId, p.text, p.tags, 1);
        this.logLearn(1, p.An.anId, k.title);
        ids.push(k.id);
      });
      if (!ids.length) return UI.toast('В наборе нет записей с датой');
      const result = E.evaluateResearch(ids);
      this.setResearch({ qResult: { kId: ids[0], title: `Набор из ${ids.length} фактов`, result, ids } });
      UI.toast(`Добавлено фактов: ${ids.length}, q = ${U.formatNum(result ? result.q : 0, 2)}`);
    },

    // ------------------------------------------------------------------ отрисовка
    update() {
      this.renderItems();
      this.renderProposal();
      this.renderQ();
      this.renderMine();
      this.renderLearn();
      const r = this.app.store.get().research;
      if (r.draft && r.draft !== this.draftRef) {
        this.draftRef = r.draft;
        this.renderTrainer();
      } else if (!r.draft && this.trainerShown) {
        this.el.trainer.innerHTML = '';
        this.trainerShown = false;
        this.draftRef = null;
      }
    },

    renderItems() {
      const r = this.app.store.get().research;
      if (!r.items || r.items.length <= 1) {
        this.el.items.innerHTML = '';
        return;
      }
      this.el.items.innerHTML = `<div class="panel"><div class="row" style="justify-content:space-between;margin-bottom:6px"><b class="small">Записи набора · ${r.items.length}</b><button class="btn sm primary" data-act="addall">Добавить все с датой</button></div><div class="list">${r.items
        .map((it, i) => {
          const p = r.proposals[i];
          return `<div class="item" data-item="${i}" style="${i === r.active ? 'color:#fff' : ''}"><div class="t">${esc(it.label)}</div><div class="s">${p ? `${esc(p.An.path.join(' › '))} · An ${U.formatNum(p.An.confidence, 2)}` : ''}</div></div>`;
        })
        .join('')}</div></div>`;
    },

    renderProposal() {
      const app = this.app;
      const E = app.engine;
      const r = app.store.get().research;
      const p = this.activeProposal();
      if (!p) {
        this.el.proposal.innerHTML = `<div class="card"><div class="empty">Выберите образец или вставьте свой текст и нажмите «Разобрать исследование».</div></div>`;
        return;
      }
      const seg = p.t.t0 != null ? E.segmentOf(p.t.t0) : null;
      const conf = (l, v, c) => `<span class="chip">${l} <b class="mono" style="color:${c}">${U.formatNum(v, 2)}</b></span>`;
      const alts = p.An.alternatives.slice(1);
      this.el.proposal.innerHTML = `<div class="card proposal">
        <h4 style="margin-top:0">Предложение ассистента</h4>
        <div class="say">Похоже, твоё исследование относится к Аспекту <b>«${esc(p.A.name)}»</b> (An: <b>«${esc(p.An.path.slice(-1)[0])}»</b>), влияет на Место <b>«${esc(p.M.place.name)}»</b> и создаёт Факт <b>«${esc(p.K.title.length > 70 ? p.K.title.slice(0, 67) + '…' : p.K.title)}»</b>. ${
          seg ? `Вес во времени t: <b>${U.formatNum(p.w.t, 2)}</b> — ${esc(seg.name)} (${UI.span(p.t.t0, p.t.t1)}).` : '<b>Время t не распознано</b> — укажите его в тренажёре.'
        } Согласен?</div>
        <div class="row" style="margin:8px 0 4px">
          ${conf('M', p.M.confidence, '#3d9bd6')}${conf('t', p.w.t, '#e3c04b')}${conf('A', p.w.A, '#e05a5c')}${conf('An', p.w.An, '#9b7fe0')}${conf('g', p.g, '#5fbf6f')}
        </div>
        ${
          p.t.yearsFound.length
            ? `<div class="small muted">Найденные даты: ${p.t.yearsFound
                .slice(0, 6)
                .map((y) => `${U.formatYear(y.a)}${y.range ? '–' + U.formatYear(y.b) : ''}${y.century ? ' (век)' : ''}`)
                .join(', ')}${p.t.fromTitle ? ' · дата из заголовка' : ''}</div>`
            : ''
        }
        ${
          alts.length
            ? `<div class="small" style="margin-top:6px">Другие вероятные подъаспекты: ${alts.map((a) => `<button class="btn sm" data-act="alt" data-alt="${esc(a.an.id)}">${esc(a.an.path.slice(-1)[0])} <span class="dim mono">${U.formatNum(a.score, 2)}</span></button>`).join(' ')}</div>`
            : ''
        }
        ${
          p.links.length
            ? `<div class="small" style="margin-top:6px">Опирается на уже известное: ${p.links.slice(0, 4).map((l) => `<span class="chip" data-k="${esc(l.id)}" style="cursor:pointer">${esc(l.title.length > 38 ? l.title.slice(0, 36) + '…' : l.title)} <span class="dim mono">${U.formatNum(l.sim, 2)}</span></span>`).join(' ')}</div>`
            : ''
        }
        <div class="small muted" style="margin-top:6px">Новизна: ${UI.pct(p.novelty)}${p.duplicateOf ? ` · <span style="color:var(--warn)">похоже, это уже известно: «${esc(p.duplicateOf.title)}»</span>` : ''}</div>
        <div class="row" style="margin-top:10px">
          <button class="btn good" data-act="agree" ${p.t.t0 == null ? 'disabled' : ''}>Согласен</button>
          <button class="btn" data-act="edit">Исправить</button>
          <button class="btn bad" data-act="dispute">Оспорить</button>
        </div>
      </div>`;
    },

    renderTrainer() {
      const app = this.app;
      const E = app.engine;
      const D = E.data;
      const r = app.store.get().research;
      const d = r.draft;
      if (!d) return;
      this.trainerShown = true;
      const anOptions = D.ans.filter((an) => an.path[0] === (E.aspectById.get(d.aspect) || D.aspects[0]).name)
        .map((an) => `<option value="${an.id}" ${an.id === d.an ? 'selected' : ''}>${esc(an.path.slice(1).join(' › '))}</option>`)
        .join('');
      const slider = (id, label, v, color) => `<div class="param"><span style="color:${color}">${label}</span><input type="range" min="0" max="1" step="0.01" value="${v}" data-w="${id}"><span class="v" id="rs-v-${id}">${U.formatNum(v, 2)}</span></div>`;
      this.el.trainer.innerHTML = `<div class="panel" id="rs-trainer-box">
        <div class="row" style="justify-content:space-between;align-items:baseline"><h3 style="margin:0">Тренажёр разложения</h3><span class="tag ${r.mode === 'dispute' ? 'bad' : 'warn'}">${r.mode === 'dispute' ? 'вы оспариваете предложение' : 'вы исправляете предложение'}</span></div>
        ${r.mode === 'dispute' ? '<div class="note">Система запомнила, что исходное предложение неверно (отрицательный пример для профиля An). Укажите верные значения — по ним она дообучится.</div>' : '<div class="note">Измените любой параметр. Исправленное разложение станет новым фактом K и примером для обучения системы.</div>'}
        <div class="param-card"><h4>Место M <span class="conf">уверенность <span id="rs-v-M">${U.formatNum(d.w.M, 2)}</span></span></h4>
          <div class="small">${esc(D.place.name)} · ${esc(D.place.birthLabel)}</div>
          ${slider('M', 'w', d.w.M, '#3d9bd6')}
        </div>
        <div class="param-card"><h4>Время t <span class="conf">точность <span id="rs-v-t">${U.formatNum(d.w.t, 2)}</span></span></h4>
          <div class="row"><label class="field" style="flex:1 1 120px">от (год, до н.э. — минус)<input type="number" id="rs-t0" value="${d.t0 == null ? '' : d.t0}" step="1"></label><label class="field" style="flex:1 1 120px">до<input type="number" id="rs-t1" value="${d.t1 == null ? '' : d.t1}" step="1"></label></div>
          <div class="small muted" id="rs-epoch" style="margin:4px 0"></div>
          <div class="row">${E.segments.map((g) => `<button class="btn sm" data-act="epoch" data-epoch="${g.i}">${esc(g.name)}</button>`).join('')}</div>
          ${slider('t', 'w', d.w.t, '#e3c04b')}
        </div>
        <div class="param-card"><h4>Аспект A <span class="conf">уверенность <span id="rs-v-A">${U.formatNum(d.w.A, 2)}</span></span></h4>
          <select id="rs-aspect">${D.aspects.map((a) => `<option value="${a.id}" ${a.id === d.aspect ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select>
          ${slider('A', 'w', d.w.A, '#e05a5c')}
        </div>
        <div class="param-card"><h4>Подъаспект An <span class="conf">уверенность <span id="rs-v-An">${U.formatNum(d.w.An, 2)}</span></span></h4>
          <select id="rs-an">${anOptions}</select>
          ${slider('An', 'w', d.w.An, '#9b7fe0')}
        </div>
        <div class="param-card"><h4>Факт K</h4>
          <label class="field" style="margin-bottom:6px">Название<input type="text" id="rs-title" value="${esc(d.title)}"></label>
          <label class="field" style="margin-bottom:6px">Формулировка факта<textarea id="rs-statement" style="min-height:70px">${esc(d.text)}</textarea></label>
          <label class="field" style="margin-bottom:6px">Теги (через запятую)<input type="text" id="rs-tags" value="${esc(d.tags.join(', '))}"></label>
          <div class="param"><span style="color:#5fbf6f">g</span><input type="range" min="0" max="1" step="0.01" value="${d.g}" data-w="g"><span class="v" id="rs-v-g">${U.formatNum(d.g, 2)}</span></div>
          <div class="small dim">g — надёжность источника: 1 — проверенная публикация, 0.5 — учебный текст, 0 — слух.</div>
        </div>
        <div class="card" id="rs-preview"></div>
        <div class="row">
          <button class="btn primary" data-act="save">Добавить в Картины места</button>
          <button class="btn" data-act="reset">Вернуть предложение</button>
          <button class="btn" data-act="cancel">Отмена</button>
        </div>
      </div>`;
      // живые элементы: правки не перерисовывают панель целиком
      const box = this.el.trainer;
      box.querySelectorAll('input[type=range][data-w]').forEach((inp) => {
        inp.addEventListener('input', () => {
          const v = parseFloat(inp.value);
          if (inp.dataset.w === 'g') d.g = v;
          else d.w[inp.dataset.w] = v;
          const lab = box.querySelector('#rs-v-' + inp.dataset.w);
          if (lab) lab.textContent = U.formatNum(v, 2);
          this.renderPreview();
        });
      });
      box.querySelector('#rs-t0').addEventListener('input', (ev) => {
        d.t0 = ev.target.value === '' ? null : parseInt(ev.target.value, 10);
        this.renderPreview();
      });
      box.querySelector('#rs-t1').addEventListener('input', (ev) => {
        d.t1 = ev.target.value === '' ? null : parseInt(ev.target.value, 10);
        this.renderPreview();
      });
      box.querySelector('#rs-aspect').addEventListener('change', (ev) => {
        d.aspect = ev.target.value;
        const asp = E.aspectById.get(d.aspect) || D.aspects[0];
        const first = D.ans.find((an) => an.path[0] === asp.name);
        d.an = first.id;
        box.querySelector('#rs-an').innerHTML = D.ans.filter((an) => an.path[0] === asp.name).map((an) => `<option value="${an.id}" ${an.id === d.an ? 'selected' : ''}>${esc(an.path.slice(1).join(' › '))}</option>`).join('');
        this.renderPreview();
      });
      box.querySelector('#rs-an').addEventListener('change', (ev) => {
        d.an = ev.target.value;
        this.renderPreview();
      });
      box.querySelector('#rs-title').addEventListener('input', (ev) => (d.title = ev.target.value));
      box.querySelector('#rs-statement').addEventListener('input', (ev) => (d.text = ev.target.value));
      box.querySelector('#rs-tags').addEventListener('input', (ev) => (d.tags = ev.target.value.split(/[,;]/).map((s) => s.trim()).filter(Boolean)));
      this.renderPreview();
    },

    renderPreview() {
      const app = this.app;
      const E = app.engine;
      const d = app.store.get().research.draft;
      const box = this.el.trainer.querySelector('#rs-preview');
      if (!box || !d) return;
      const an = E.anById.get(d.an);
      const asp = E.aspectById.get(d.aspect) || E.data.aspects[0];
      const path = an ? an.path : [asp.name];
      const seg = d.t0 == null ? null : E.segmentOf(d.t0);
      const ep = this.el.trainer.querySelector('#rs-epoch');
      if (ep) ep.textContent = seg ? `Эпоха на шкале: ${seg.name} · длительность ${UI.span(seg.t0, seg.t1)}` : 'Время не указано';
      const base = Math.exp(U.mean(['M', 't', 'A', 'An'].map((k) => Math.log(Math.max(1e-6, U.clamp(d.w[k], 0, 1)))))) * d.g;
      const W = U.clamp(base * C0, 0, 1);
      const key = U.hash64([E.data.place.id, d.t0, d.t1, d.aspect, path.join('>')].join('|'));
      box.innerHTML = `<div class="grid3">
        <div class="stat"><b>${U.formatNum(W, 3)}</b><span>стартовый вес W (c = ${C0})</span></div>
        <div class="stat"><b>${seg ? esc(seg.name) : '—'}</b><span>эпоха</span></div>
        <div class="stat"><b>${esc(asp.name)}</b><span>аспект</span></div>
      </div>
      <div class="small mono" style="margin-top:8px;word-break:break-all">Hash(M+t+A+An) = ${key}</div>
      <div class="small mono">${esc(path.join(' › '))}${d.lat != null ? ` · ${U.formatNum(d.lat, 4)}, ${U.formatNum(d.lon, 4)}` : ''}</div>
      <div class="small muted" style="margin-top:4px">Новый K получает статус «новый» и вес W = √[4]{w_M·w_t·w_A·w_An}·g·0.3. Он вырастет, когда другие ученики подтвердят факт.</div>`;
    },

    renderQ() {
      const app = this.app;
      const E = app.engine;
      const qr = app.store.get().research.qResult;
      if (!qr || !qr.result) {
        this.el.q.innerHTML = `<div class="panel"><h3>Ценность исследования q</h3><div class="empty">Добавьте факт — здесь появится разбор: насколько ваша работа сшила несвязанные кластеры, усилила ядро аттрактора и связалась с настоящим.</div></div>`;
        return;
      }
      const q = qr.result;
      const k = E.kById(qr.kId);
      const planes = q.planes
        .map((p) => `<div class="row" style="justify-content:space-between"><span class="small">${p.plane === 'content' ? 'Плоскость содержания' : 'Плоскость навыков и методов работы'} <span class="dim">вес ${U.formatNum(p.weight, 1)}</span></span><span class="tag ${p.reserved ? '' : 'ok'}">${p.reserved ? 'зарезервирована на будущее' : U.formatNum(p.score, 2)}</span></div>`)
        .join('');
      const row = (label, v, max, color) => `<div style="display:grid;grid-template-columns:170px 1fr 48px;gap:8px;align-items:center;font-size:12.5px"><span>${label}</span>${UI.bar(v, color)}<span class="mono" style="text-align:right">${U.formatNum(v, 2)}</span></div>`;
      this.el.q.innerHTML = `<div class="card">
        <div class="row" style="justify-content:space-between;align-items:baseline"><h3 style="margin:0">Ценность исследования q</h3><b class="mono" style="font-size:24px;color:var(--accent2)">${U.formatNum(q.q, 3)}</b></div>
        <div class="small muted">${esc(qr.title)}</div>
        <div class="col" style="gap:5px;margin:10px 0">${row('Сшивание кластеров · 0.45', q.bridge, 1, '#58a6ff')}${row('Ядро аттрактора · 0.35', q.core, 1, '#5fbf6f')}${row('Связь с настоящим · 0.20', q.present, 1, '#b78ab6')}</div>
        <dl class="kv">
          <dt>Компонент связности</dt><dd>${q.compBefore} → ${q.compAfter}</dd>
          <dt>Эффективность графа</dt><dd>${U.formatNum(q.effBefore, 3)} → ${U.formatNum(q.effAfter, 3)}</dd>
          <dt>Сшито кластеров</dt><dd>${q.stitched}</dd>
          <dt>Доля посредничества</dt><dd>${U.formatNum(q.betweenness, 3)}</dd>
          <dt>В ядре аттрактора</dt><dd>${q.inAttractor ? 'да' : 'нет'}</dd>
          <dt>Прирост счёта аттрактора</dt><dd>${UI.pct(Math.max(0, q.attractorGain), 1)}</dd>
          <dt>Новизна (1 − max cos)</dt><dd>${UI.pct(q.novelty)}${q.nearest ? ` · ближайшее: ${esc(q.nearest.title)}` : ''}</dd>
        </dl>
        <div class="formula" style="margin-top:8px">q = Σ<sub>p</sub> weight<sub>p</sub>·score<sub>p</sub> / Σ<sub>p</sub> weight<sub>p</sub>; &nbsp; content = 0.45·bridge + 0.35·core + 0.20·present</div>
        <div class="col" style="gap:4px;margin-top:8px">${planes}</div>
        <div class="note">Плоскость навыков и методов работы ученика заложена в фундамент (реестр плоскостей), но пока имеет вес 0 — по условию задачи она будет реализована в будущем.</div>
        <div class="row" style="margin-top:8px"><button class="btn sm" data-act="show">Показать на картине места</button></div>
      </div>`;
    },

    renderMine() {
      const app = this.app;
      const E = app.engine;
      const mine = E.knowledge.filter((k) => k.origin === 'student');
      const rows = mine
        .slice()
        .reverse()
        .map((k) => {
          const q = E.evaluateResearch([k.id]);
          return `<div class="item" data-k="${esc(k.id)}"><div class="t">${esc(k.title)}</div><div class="s">${esc(E.anPath(k).slice(-1)[0])} · ${UI.span(k.t0, k.t1)} · W ${U.formatNum(k.W, 2)} · ${esc(E.statusOf(k).label)} · q ${q ? U.formatNum(q.q, 2) : '—'}</div></div>`;
        })
        .join('');
      this.el.mine.innerHTML = `<h3>Мои исследования</h3><div class="list">${rows || '<div class="empty">Пока нет ваших фактов — разберите образец выше.</div>'}</div>${mine.length ? '<div class="note">Ваши K появляются на графе с белой сердцевиной. Вес растёт по мере подтверждений сообщества (вкладка «Экспертиза»).</div>' : ''}`;
    },

    renderLearn() {
      const r = this.app.store.get().research;
      const rows = r.learned
        .map((l) => `<div><div class="t small"><span style="color:${l.sign > 0 ? 'var(--ok)' : 'var(--bad)'}">${l.sign > 0 ? '+' : '−'}</span> профиль An «${esc(l.an)}»</div><div class="s">${esc(l.title)}</div></div>`)
        .join('');
      this.el.learn.innerHTML = `<h3>Как система учится</h3><div class="small muted" style="margin-bottom:6px">Ваше решение становится обучающим примером: профиль подъаспекта An сдвигается к тексту, который вы подтвердили, и от текста, который оспорили.</div><div class="list">${rows || '<div class="empty">Обучающих примеров пока нет.</div>'}</div>`;
    },
  };
})(typeof window !== 'undefined' ? window : globalThis);
