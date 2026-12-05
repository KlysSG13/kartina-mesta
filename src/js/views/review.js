/* БКМ · вид «Экспертиза»: peer-review работ учеников, фильтр «мусор на входе — мусор на выходе»,
 * динамический рост веса W по мере подтверждений сообщества. */
(function (root) {
  'use strict';
  const BKM = (root.BKM = root.BKM || {});
  const U = BKM.U;
  const UI = BKM.UI;
  const esc = UI.esc;
  const W = 'https://en.wikipedia.org/wiki/';

  // Разбор методиста для демо-работ (раскрывается после того, как сообщество высказалось)
  const VERDICT = {
    'p-laurion-19': {
      ok: true,
      text: 'Факт верный. В статье «Laurium» сказано: рудники были заново разработаны в конце XIX века французскими и греческими компаниями, но главным образом ради свинца, марганца и кадмия. Такое уточнение (не серебро, а сопутствующие металлы) — пример полезного, проверяемого знания.',
      src: [W + 'Laurium'],
    },
    'p-parthenon-ad': {
      ok: false,
      text: 'Факт ошибочен. Парфенон строился с 447 по 438 год до н.э. при Перикле, архитекторы — Иктин и Калликрат (скульптурный декор завершали до 432 г.). Император Адриан во II веке нашей эры завершил другой храм — Зевса Олимпийского. Автор перепутал храмы и эру: «мусор на входе» дал бы «мусор на выходе», если бы сообщество не оспорило дату.',
      src: [W + 'Parthenon', W + 'Temple_of_Zeus_in_Athens'],
    },
    'p-no-quake': {
      ok: false,
      text: 'Факт ошибочен. Афины стоят в сейсмоактивном регионе: 7 сентября 1999 года близ города произошло землетрясение магнитудой 6,0, пострадали северные пригороды. Утверждение «землетрясений никогда не было» противоречит подтверждённому факту и отрицает его — типичный случай для оспаривания.',
      src: [W + '1999_Athens_earthquake'],
    },
  };

  function tagFor(st) {
    const cls = st.id === 'fundamental' ? 'ok' : st.id === 'disputed' ? 'bad' : 'warn';
    return `<span class="tag ${cls}">${st.label}</span>`;
  }

  function queueItems(app) {
    const E = app.engine;
    const R = app.store.get().review;
    const pend = BKM.DATA.pending.filter((p) => !R.added[p.id]).map((p) => ({ kind: 'pending', id: p.id, title: p.title, author: p.author, sub: `${UI.span(p.t0, p.t1)} · ${esc(E.anById.get(p.an) ? E.anById.get(p.an).path.slice(-1)[0] : '')}`, k: null }));
    const ks = E.knowledge
      .filter((k) => E.statusOf(k).id !== 'fundamental')
      .map((k) => ({ kind: 'k', id: k.id, title: k.title, author: k.origin === 'base' ? 'учебная база' : k.author, sub: `${UI.span(k.t0, k.t1)} · W ${U.formatNum(k.W, 2)} · ${E.statusOf(k).label}`, k }));
    // сначала работы учеников, затем ещё не подтверждённые факты базы
    ks.sort((a, b) => (a.k.origin === 'base') - (b.k.origin === 'base'));
    return [...pend, ...ks];
  }

  UI.views.review = {
    mount(root, app) {
      this.app = app;
      this.root = root;
      this.timers = [];
      root.innerHTML = `<div class="two">
        <div class="col">
          <div class="panel" id="rv-queue"></div>
          <div class="panel" id="rv-rules"></div>
        </div>
        <div class="col" id="rv-main"></div>
      </div>`;
      this.queue = root.querySelector('#rv-queue');
      this.rules = root.querySelector('#rv-rules');
      this.main = root.querySelector('#rv-main');
      this.onClick = (ev) => {
        const t = ev.target;
        const open = t.closest('[data-open]');
        if (open) return app.store.set((s) => ({ review: { ...s.review, open: open.dataset.open } }));
        const act = t.closest('[data-act]');
        if (!act) {
          const k = t.closest('[data-k]');
          if (k) {
            const kk = app.engine.kById(k.dataset.k);
            if (kk) {
              app.store.set({ selected: kk.id, panel: 'k', cursor: (kk.xa + kk.xb) / 2, epoch: null });
              app.setTab('place');
            }
          }
          return;
        }
        const a = act.dataset.act;
        const id = act.dataset.id;
        if (a === 'take') return this.take(id);
        if (a === 'check') return app.store.set((s) => ({ review: { ...s.review, checked: { ...s.review.checked, [id]: true } } }));
        if (a === 'reviewer') return this.reviewBy(id, act.dataset.reviewer);
        if (a === 'all') return this.reviewAll(id);
        if (a === 'confirm' || a === 'dispute') {
          const note = (this.main.querySelector('#rv-note') || {}).value || '';
          return this.manual(id, a, note);
        }
        if (a === 'show') {
          const kk = app.engine.kById(id);
          if (kk) {
            app.store.set({ selected: kk.id, panel: 'k', cursor: (kk.xa + kk.xb) / 2, epoch: null });
            app.setTab('place');
          }
        }
      };
      root.addEventListener('click', this.onClick);
      this.unsub = app.store.subscribe(() => this.update());
      this.update();
    },

    unmount() {
      this.unsub();
      this.root.removeEventListener('click', this.onClick);
      this.timers.forEach(clearTimeout);
      this.timers = [];
    },

    later(fn, ms) {
      this.timers.push(setTimeout(fn, ms));
    },

    setReview(patch) {
      this.app.store.set((s) => ({ review: Object.assign({}, s.review, typeof patch === 'function' ? patch(s.review) : patch) }));
    },

    /** Взять работу другого ученика в экспертизу: она становится K со статусом «новый» и малым весом. */
    take(pendingId) {
      const app = this.app;
      const p = BKM.DATA.pending.find((x) => x.id === pendingId);
      if (!p) return;
      const k = app.engine.addKnowledge({ title: p.title, text: p.text, tags: p.tags, aspect: p.aspect, an: p.an, t0: p.t0, t1: p.t1, w: { ...p.w }, g: p.g, src: [], origin: 'peer', author: p.author, pendingId: p.id });
      this.setReview((r) => ({ added: { ...r.added, [p.id]: k.id }, open: 'k:' + k.id }));
      UI.toast(`Работа «${p.title}» взята в экспертизу: W = ${U.formatNum(k.W, 3)}`);
    },

    /** Пропуск не меняет W, но запоминается: после ответа всего сообщества разбор методиста открывается и при числе голосов < 3. */
    skippedOf(kId) {
      return this.app.store.get().review.skipped[kId] || [];
    },

    record(kId, sim) {
      const app = this.app;
      if (!sim || sim.decision === 'skip') {
        this.setReview((r) => ({ tick: r.tick + 1, skipped: { ...r.skipped, [kId]: [...(r.skipped[kId] || []), sim ? sim.reviewerId : 'unknown'] } }));
        return UI.toast(`${sim ? sim.reviewer : 'Рецензент'}: тема вне его исследований — пропуск`);
      }
      const res = app.engine.addReview(kId, { reviewer: sim.reviewer, reviewerId: sim.reviewerId, decision: sim.decision, weight: sim.weight, note: sim.note, simulated: true });
      this.setReview((r) => ({ tick: r.tick + 1 }));
      if (res) UI.toast(`${sim.reviewer}: ${sim.decision === 'confirm' ? 'подтверждает' : 'оспаривает'} · W ${U.formatNum(res.before, 3)} → ${U.formatNum(res.after, 3)}`);
    },

    reviewBy(kId, reviewerId) {
      const E = this.app.engine;
      const k = E.kById(kId);
      if (!k || k.reviews.some((r) => r.reviewerId === reviewerId) || this.skippedOf(kId).includes(reviewerId)) return;
      this.record(kId, E.simulateReview(kId, reviewerId));
    },

    reviewAll(kId) {
      const E = this.app.engine;
      const k = E.kById(kId);
      if (!k) return;
      const skipped = this.skippedOf(kId);
      const todo = BKM.DATA.reviewers.filter((r) => !k.reviews.some((x) => x.reviewerId === r.id) && !skipped.includes(r.id));
      todo.forEach((r, i) => this.later(() => this.reviewBy(kId, r.id), 90 + i * 380));
    },

    manual(kId, decision, note) {
      const app = this.app;
      const k = app.engine.kById(kId);
      if (!k || k.reviews.some((r) => r.reviewerId === 'me')) return;
      const res = app.engine.addReview(kId, { reviewer: 'вы', reviewerId: 'me', decision, weight: 0.8, note: note || (decision === 'confirm' ? 'Проверил(а) по источнику — подтверждаю.' : 'Нашёл(ла) ошибку — оспариваю.') });
      this.setReview((r) => ({ tick: r.tick + 1 }));
      if (res) UI.toast(`Ваш голос учтён: W ${U.formatNum(res.before, 3)} → ${U.formatNum(res.after, 3)} (${res.status.label})`);
    },

    update() {
      this.renderQueue();
      this.renderRules();
      this.renderMain();
    },

    renderQueue() {
      const app = this.app;
      const E = app.engine;
      const R = app.store.get().review;
      const items = queueItems(app);
      const openId = R.open || (items[0] ? (items[0].kind === 'pending' ? items[0].id : 'k:' + items[0].id) : null);
      const done = E.knowledge.filter((k) => E.statusOf(k).id === 'fundamental' && k.origin !== 'base');
      const baseFund = E.knowledge.filter((k) => E.statusOf(k).id === 'fundamental' && k.origin === 'base').length;
      const row = (it) => {
        const oid = it.kind === 'pending' ? it.id : 'k:' + it.id;
        const st = it.k ? E.statusOf(it.k) : { label: 'не начато', id: 'new' };
        return `<div class="item" data-open="${esc(oid)}" style="${oid === openId ? 'background:var(--panel2);color:#fff' : ''}"><div class="row" style="justify-content:space-between;gap:6px"><div class="t">${esc(it.title)}</div>${tagFor(st)}</div><div class="s">${esc(it.author)} · ${it.sub}</div></div>`;
      };
      this.queue.innerHTML = `<h3>Очередь экспертизы · ${items.length}</h3>
        <div class="small muted" style="margin-bottom:6px">Новый K не становится фундаментальным, пока другие ученики не подтвердят его своими исследованиями. Оспоренные факты теряют вес.</div>
        <div class="list">${items.map(row).join('') || '<div class="empty">Очередь пуста: все работы проверены.</div>'}</div>
        <h4 style="margin-top:14px">Уже фундаментальные</h4>
        <div class="small muted">${baseFund} фактов учебной базы и ${done.length} работ учеников с W ≥ ${U.formatNum(BKM.CONST.FUNDAMENTAL_W, 2)}.</div>
        <div class="list">${done.map((k) => `<div class="item" data-open="k:${esc(k.id)}"><div class="t">${esc(k.title)}</div><div class="s">${esc(k.author)} · W ${U.formatNum(k.W, 2)} · рецензий ${k.reviews.length}</div></div>`).join('')}</div>`;
    },

    renderRules() {
      const E = this.app.engine;
      const st = {};
      E.knowledge.forEach((k) => {
        const s = E.statusOf(k).id;
        st[s] = (st[s] || 0) + 1;
      });
      const log = E.reviewLog.slice(-10).reverse();
      this.rules.innerHTML = `<h3>Правило консенсуса</h3>
        <div class="formula">W = √[4]{w<sub>M</sub>·w<sub>t</sub>·w<sub>A</sub>·w<sub>An</sub>} · g · c</div>
        <div class="formula" style="margin-top:6px">c = 0.3 + 0.7·tanh(s / 1.5), s ≥ 0<br>c = 0.3·e<sup>s / 0.8</sup>, s &lt; 0<br>s = Σ вес подтвердивших − Σ вес оспоривших</div>
        <div class="grid4" style="margin-top:10px">
          <div class="stat"><b style="color:#5fbf6f">${st.fundamental || 0}</b><span>фундаментальные</span></div>
          <div class="stat"><b style="color:#e3c04b">${(st.checking || 0) + (st.new || 0)}</b><span>проверяются</span></div>
          <div class="stat"><b style="color:#e05a5c">${st.disputed || 0}</b><span>оспорены</span></div>
          <div class="stat"><b>${E.reviewLog.length}</b><span>рецензий</span></div>
        </div>
        <h4 style="margin-top:12px">Журнал экспертизы</h4>
        <div class="list">${log
          .map((l) => {
            const kk = E.kById(l.kId);
            return `<div><div class="t small">${esc(l.reviewer)} <span class="tag ${l.decision === 'confirm' ? 'ok' : 'bad'}">${l.decision === 'confirm' ? 'подтверждение' : 'оспаривание'}</span></div><div class="s">${esc(kk ? kk.title : l.kId)} · ΔW ${UI.signed(l.delta || 0, 3)}</div></div>`;
          })
          .join('') || '<div class="empty">Рецензий пока нет.</div>'}</div>`;
    },

    renderMain() {
      const app = this.app;
      const E = app.engine;
      const R = app.store.get().review;
      const items = queueItems(app);
      const openId = R.open || (items[0] ? (items[0].kind === 'pending' ? items[0].id : 'k:' + items[0].id) : null);
      const done = E.knowledge.filter((k) => E.statusOf(k).id === 'fundamental' && k.origin !== 'base').map((k) => ({ kind: 'k', id: k.id, k }));
      let it = items.find((x) => (x.kind === 'pending' ? x.id : 'k:' + x.id) === openId) || done.find((x) => 'k:' + x.id === openId) || null;
      if (!it && openId && openId.startsWith('k:')) {
        const kk = E.kById(openId.slice(2));
        if (kk) it = { kind: 'k', id: kk.id, k: kk };
      }
      if (!it) {
        this.main.innerHTML = '<div class="panel"><div class="empty">Выберите работу в очереди.</div></div>';
        return;
      }
      if (it.kind === 'pending') {
        const p = BKM.DATA.pending.find((x) => x.id === it.id);
        const an = E.anById.get(p.an);
        this.main.innerHTML = `<div class="card">
          <div class="row" style="justify-content:space-between;align-items:flex-start;gap:6px"><h3 style="margin:0">${esc(p.title)}</h3><span class="tag">не начато</span></div>
          <div class="small muted">${esc(p.author)} · ${UI.span(p.t0, p.t1)} · ${esc(an ? an.path.join(' › ') : '')}</div>
          <p class="small" style="margin:10px 0">${esc(p.text)}</p>
          <div class="note">Пока работа не взята в экспертизу, она не входит в Картину места. Возьмите её — факт появится на графе со статусом «новый» и весом W = √[4]{w_M·w_t·w_A·w_An}·g·0.3, после чего сообщество выскажется.</div>
          <button class="btn primary" data-act="take" data-id="${esc(p.id)}">Взять в экспертизу</button>
        </div>`;
        return;
      }
      const k = it.k;
      if (!k) {
        this.main.innerHTML = '<div class="panel"><div class="empty">Выберите работу в очереди.</div></div>';
        return;
      }
      const st = E.statusOf(k);
      const { c, conf, disp } = E.consensus(k);
      const path = E.anPath(k);
      const checked = !!R.checked[k.id];
      const chk = checked ? E.checkConsistency(k) : null;
      const pending = BKM.DATA.pending.find((p) => p.id === k.pendingId);
      const verdict = pending && VERDICT[pending.id] ? VERDICT[pending.id] : null;
      const votes = k.reviews.length;
      const skippedList = this.skippedOf(k.id);
      // разбор методиста открывается после трёх рецензий, после собственного вердикта или когда всё сообщество уже ответило (включая пропуски)
      const reveal = votes >= 3 || k.reviews.some((r) => r.reviewerId === 'me') || votes + skippedList.length >= BKM.DATA.reviewers.length;
      const histMax = Math.max(0.01, ...k.history.map((h) => h.W));
      const reviewers = BKM.DATA.reviewers.map((r) => {
        const mine = k.reviews.find((x) => x.reviewerId === r.id);
        const sim = mine ? null : E.simulateReview(k.id, r.id);
        const passed = skippedList.includes(r.id);
        return `<div style="padding:6px 0;border-bottom:1px solid var(--line)">
          <div class="row" style="justify-content:space-between;gap:6px"><div class="t small"><b>${esc(r.name)}</b> <span class="dim">${esc(r.grade)} · вес голоса ${U.formatNum(r.g, 2)}</span></div>${mine ? `<span class="tag ${mine.decision === 'confirm' ? 'ok' : 'bad'}">${mine.decision === 'confirm' ? 'подтвердил(а)' : 'оспорил(а)'}</span>` : passed ? '<span class="tag">пропустил(а)</span>' : `<button class="btn sm" data-act="reviewer" data-id="${esc(k.id)}" data-reviewer="${esc(r.id)}">Рецензия</button>`}</div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:4px">
            <div class="small dim">интерес к теме ${UI.bar(sim ? sim.affinity : 0, '#9b7fe0')}</div>
            <div class="small dim">строгость ${UI.bar(r.rigor, '#e3c04b')}</div>
          </div>
          <div class="s small">${mine ? esc(mine.note) : passed ? '<span class="dim">тема вне его исследований — пропуск</span>' : sim ? `<span class="dim">готов(а) проверить: подтверждение ${(100 * sim.pConfirm).toFixed(0)}% · оспаривание ${(100 * sim.pDispute).toFixed(0)}% · пропуск ${(100 * (1 - sim.pConfirm - sim.pDispute)).toFixed(0)}%</span>` : ''}</div>
        </div>`;
      }).join('');
      const myVote = k.reviews.find((x) => x.reviewerId === 'me');
      this.main.innerHTML = `<div class="card">
        <div class="row" style="justify-content:space-between;align-items:flex-start;gap:6px"><h3 style="margin:0;flex:1 1 auto;min-width:0">${esc(k.title)}</h3>${tagFor(st)}</div>
        <div class="small muted">${esc(k.author)} · ${UI.span(k.t0, k.t1)} · ${esc(path.join(' › '))}</div>
        <p class="small" style="margin:10px 0">${esc(k.text)}</p>
        <div class="grid3">
          <div class="stat"><b>${U.formatNum(k.W, 3)}</b><span>вес W</span></div>
          <div class="stat"><b>${U.formatNum(c, 2)}</b><span>консенсус c</span></div>
          <div class="stat"><b>${votes}</b><span>рецензий</span></div>
        </div>
        <dl class="kv" style="margin-top:8px">
          <dt>Подтверждения</dt><dd>${U.formatNum(conf, 2)}</dd>
          <dt>Оспаривания</dt><dd>${U.formatNum(disp, 2)}</dd>
          <dt>Композитный ключ</dt><dd style="word-break:break-all;text-align:left;font-size:11px">${k.composite}</dd>
        </dl>
        <div class="row" style="margin-top:10px">
          <button class="btn" data-act="check" data-id="${esc(k.id)}">Проверить согласованность с базой</button>
          <button class="btn primary" data-act="all" data-id="${esc(k.id)}" ${votes + skippedList.length >= BKM.DATA.reviewers.length ? 'disabled' : ''}>Собрать рецензии сообщества</button>
          <button class="btn sm" data-act="show" data-id="${esc(k.id)}">На картине</button>
        </div>
        ${
          chk
            ? `<div class="card" style="margin-top:10px;${chk.issues.length ? 'border-color:#7a2e30' : 'border-color:#2f6b3a'}">
                <b class="small">${chk.issues.length ? 'Найдены противоречия:' : 'Противоречий с подтверждённой базой не найдено.'}</b>
                ${chk.issues.map((i) => `<div class="small" style="color:var(--bad);margin-top:4px">${esc(i.note)}</div>`).join('')}
                ${chk.support && !chk.issues.length ? `<div class="small" style="color:var(--ok);margin-top:4px">Опора на базу: «${esc(chk.support.title)}» (близость ${U.formatNum(chk.support.sim, 2)})</div>` : ''}
                ${!chk.support && !chk.issues.length ? '<div class="small muted" style="margin-top:4px">Похожего факта в базе нет — рецензентам придётся проверять источник.</div>' : ''}
              </div>`
            : ''
        }
      </div>
      <div class="card">
        <h4 style="margin-top:0">Рецензии сообщества</h4>
        <div class="small muted" style="margin-bottom:4px">Каждый ученик проверяет работу своим исследованием: интерес к теме (близость профиля) и строгость влияют на решение, противоречия с базой ведут к оспариванию.</div>
        ${reviewers}
      </div>
      <div class="card">
        <h4 style="margin-top:0">Ваш вердикт</h4>
        ${
          myVote
            ? `<div class="small">Вы уже ${myVote.decision === 'confirm' ? 'подтвердили' : 'оспорили'} этот факт.</div>`
            : `<label class="field" style="margin-bottom:8px">Комментарий (откуда проверили)<input type="text" id="rv-note" placeholder="Например: сверил со статьёй Википедии"></label>
              <div class="row"><button class="btn good" data-act="confirm" data-id="${esc(k.id)}">Подтвердить</button><button class="btn bad" data-act="dispute" data-id="${esc(k.id)}">Оспорить</button></div>`
        }
      </div>
      <div class="card">
        <h4 style="margin-top:0">Динамика веса W</h4>
        <div class="history">${k.history.map((h) => `<i style="height:${Math.max(4, (100 * h.W) / histMax)}%" title="${esc(h.event)}${h.by ? ' · ' + esc(h.by) : ''}: W=${U.formatNum(h.W, 3)}"></i>`).join('')}</div>
        <div class="small dim" style="margin-top:4px">${k.history.map((h) => esc(h.by || h.event)).join(' → ')}</div>
        <div class="note">W растёт динамически: каждое подтверждение увеличивает c по гиперболическому тангенсу, каждое оспаривание — уменьшает по экспоненте. Порог «фундаментальный» — W ≥ ${U.formatNum(BKM.CONST.FUNDAMENTAL_W, 2)}.</div>
      </div>
      ${
        reveal
          ? `<div class="card" style="border-color:${verdict ? (verdict.ok ? '#2f6b3a' : '#7a2e30') : 'var(--line2)'}">
              <h4 style="margin-top:0">Разбор методиста</h4>
              <div class="small">${
                verdict
                  ? `<b style="color:${verdict.ok ? 'var(--ok)' : 'var(--bad)'}">${verdict.ok ? 'Работа верная.' : 'Работа содержит ошибку.'}</b> ${esc(verdict.text)} ${verdict.src.map((s) => `<a href="${esc(s)}" target="_blank" rel="noopener">${esc(s.replace('https://en.wikipedia.org/wiki/', 'Википедия: '))}</a>`).join(' · ')}`
                  : chk && chk.issues.length
                  ? `<span style="color:var(--bad)">Сообщество нашло противоречие с базой:</span> ${esc(chk.issues[0].note)}. Такой факт не должен становиться фундаментальным.`
                  : 'Противоречий с подтверждённой базой не найдено. Дальнейший рост веса зависит от числа независимых подтверждений.'
              }</div>
            </div>`
          : ''
      }`;
    },
  };
})(typeof window !== 'undefined' ? window : globalThis);
