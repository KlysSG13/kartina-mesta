/* МАРСИ · движок состояний: монолит → аспекты → симптомы (ячейки A_n) → микро-методы → план (клей).
 * Все параметры нормированы в 0..1; ε — коэффициент неопределённости («чёрный ящик»).
 * Формулы (индексация i → i+1 после выполнения одного микро-метода):
 *   статическая:   A_n(i+1) = (C^t + D^m + E^f + F^e + G^y + H^g + I^h)·r_obj + ε
 *   фрактальная:   A_n(i+1) = (Σ_p W_p(i)·P_p)·r_obj·r^O(i) + ε, веса W_p обучаются по обратной связи
 *   вес ячейки:    W^{A_n}_{i+1} = (A^t + A^m + A^f + A^e + A^y + A^g + A^h) + ε
 *   приоритет:     B = (A_n / V)·R·(O_n / (A_n − Z_n)), при A_n − Z_n = 0 знаменатель = 1
 *   клей:          КЛЕЙ = ΣW_i − Σr_i + ΣΦ_jk − ε
 */
(function (root) {
  'use strict';
  const BKM = (root.BKM = root.BKM || {});
  const U = BKM.U;

  const PARAMS = ['t', 'm', 'f', 'e', 'y', 'g', 'h'];
  const PARAM_NAMES = { t: 'время', m: 'пространственный контекст', f: 'факты', e: 'осознанная цель', y: 'критичность ущерба', g: 'надёжность данных', h: 'ценность / ROI' };
  // коэффициенты статической формулы: C^t, D^m, E^f, F^e, G^y, H^g, I^h (сумма = 1)
  const COEF = { t: 0.2, m: 0.1, f: 0.15, e: 0.1, y: 0.2, g: 0.1, h: 0.15 };
  const LETTER = { t: 'C', m: 'D', f: 'E', e: 'F', y: 'G', g: 'H', h: 'I' };
  const V_TARGET = 0.35; // V — приемлемый уровень состояния
  const ETA = 0.6; // скорость обучения весов фрактальной формулы

  const INTENSIFIERS = ['литрами', 'совсем', 'ничего не', 'каждую', 'постоянно', 'очень', 'третий месяц', 'давно', 'полгода', 'каждый день', 'каждую ночь', 'уже'];
  const UNCERTAIN = ['кажется', 'наверное', 'наверн', 'возможно', 'может быть', 'почему-то', 'вроде'];
  const GOALS = ['хочу', 'цель', 'планирую', 'надо', 'нужно', 'хотел бы', 'необходимо'];

  const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е');

  class Marsi {
    constructor(data) {
      this.D = data;
      this.model = null;
      this.embedder = new BKM.Embedder.TfIdfEmbedder({ thesaurus: [] });
      this.methodVec = this.embedder.fit(data.methods.map((m) => ({ text: m.name + '. ' + m.desc + '. ' + m.keywords, tags: m.keywords.split(' ').filter((w) => w.length > 3) })));
      this.trust = {};
      data.methods.forEach((m) => {
        const eff = Object.values(m.effects);
        const side = m.side ? Object.values(m.side) : [];
        const meanEff = eff.length ? U.mean(eff) : 0;
        const meanSide = side.length ? -U.mean(side) : 0;
        // индекс доверия: устойчивый эффект, отсутствие побочных вредов, адекватная цена
        this.trust[m.id] = U.clamp(0.4 + 0.5 * meanEff - 0.6 * meanSide - 0.3 * Math.max(0, m.r - 0.3), 0.05, 1);
      });
    }

    // ------------------------------------------------------------------ разбор монолита
    parse(text) {
      const D = this.D;
      const src = String(text || '');
      const ntext = norm(src);
      const sentences = src.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter((s) => s.length > 2);
      const nsent = sentences.map(norm).map((s) => s.replace(/долг(?:ый|ий|ая|ое|ые|ого|ому|ом|о)(?![а-я])/g, ' ')); // «долго» ≠ «долг»
      const cells = [];
      const byTpl = new Map();
      D.cellTemplates.forEach((tpl) => {
        const hits = [];
        nsent.forEach((s, si) => {
          if ((tpl.skipIf || []).some((w) => s.includes(w))) return;
          const found = tpl.keywords.filter((kw) => s.includes(kw));
          if (found.length) hits.push({ si, found });
        });
        if (!hits.length) return;
        const p = { ...tpl.params };
        let epsilon = 0.1 + 0.5 * (1 - p.g) + (tpl.blackBox ? 0.2 : 0);
        const evidence = [];
        hits.forEach(({ si, found }) => {
          const s = nsent[si];
          evidence.push(sentences[si]);
          if (INTENSIFIERS.some((w) => s.includes(w))) p.t = Math.min(0.98, p.t + 0.08);
          if (UNCERTAIN.some((w) => s.includes(w))) p.g = Math.max(0.1, p.g - 0.2);
          if (GOALS.some((w) => s.includes(w))) p.e = Math.min(0.98, p.e + 0.2);
          if (/\d+\s*(?:-|—|–)?\s*\d*\s*(часов|часа|час|раза|раз)(?![а-я])/i.test(s)) p.f = Math.max(p.f, 0.8);
          if (found.some((kw) => kw.length >= 6)) p.f = Math.min(0.98, p.f + 0.1);
        });
        // деньги: логарифмическая шкала + доля падения
        const money = [...ntext.matchAll(/(\d+(?:[.,]\d+)?)\s*(тысяч|тыс\.?|млн|миллион)/g)].map((m) => parseFloat(m[1].replace(',', '.')));
        if (money.length) {
          p.y = Math.min(0.98, p.y + 0.2);
          if (money.length >= 2) {
            const mx = Math.max(...money);
            const mn = Math.min(...money);
            p.y = Math.min(0.98, p.y + 0.3 * ((mx - mn) / mx));
            p.f = Math.min(0.98, p.f + 0.15);
          }
          // логарифмическая нормировка масштаба суммы: 10 тыс. → 0.2, 1 млн → 1
          p.h = Math.min(0.98, p.h + 0.15 * U.clamp(Math.log10(Math.max(...money) / 1e4) / Math.log10(100), 0, 1));
        }
        if (hits.length >= 2) {
          p.t = Math.min(0.98, p.t + 0.06);
          p.f = Math.min(0.98, p.f + 0.1);
          epsilon = Math.max(0.05, epsilon - 0.05);
        }
        const cell = {
          id: tpl.id,
          tpl,
          name: tpl.name,
          aspect: tpl.aspect,
          params: p,
          r: tpl.r,
          epsilon,
          blackBox: !!tpl.blackBox,
          evidence,
          children: [],
          parent: null,
          depth: 0,
        };
        cells.push(cell);
        byTpl.set(tpl.id, cell);
      });
      const edges = [];
      D.causalTemplates.forEach(([a, b, w]) => {
        if (byTpl.has(a) && byTpl.has(b)) edges.push({ from: a, to: b, w });
      });
      this.model = {
        text: src,
        cells,
        edges,
        budget: 0.5,
        iteration: 0,
        weights: { ...COEF },
        rObs: 1,
        done: [],
        history: [],
        selected: null,
      };
      this.compute();
      return this.model;
    }

    cellById(id) {
      return this.model ? this.model.cells.find((c) => c.id === id) : null;
    }

    /** Доступность ресурсов для ячейки: r_obj = 1 / (1 + r_n·(1 − бюджет)·4). */
    rObj(cell) {
      const b = this.model.budget;
      return 1 / (1 + cell.r * (1 - b) * 4);
    }

    // ------------------------------------------------------------------ ядро: состояния, веса, приоритеты, корневая причина
    compute() {
      const M = this.model;
      if (!M) return;
      const R = M.cells.length ? Math.max(...M.cells.map((c) => c.r)) : 1;
      M.cells.forEach((c) => {
        const p = c.params;
        // измеренное состояние — статическая формула; прогноз на следующий шаг — фрактальная (веса обучены на обратной связи)
        const base = U.sum(PARAMS.map((k) => COEF[k] * p[k]));
        const rObj = this.rObj(c);
        c.A = U.clamp(base * rObj + c.epsilon, 0, 1.2);
        c.Ahat = U.clamp(U.sum(PARAMS.map((k) => M.weights[k] * p[k])) * rObj * M.rObs + c.epsilon, 0, 1.2);
        c.W = U.sum(PARAMS.map((k) => p[k])) + c.epsilon;
        c.Wn = U.clamp(c.W / (7 + c.epsilon), 0, 1);
        c.rObj = rObj;
        c.R = U.clamp(1 - c.r / (2 * R), 0.1, 1); // R — доступность ресурсов для работы с ячейкой
      });
      // причинные связи: O_n — входящий поток причин; S_n — эффективная тяжесть (мягкое насыщение, распространение по графу причинности)
      this.recomputeS();
      M.cells.forEach((c) => {
        c.O = M.edges.filter((e) => e.to === c.id).reduce((s, e) => s + e.w * (this.cellById(e.from).S || 0), 0);
      });
      const damage = () => U.sum(M.cells.map((c) => (c.S || 0) * c.params.y));
      M.damage = damage();
      // корневая причина Z_n: intervention — обнуляем узел (и его влияние на следствия) и меряем падение ущерба
      M.cells.forEach((c) => {
        M._nulled = c.id;
        this.recomputeS();
        const d = damage();
        c.Z = M.damage > 0 ? (M.damage - d) / M.damage : 0;
      });
      delete M._nulled;
      this.recomputeS();
      // приоритет B и ранги
      M.cells.forEach((c) => {
        const denom = c.A - c.Z;
        // правило «+1»: если A_n − Z_n = 0 (ячейка сама корневая причина), знаменатель равен 1
        c.B = ((c.A / V_TARGET) * c.rObj * c.O) / (denom > 1e-9 ? denom : 1);
        c.B = Number.isFinite(c.B) ? Math.max(0, c.B) : 0;
        // приоритет вмешательства: B (по формуле) + бонус корневой причины Z_n (центр притяжения методов)
        c.P = c.B * (0.5 + 0.5 * c.Wn) + 4 * c.Z;
        c.centrality = U.sum(M.edges.filter((e) => e.from === c.id || e.to === c.id).map((e) => e.w));
      });
      const root = M.cells.reduce((best, c) => (!best || c.Z > best.Z ? c : best), null);
      M.root = root ? root.id : null;
      M.cells.forEach((c) => (c.isRoot = c.id === M.root));
      this.valence();
      this.match();
      M.plan = this.buildPlan();
    }

    recomputeS() {
      const M = this.model;
      const order = this.topoOrder(); // причины первыми
      const L = 2.2;
      M.cells.forEach((c) => (c.S = 0));
      // несколько проходов Гаусса–Зейделя: корректно обрабатывает циклы (тревога ↔ сон)
      for (let pass = 0; pass < 6; pass++) {
        for (const c of order) {
          const inflow = M.edges.filter((e) => e.to === c.id).reduce((s, e) => s + e.w * (this.cellById(e.from).S || 0), 0);
          // intervention: «обнуление» узла убирает его собственное состояние, но пропущенный через него поток причин остаётся
          const own = c.id === M._nulled ? 0 : c.A;
          c.S = L * Math.tanh((own + inflow) / L);
        }
      }
    }

    /** Топологический порядок (причины раньше следствий, алгоритм Кана); циклы разрываются добавлением остатка в конце. */
    topoOrder() {
      const M = this.model;
      const ids = M.cells.map((c) => c.id);
      const indeg = new Map(ids.map((id) => [id, 0]));
      M.edges.forEach((e) => indeg.set(e.to, (indeg.get(e.to) || 0) + 1));
      const out = new Map(ids.map((id) => [id, []]));
      M.edges.forEach((e) => out.get(e.from).push(e.to));
      const queue = ids.filter((id) => indeg.get(id) === 0);
      const res = [];
      while (queue.length) {
        const id = queue.shift();
        res.push(this.cellById(id));
        for (const t of out.get(id)) {
          indeg.set(t, indeg.get(t) - 1);
          if (indeg.get(t) === 0) queue.push(t);
        }
      }
      for (const id of ids) if (!res.some((c) => c.id === id)) res.push(this.cellById(id));
      return res;
    }

    /** Зона валентности: путь максимального произведения весов от верхнего симптома к корневой причине. */
    valence(fromId) {
      const M = this.model;
      const start = fromId ? this.cellById(fromId) : M.cells.slice().sort((a, b) => b.B - a.B || b.S - a.S)[0];
      if (!start || !M.root) {
        M.valence = [];
        return M.valence;
      }
      // Дейкстра с весами -log(w) по рёбрам «причина → следствие» в обратную сторону (от симптома к причинам)
      const dist = new Map(M.cells.map((c) => [c.id, Infinity]));
      const prev = new Map();
      dist.set(start.id, 0);
      const pq = [start.id];
      while (pq.length) {
        pq.sort((a, b) => dist.get(a) - dist.get(b));
        const id = pq.shift();
        M.edges.filter((e) => e.to === id).forEach((e) => {
          const nd = dist.get(id) - Math.log(Math.max(0.05, e.w));
          if (nd < dist.get(e.from)) {
            dist.set(e.from, nd);
            prev.set(e.from, id);
            pq.push(e.from);
          }
        });
      }
      const path = [];
      let cur = M.root;
      if (dist.get(cur) === Infinity) {
        M.valence = [{ from: start.id, to: start.id, w: 1 }];
        M.valencePath = [start.id];
        return M.valence;
      }
      while (cur && cur !== start.id) {
        const p = prev.get(cur);
        if (!p) break;
        path.push({ from: cur, to: p, w: (M.edges.find((e) => e.from === cur && e.to === p) || {}).w || 0 });
        cur = p;
      }
      M.valence = path;
      M.valencePath = [M.root, ...path.map((e) => e.to)];
      M.valenceStart = start.id;
      return path;
    }

    // ------------------------------------------------------------------ подбор микро-методов (векторное сравнение)
    match() {
      const M = this.model;
      M.cells.forEach((c) => {
        const text = c.name + '. ' + (c.tpl ? c.tpl.keywords : '') + '. ' + c.evidence.join(' ');
        const v = this.embedder.transform(text, []);
        const base = c.parent ? c.parent.id : c.id;
        const list = this.D.methods.map((m, i) => {
          const sim = this.embedder.cosine(v, this.methodVec[i]);
          const effect = m.effects[c.id] != null ? m.effects[c.id] : m.effects[base] != null ? 0.7 * m.effects[base] : 0;
          return { method: m, sim, effect, trust: this.trust[m.id], score: U.clamp(0.5 * sim + 0.35 * effect + 0.15 * this.trust[m.id], 0, 1) * (effect > 0 || sim > 0.12 ? 1 : 0.2) };
        });
        list.sort((a, b) => b.score - a.score);
        c.methods = list;
        c.topMethod = list[0] && list[0].score > 0.1 ? list[0] : null;
      });
    }

    phi(a, b) {
      if (a === b) return 0;
      const hit = this.D.interactions.find(([x, y]) => (x === a && y === b) || (x === y && y === a));
      return hit ? hit[2] : 0;
    }

    /** План-клей: микро-методы для ячеек с наибольшим приоритетом в пределах бюджета; Φ учитывает синергию и противопоказания. */
    buildPlan() {
      const M = this.model;
      const items = [];
      const used = new Set();
      const budget = 0.35 + 0.65 * M.budget;
      let spent = 0;
      const cands = [];
      M.cells.forEach((c) => {
        (c.methods || []).forEach((mm) => {
          if (mm.effect > 0 && !M.done.includes(mm.method.id)) cands.push({ cell: c, mm });
        });
      });
      cands.sort((a, b) => b.cell.P * b.mm.score - a.cell.P * a.mm.score);
      for (const { cell, mm } of cands) {
        if (used.has(mm.method.id)) continue;
        let forbidden = false;
        for (const it of items) if (this.phi(it.method.id, mm.method.id) === -Infinity) forbidden = true;
        if (forbidden) continue;
        if (spent + mm.method.r > budget + 1e-9) continue;
        items.push({ cellId: cell.id, cellName: cell.name, method: mm.method, match: mm.sim, effect: mm.effect, trust: mm.trust, score: mm.score, B: cell.B, P: cell.P });
        used.add(mm.method.id);
        spent += mm.method.r;
      }
      const pairs = [];
      let sumPhi = 0;
      for (let i = 0; i < items.length; i++) {
        for (let j = i + 1; j < items.length; j++) {
          const p = this.phi(items[i].method.id, items[j].method.id);
          if (p !== 0) {
            pairs.push({ a: items[i].method.id, b: items[j].method.id, phi: p, note: (this.D.interactions.find(([x, y]) => (x === items[i].method.id && y === items[j].method.id) || (x === items[j].method.id && y === items[i].method.id)) || [])[3] });
            sumPhi += p;
          }
        }
      }
      const sumW = U.sum(items.map((it) => this.cellById(it.cellId).Wn));
      const sumR = U.sum(items.map((it) => it.method.r));
      const eps = U.mean(M.cells.map((c) => c.epsilon));
      return { items, pairs, sumW, sumR, sumPhi, eps, glue: sumW - sumR + sumPhi - eps, budget, spent };
    }

    // ------------------------------------------------------------------ шаг i → i+1: выполняем микро-метод и получаем обратную связь
    applyMethod(methodId) {
      const M = this.model;
      const m = this.D.methods.find((x) => x.id === methodId);
      if (!m || M.done.includes(methodId)) return null;
      const before = {};
      M.cells.forEach((c) => (before[c.id] = { A: c.A, S: c.S, params: { ...c.params } }));
      const touched = [];
      M.cells.forEach((c) => {
        const base = c.parent ? c.parent.id : c.id;
        const eff = m.effects[c.id] != null ? m.effects[c.id] : m.effects[base] != null ? 0.7 * m.effects[base] : 0;
        if (eff > 0) {
          // метод снижает давление времени, критичность и факты — пропорционально эффекту; надёжность растёт (проверено действием)
          c.params.t = U.clamp(c.params.t * (1 - 0.5 * eff), 0.02, 1);
          c.params.y = U.clamp(c.params.y * (1 - 0.6 * eff), 0.02, 1);
          c.params.f = U.clamp(c.params.f * (1 - 0.4 * eff), 0.02, 1);
          c.params.g = U.clamp(c.params.g + 0.1 * eff, 0, 1);
          c.epsilon = Math.max(0.03, c.epsilon - 0.1 * eff);
          touched.push(c.id);
        }
        const side = m.side && m.side[c.id] != null ? m.side[c.id] : m.side && m.side[base] != null ? 0.7 * m.side[base] : 0;
        if (side < 0) {
          c.params.t = U.clamp(c.params.t - 0.4 * side, 0, 1);
          c.params.y = U.clamp(c.params.y - 0.5 * side, 0, 1);
          c.epsilon = Math.min(0.9, c.epsilon + 0.1);
          touched.push(c.id);
        }
      });
      M.done.push(methodId);
      M.iteration += 1;
      // наблюдённые ресурсы r^O: доля бюджета, израсходованная методом сверх плановой доли
      M.rObs = U.clamp(1 - 0.5 * Math.max(0, m.r / (0.35 + 0.65 * M.budget) - 0.5), 0.3, 1);
      this.compute();
      // обратная связь: δ-правило для весов фрактальной формулы — прогноз Â_n подтягивается к измеренному A_n
      const feedback = {};
      const grad = {};
      PARAMS.forEach((k) => (grad[k] = 0));
      touched.forEach((id) => {
        const c = this.cellById(id);
        const err = c.Ahat - c.A;
        PARAMS.forEach((k) => (grad[k] += err * c.params[k] * c.rObj * M.rObs));
      });
      const G0 = Math.max(1, touched.length);
      PARAMS.forEach((k) => {
        feedback[k] = touched.reduce((s, id) => s + this.cellById(id).params[k] - before[id].params[k], 0);
        M.weights[k] = U.clamp(M.weights[k] - (ETA * grad[k]) / G0, 0.02, 1);
      });
      const tot = U.sum(PARAMS.map((k) => M.weights[k]));
      PARAMS.forEach((k) => (M.weights[k] = M.weights[k] / tot));
      this.compute();
      const after = {};
      M.cells.forEach((c) => (after[c.id] = { A: c.A, S: c.S }));
      M.history.push({ method: m.name, methodId, iteration: M.iteration, touched, damage: M.damage, weights: { ...M.weights } });
      return { method: m, touched, before, after, feedback, damage: M.damage, root: M.root };
    }

    // ------------------------------------------------------------------ редактирование ячеек (тренажёр)
    setParam(cellId, key, value) {
      const c = this.cellById(cellId);
      if (!c || !PARAMS.includes(key)) return;
      c.params[key] = U.clamp(value, 0, 1);
      if (key === 'g') c.epsilon = 0.1 + 0.5 * (1 - c.params.g) + (c.blackBox ? 0.2 : 0);
      this.compute();
    }

    /** Углубление: дочерняя ячейка остаётся связанной с родителем (ребро ребёнок → родитель). */
    expand(cellId, name) {
      const M = this.model;
      const parent = this.cellById(cellId);
      if (!parent) return null;
      const n = M.cells.filter((c) => c.parent === parent.id).length + 1;
      const id = cellId + '/' + n;
      const params = {};
      PARAMS.forEach((k) => (params[k] = U.clamp(parent.params[k] * (0.85 + 0.1 * ((n * 37) % 3)), 0.05, 0.98)));
      const cell = { id, tpl: parent.tpl, name, aspect: parent.aspect, params, r: parent.r * 0.6, epsilon: parent.epsilon + 0.05, blackBox: false, evidence: [], children: [], parent: parent.id, depth: parent.depth + 1 };
      M.cells.push(cell);
      parent.children.push(id);
      M.edges.push({ from: id, to: parent.id, w: 0.6 });
      this.compute();
      return cell;
    }

    /** Чёрный ящик: пометить ячейку как непонятное явление (ε растёт). */
    markBlackBox(cellId, flag) {
      const c = this.cellById(cellId);
      if (!c) return;
      c.blackBox = !!flag;
      c.epsilon = 0.1 + 0.5 * (1 - c.params.g) + (c.blackBox ? 0.2 : 0);
      this.compute();
    }

    setBudget(b) {
      this.model.budget = U.clamp(b, 0, 1);
      this.compute();
    }

    aspect(id) {
      return this.D.aspects.find((a) => a.id === id) || this.D.aspects[0];
    }
  }

  BKM.Marsi = Marsi;
  BKM.MARSI = { PARAMS, PARAM_NAMES, COEF, LETTER, V_TARGET, ETA };
})(typeof window !== 'undefined' ? window : globalThis);
