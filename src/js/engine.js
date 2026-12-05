/* БКМ · движок «Картины места».
 * M — место, t — событийная шкала, A/An — аспекты и подъаспекы, K — факты, E — исследования, W — вес,
 * u/Y — влияние связок на смену эпохи, аттракторы — через теорию графов и Марковские цепи, q — ценность исследования. */
(function (root) {
  'use strict';
  const BKM = (root.BKM = root.BKM || {});
  const U = BKM.U;
  const G = BKM.Graph;

  const THETA = 0.14; // порог косинусной близости для ребра K–K
  const C0 = 0.3; // начальный фактор консенсуса для неподтверждённого K
  const TAU_C = 1.5;
  const TAU_D = 0.8;
  const FUNDAMENTAL_W = 0.75;

  // ---------- операции над разреженными векторами (Map<index, weight>) ----------
  const vDot = (a, b) => {
    if (a.size > b.size) return vDot(b, a);
    let s = 0;
    for (const [i, x] of a) {
      const y = b.get(i);
      if (y !== undefined) s += x * y;
    }
    return s;
  };
  const vAddScaled = (a, b, s) => {
    const out = new Map(a);
    for (const [i, y] of b) out.set(i, (out.get(i) || 0) + y * s);
    return out;
  };
  const vNorm = (v) => {
    let n = 0;
    for (const x of v.values()) n += x * x;
    return Math.sqrt(n);
  };
  const vNormalize = (v) => {
    const n = vNorm(v) || 1;
    const out = new Map();
    for (const [i, x] of v) if (x / n > 1e-9) out.set(i, x / n);
    return out;
  };
  const geomMean = (vals) => Math.exp(U.mean(vals.map((v) => Math.log(Math.max(1e-6, U.clamp(v, 0, 1))))));

  /** Косинус между коротким профилем b (например, интересы рецензента) и a, спроецированным на признаки b: насколько a покрывает интересы b. */
  const projectedCosine = (a, b) => {
    let dot = 0;
    let nb = 0;
    let na = 0;
    for (const [i, y] of b) {
      nb += y * y;
      const x = a.get(i) || 0;
      na += x * x;
      dot += x * y;
    }
    return nb > 0 && na > 0 ? U.clamp(dot / Math.sqrt(nb * na), 0, 1) : 0;
  };

  class Engine {
    constructor(data, saved) {
      this.data = data;
      this.knowledge = [];
      this.research = [];
      this.learning = [];
      this.reviewLog = [];
      this.cache = {};
      this._load(data, saved);
      this.applySaved(saved);
      this.rebuild();
    }

    _load(data, saved) {
      for (const f of data.facts) {
        this.knowledge.push({
          id: f.id,
          title: f.title,
          text: f.text,
          tags: f.tags || [],
          aspect: f.aspect,
          an: f.an,
          t0: f.t0,
          t1: f.t1,
          w: { ...f.w },
          g: f.g,
          src: f.src || [],
          origin: 'base',
          author: 'учебная база',
          reviews: [],
          confirmed: f.confirmed || 0,
          history: [],
        });
      }
      if (saved) {
        for (const k of saved.knowledge || []) this.knowledge.push(k);
        this.research = saved.research || [];
        this.learning = saved.learning || [];
        this.reviewLog = saved.reviewLog || [];
      }
    }

    serialize() {
      return {
        version: 1,
        knowledge: this.knowledge.filter((k) => k.origin !== 'base'),
        baseReviews: this.knowledge.filter((k) => k.origin === 'base' && k.reviews.length).map((k) => ({ id: k.id, reviews: k.reviews })),
        research: this.research,
        learning: this.learning,
        reviewLog: this.reviewLog,
      };
    }

    /** Применить сохранённые отзывы к базовым фактам (после _load). */
    applySaved(saved) {
      if (!saved) return;
      for (const b of saved.baseReviews || []) {
        const k = this.knowledge.find((x) => x.id === b.id);
        if (k) k.reviews = b.reviews || [];
      }
    }

    // ------------------------------------------------------------------ сборка
    rebuild() {
      this.cache = {};
      const D = this.data;
      this.anById = new Map(D.ans.map((a) => [a.id, a]));
      this.aspectById = new Map(D.aspects.map((a) => [a.id, a]));
      // 1. корпус: факты K + профили ячеек An
      const docs = this.knowledge.map((k) => ({ text: k.title + '. ' + k.text, tags: k.tags }));
      for (const an of D.ans) docs.push({ text: an.path.join('. ') + '. ' + an.keywords, tags: an.path });
      this.embedder = new BKM.Embedder.TfIdfEmbedder({ thesaurus: D.thesaurus });
      const vecs = this.embedder.fit(docs);
      this.vecK = vecs.slice(0, this.knowledge.length);
      const anBase = vecs.slice(this.knowledge.length);
      // 2. профили An: собственная семантика + центроид членов + обучающие примеры
      this.vecAn = D.ans.map((an, j) => {
        let v = vAddScaled(new Map(), anBase[j], 2.0);
        this.knowledge.forEach((k, i) => {
          if (k.an === an.id) v = vAddScaled(v, this.vecK[i], 1.0);
        });
        for (const ex of this.learning) {
          if (ex.an === an.id) v = vAddScaled(v, this.embedder.transform(ex.text, ex.tags), ex.sign * 1.5);
        }
        return vNormalize(v);
      });
      // 3. матрицы близости: текстовая cosText и «градиентная» sim = 0.6·cosText + 0.4·cos(An_i, An_j) — без жёстких границ
      const n = this.knowledge.length;
      const cos = (a, b) => Math.max(0, this.embedder.cosine(a, b));
      this.simText = Array.from({ length: n }, () => new Float32Array(n));
      this.sim = Array.from({ length: n }, () => new Float32Array(n));
      this.anIndex = this.knowledge.map((k) => Math.max(0, D.ans.findIndex((a) => a.id === k.an)));
      const anN = D.ans.length;
      this.simAnPair = Array.from({ length: anN }, () => new Float32Array(anN));
      for (let a = 0; a < anN; a++) {
        this.simAnPair[a][a] = 1;
        for (let b = a + 1; b < anN; b++) {
          const s = cos(this.vecAn[a], this.vecAn[b]);
          this.simAnPair[a][b] = s;
          this.simAnPair[b][a] = s;
        }
      }
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          const ct = cos(this.vecK[i], this.vecK[j]);
          const s = U.clamp(0.6 * ct + 0.4 * this.simAnPair[this.anIndex[i]][this.anIndex[j]], 0, 1);
          this.simText[i][j] = ct;
          this.simText[j][i] = ct;
          this.sim[i][j] = s;
          this.sim[j][i] = s;
        }
      }
      this.simAn = this.knowledge.map((k, i) => D.ans.map((an, j) => this.embedder.cosine(this.vecK[i], this.vecAn[j])));
      // 4. веса и история
      this.knowledge.forEach((k, i) => {
        k.index = i;
        k.W = this.weightOf(k);
        k.composite = U.hash64([D.place.id, k.t0, k.t1, k.aspect, this.anPath(k).join('>')].join('|'));
        if (!k.history || !k.history.length) k.history = [{ W: k.W, event: 'создание' }];
      });
      // 5. шкала времени
      this.layoutTimeline();
      this.graphEdges = this.semanticEdges(() => true);
    }

    anPath(k) {
      const an = this.anById.get(k.an);
      return an ? an.path : [k.aspect];
    }
    aspectOf(k) {
      return this.aspectById.get(k.aspect) || this.aspectById.get(k.an.split('-')[0]) || this.data.aspects[0];
    }
    kById(id) {
      return this.knowledge.find((k) => k.id === id);
    }

    // ------------------------------------------------------------------ веса W
    consensus(k) {
      let conf = k.confirmed || 0;
      let disp = 0;
      for (const r of k.reviews || []) {
        if (r.decision === 'confirm') conf += r.weight;
        else if (r.decision === 'dispute') disp += r.weight;
      }
      const s = conf - disp;
      const c = s >= 0 ? C0 + (1 - C0) * Math.tanh(s / TAU_C) : C0 * Math.exp(s / TAU_D);
      return { c, conf, disp };
    }

    weightOf(k) {
      const base = geomMean([k.w.M, k.w.t, k.w.A, k.w.An]) * k.g;
      return U.clamp(base * this.consensus(k).c, 0, 1);
    }

    statusOf(k) {
      const { conf, disp } = this.consensus(k);
      if (disp > conf && disp > 0) return { id: 'disputed', label: 'оспорен', color: '#e05a5c' };
      if (k.W >= FUNDAMENTAL_W) return { id: 'fundamental', label: 'фундаментальный', color: '#5fbf6f' };
      if (conf > 0) return { id: 'checking', label: 'проверяется', color: '#e3c04b' };
      return { id: 'new', label: 'новый', color: '#9aa3b2' };
    }

    // ------------------------------------------------------------------ шкала времени t
    layoutTimeline() {
      const segs = this.data.epochs.map((e) => ({ ...e }));
      const now = this.data.NOW;
      segs.forEach((s) => {
        s.members = this.knowledge.filter((k) => k.t0 <= s.t1 && k.t1 >= s.t0 - 1e-9 && k.t0 <= now);
        // плотность событий: рождения K в сегменте + четверть веса «живых» K, начавшихся раньше
        s.births = s.members.filter((k) => k.t0 >= s.t0 - 1e-9).length;
        s.events = s.births + 0.25 * (s.members.length - s.births);
      });
      // ширина эпохи ∝ (плотность событий)^0.85 с минимумом minW; «наполнение воды»: зажатые эпохи фиксируются, остаток делится между остальными
      const minW = 0.075;
      const raw = segs.map((s) => Math.pow(Math.max(1, s.events), 0.85));
      const fixed = new Set();
      let widths = raw.map((w) => w / U.sum(raw));
      for (let it = 0; it < segs.length + 2; it++) {
        const rest = raw.filter((_, i) => !fixed.has(i));
        const remaining = 1 - fixed.size * minW;
        const total = U.sum(rest) || 1;
        widths = raw.map((w, i) => (fixed.has(i) ? minW : (remaining * w) / total));
        const newly = widths.findIndex((w, i) => !fixed.has(i) && w < minW);
        if (newly < 0) break;
        fixed.add(newly);
      }
      const sum = widths.reduce((a, b) => a + b, 0);
      let x = 0;
      segs.forEach((s, i) => {
        s.x0 = x;
        s.x1 = i === segs.length - 1 ? 1 : x + widths[i] / sum;
        x = s.x1;
        s.i = i;
      });
      this.segments = segs;
      this.knowledge.forEach((k) => {
        k.xa = this.timeToX(k.t0);
        k.xb = k.t1 === k.t0 ? k.xa : this.timeToX(k.t1);
      });
    }

    segmentOf(t) {
      const segs = this.segments;
      for (let i = 0; i < segs.length; i++) if (t >= segs[i].t0 && t <= segs[i].t1) return segs[i];
      return t < segs[0].t0 ? segs[0] : segs[segs.length - 1];
    }

    /** Время → нормированная координата x ∈ [0,1] на событийной шкале. */
    timeToX(t) {
      const s = this.segmentOf(t);
      let u;
      if (s.log) {
        const a = Math.log(Math.max(1, Math.abs(s.t0)));
        const b = Math.log(Math.max(1, Math.abs(s.t1)));
        const v = Math.log(Math.max(1, Math.abs(t)));
        u = (v - b) / (a - b);
      } else {
        u = (t - s.t0) / (s.t1 - s.t0);
      }
      u = U.clamp(u, 0, 1);
      return s.x0 + u * (s.x1 - s.x0);
    }

    xToTime(x) {
      x = U.clamp(x, 0, 1);
      const s = this.segments.find((sg) => x >= sg.x0 && x <= sg.x1) || this.segments[this.segments.length - 1];
      const u = (x - s.x0) / (s.x1 - s.x0 || 1);
      if (s.log) {
        const a = Math.log(Math.max(1, Math.abs(s.t0)));
        const b = Math.log(Math.max(1, Math.abs(s.t1)));
        return -Math.exp(b + u * (a - b));
      }
      return s.t0 + u * (s.t1 - s.t0);
    }

    epochAt(x) {
      const s = this.segments.find((sg) => x >= sg.x0 && x <= sg.x1) || this.segments[this.segments.length - 1];
      return s.i;
    }

    /** Выделенные отрезки на t: множества K с близкими весами (полосы W шириной band) и занятый ими
     * промежуток событийной шкалы — от рождения первого факта группы до конца последнего. */
    wSegments(band = 0.2) {
      const nBands = Math.round(1 / band);
      const groups = new Map();
      this.knowledge.forEach((k) => {
        const b = Math.min(nBands - 1, Math.max(0, Math.floor(k.W / band)));
        if (!groups.has(b)) groups.set(b, []);
        groups.get(b).push(k);
      });
      return [...groups.entries()]
        .sort((a, b) => b[0] - a[0])
        .map(([b, ks]) => {
          // непрерывные части отрезка: пересекающиеся и почти соприкасающиеся интервалы жизни K склеиваются
          const iv = ks.map((k) => [k.xa, k.xb]).sort((p, q) => p[0] - q[0]);
          const runs = [];
          iv.forEach(([a, c]) => {
            const last = runs[runs.length - 1];
            if (last && a <= last[1] + 0.004) last[1] = Math.max(last[1], c);
            else runs.push([a, c]);
          });
          return {
            b,
            lo: +(b * band).toFixed(2),
            hi: +((b + 1) * band).toFixed(2),
            ks,
            meanW: U.mean(ks.map((k) => k.W)),
            t0: Math.min(...ks.map((k) => k.t0)),
            t1: Math.max(...ks.map((k) => k.t1)),
            xa: runs[0][0],
            xb: runs[runs.length - 1][1],
            runs,
          };
        });
    }

    /** Отрезок, выделенный для состояния эпохи e: полоса весов, в которой лежит большинство узлов ядра аттрактора. */
    wSegmentOf(e, band = 0.2) {
      const lanes = this.wSegments(band);
      const attr = this.attractor(e);
      const nBands = Math.round(1 / band);
      const count = new Map();
      attr.community.forEach((id) => {
        const k = this.kById(id);
        if (!k) return;
        const b = Math.min(nBands - 1, Math.max(0, Math.floor(k.W / band)));
        count.set(b, (count.get(b) || 0) + 1);
      });
      let best = null;
      count.forEach((n, b) => {
        if (!best || n > best.n) best = { b, n };
      });
      return { lanes, current: best ? lanes.find((l) => l.b === best.b) || null : null, coreInBand: best ? best.n : 0, coreSize: attr.community.length };
    }

    /** Активация узла K при положении курсора x: 0.25·«жив» + 0.75·«вспышка» у времени рождения. */
    activation(k, x) {
      const d = x < k.xa ? k.xa - x : x > k.xb ? x - k.xb : 0;
      const alive = Math.exp(-Math.pow(d / 0.03, 2));
      const glow = Math.exp(-Math.pow((x - k.xa) / 0.05, 2));
      return U.clamp(0.25 * alive + 0.75 * glow, 0, 1);
    }

    /** Доля отрезка жизни K, приходящаяся на эпоху e (вес принадлежности). */
    membership(k, e) {
      const s = this.segments[e];
      const len = Math.max(1e-9, k.xb - k.xa);
      const ov = Math.max(0, Math.min(k.xb, s.x1) - Math.max(k.xa, s.x0));
      if (k.xb - k.xa < 1e-9) return x_in(k.xa, s) ? 1 : 0;
      return U.clamp(ov / len, 0, 1);
    }

    epochMembers(e) {
      const s = this.segments[e];
      return this.knowledge.filter((k) => k.t0 <= s.t1 && k.t1 >= s.t0);
    }

    // ------------------------------------------------------------------ графы
    semanticEdges(filter) {
      const n = this.knowledge.length;
      const pairs = [];
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          const s = this.sim[i][j];
          if (s >= THETA && filter(i) && filter(j)) pairs.push({ a: i, b: j, w: Math.pow(s, 1.5) });
        }
      }
      return pairs;
    }

    /** Аттрактор эпохи: кластер K с максимальной плотностью связей, кластеризацией и PageRank (цепь Маркова). excludeIdx — оценка без узла. */
    attractor(e, excludeIdx) {
      const key = 'attr' + e + (excludeIdx == null ? '' : 'x' + excludeIdx);
      if (this.cache[key]) return this.cache[key];
      const local = this.epochMembers(e).filter((k) => k.index !== excludeIdx);
      const idx = local.map((k) => k.index);
      const pos = new Map(idx.map((v, i) => [v, i]));
      const n = idx.length;
      const mem = local.map((k) => this.membership(k, e));
      // рёбра взвешены принадлежностью K эпохе: «живые» в эпоху факты важнее давно родившихся
      const adjFull = G.buildAdj(
        n,
        this.semanticEdges((i) => pos.has(i)).map(({ a, b, w }) => ({ a: pos.get(a), b: pos.get(b), w: w * mem[pos.get(a)] * mem[pos.get(b)] }))
      );
      const pr = G.pagerank(n, adjFull, {
        damping: 0.85,
        // персонализированная цепь Маркова: блуждание «возвращается» к фактам, родившимся или живущим в эту эпоху
        teleport: Float64Array.from(mem, (m) => 0.05 + m),
      });
      const cc = G.clustering(n, adjFull);
      const comm = G.louvain(n, adjFull, { seed: 7 + e });
      const groups = new Map();
      local.forEach((k, i) => {
        if (!groups.has(comm[i])) groups.set(comm[i], []);
        groups.get(comm[i]).push(i);
      });
      let best = null;
      for (const [, list] of groups) {
        if (list.length < 2) continue;
        const inSet = new Set(list);
        let internal = 0;
        let deg = 0;
        for (const i of list) {
          for (const [j, w] of adjFull[i]) {
            deg += w;
            if (inSet.has(j)) internal += w;
          }
        }
        const density = deg > 0 ? internal / deg : 0;
        const prShare = list.reduce((s, i) => s + pr[i], 0);
        const meanCc = list.reduce((s, i) => s + cc[i], 0) / list.length;
        const meanMem = list.reduce((s, i) => s + mem[i], 0) / list.length;
        // «устойчивый аттрактор»: доля стационарного распределения (центральность) × плотность внутренних связей × кластеризация × принадлежность эпохе
        const score = prShare * density * (0.35 + meanCc) * (0.2 + 0.8 * meanMem);
        if (!best || score > best.score) best = { list, density, prShare, meanCc, meanMem, score, internal: internal / 2 };
      }
      if (!best) best = { list: [0], density: 0, prShare: pr[0] || 1, meanCc: 0, meanMem: mem[0] || 0, score: 0, internal: 0 };
      const set = new Set(best.list);
      const escape = G.escapeProbability(best.list, adjFull, pr);
      // устойчивость к малым возмущениям: зашумляем веса ребер на ±15% и повторяем кластеризацию
      const rng = U.rng(99 + e);
      const noisy = [];
      for (let i = 0; i < n; i++) for (const [j, w] of adjFull[i]) if (i < j) noisy.push({ a: i, b: j, w: w * (0.85 + 0.3 * rng()) });
      const comm2 = G.louvain(n, G.buildAdj(n, noisy), { seed: 3 + e });
      const set2 = new Set();
      const c2of = comm2[best.list[0]];
      local.forEach((k, i) => {
        if (comm2[i] === c2of) set2.add(i);
      });
      const inter = [...set].filter((i) => set2.has(i)).length;
      const stability = (inter * 2) / (set.size + set2.size);
      const ranked = best.list
        .map((i) => ({ k: local[i], pr: pr[i] / Math.max(1e-9, Math.max(...pr)), cc: cc[i] }))
        .sort((a, b) => b.pr - a.pr);
      const result = {
        epoch: e,
        members: local,
        memberIdx: idx,
        community: ranked.map((r) => r.k.id),
        core: ranked.slice(0, 6).map((r) => r.k.id),
        ranked,
        density: best.density,
        clustering: best.meanCc,
        membership: best.meanMem,
        pagerankShare: best.prShare,
        score: best.score,
        persistence: 1 - escape.pOut,
        pOut: escape.pOut,
        stability,
        pr: local.map((k, i) => pr[i]),
        comm: local.map((k, i) => comm[i]),
        adj: adjFull,
      };
      this.cache[key] = result;
      return result;
    }

    // ------------------------------------------------------------------ состояние и переходы эпох (Y, u)
    stateVector(e) {
      let S = new Map();
      for (const k of this.epochMembers(e)) {
        const m = this.membership(k, e);
        if (m <= 0) continue;
        S = vAddScaled(S, this.vecK[k.index], m * k.W);
      }
      return S;
    }

    /** Переход M из эпохи e в e+1: Y — величина изменения состояния, u_k — доля вклада связки An+K. */
    transition(e) {
      const key = 'tr' + e;
      if (this.cache[key]) return this.cache[key];
      const S0 = this.stateVector(e);
      const S1 = this.stateVector(e + 1);
      const delta = vAddScaled(S1, S0, -1);
      const Y = vNorm(delta);
      const Y2 = Math.max(1e-12, Y * Y);
      const set = new Set([...this.epochMembers(e), ...this.epochMembers(e + 1)]);
      const bundles = [];
      for (const k of set) {
        const d = this.membership(k, e + 1) - this.membership(k, e);
        if (Math.abs(d) < 1e-6) continue;
        const u = (d * k.W * vDot(this.vecK[k.index], delta)) / Y2;
        bundles.push({ k, u, delta: d });
      }
      bundles.sort((a, b) => Math.abs(b.u) - Math.abs(a.u));
      const byAn = new Map();
      for (const b of bundles) {
        const name = this.anPath(b.k).slice(-1)[0];
        const aspect = this.aspectOf(b.k).name;
        const keyA = aspect + ' · ' + name;
        const cur = byAn.get(keyA) || { an: keyA, aspect, u: 0, items: [] };
        cur.u += b.u;
        cur.items.push(b);
        byAn.set(keyA, cur);
      }
      const anList = [...byAn.values()].sort((a, b) => Math.abs(b.u) - Math.abs(a.u));
      const result = { from: e, to: e + 1, Y, Yrel: Y / Math.max(1e-12, vNorm(S0) + vNorm(S1)), bundles, byAn: anList, sumU: bundles.reduce((s, b) => s + b.u, 0) };
      this.cache[key] = result;
      return result;
    }

    // ------------------------------------------------------------------ аттрактор относительно настоящего
    present() {
      const key = 'present';
      if (this.cache[key]) return this.cache[key];
      const n = this.knowledge.length;
      const now = this.data.NOW;
      const isNow = this.knowledge.map((k) => k.t1 >= now - 2 && k.t0 <= now);
      const edges = [];
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          if (i === j) continue;
          const ki = this.knowledge[i];
          const kj = this.knowledge[j];
          if (ki.t0 >= kj.t0) continue; // ребро идёт из более позднего к более раннему
          const s = this.sim[i][j];
          if (s < THETA) continue;
          const dx = Math.abs(kj.xa - ki.xa);
          const w = Math.pow(s, 1.5) * Math.exp(-dx / 0.35);
          edges.push({ a: j, b: i, w }); // из j (позднее) в i (раньше)
        }
      }
      const adj = Array.from({ length: n }, () => new Map());
      for (const { a, b, w } of edges) if (w > 0) adj[a].set(b, (adj[a].get(b) || 0) + w);
      const teleport = new Float64Array(n);
      const cnt = isNow.filter(Boolean).length || 1;
      isNow.forEach((v, i) => {
        if (v) teleport[i] = 1 / cnt;
      });
      const infl = G.pagerank(n, adj, { damping: 0.55, teleport });
      const total = infl.reduce((a, b) => a + b, 0);
      const past = this.knowledge.map((k, i) => ({ k, influence: infl[i] / total, isNow: isNow[i] }));
      const ranking = past.filter((p) => !p.isNow).sort((a, b) => b.influence - a.influence);
      const presentNodes = past.filter((p) => p.isNow).sort((a, b) => b.influence - a.influence);
      const result = { influence: infl, normalized: past.map((p) => p.influence), ranking, presentNodes, edges };
      this.cache[key] = result;
      return result;
    }

    // ------------------------------------------------------------------ ценность исследования q
    /**
     * Плоскости ценности q. Сейчас реализована только плоскость содержания (content).
     * Плоскость навыков и методов работы ученика (skills) зарезервирована на будущее:
     * чтобы подключить её, нужно зарегистрировать объект с методом score(ctx) и задать weight > 0.
     */
    static get Q_PLANES() {
      return {
        content: { weight: 1.0, score: (ctx) => ctx.content },
        skills: { weight: 0, score: null, reserved: true, note: 'Плоскость навыков и методов: фундамент заложен, реализация — в будущем' },
      };
    }

    /** Оценить исследование (набор новых K) в эпохе e: сшивание кластеров, усиление ядра аттрактора, связь с настоящим. */
    evaluateResearch(kIds) {
      const ks = kIds.map((id) => this.kById(id)).filter(Boolean);
      if (!ks.length) return null;
      const k = ks[0];
      const e = this.segmentOf(k.t0).i;
      const attr = this.attractor(e);
      const without = this.attractor(e, k.index);
      const n = this.knowledge.length;
      const isNew = (i) => ks.some((x) => x.index === i);
      const after = this.semanticEdges(() => true);
      const before = after.filter(({ a, b }) => !isNew(a) && !isNew(b));
      const adjBefore = G.buildAdj(n, before);
      const adjAfter = G.buildAdj(n, after);
      const effBefore = G.globalEfficiency(n, adjBefore);
      const effAfter = G.globalEfficiency(n, adjAfter);
      const compBefore = new Set(G.components(n, adjBefore)).size;
      const compAfter = new Set(G.components(n, adjAfter)).size;
      const stitched = Math.max(0, compBefore - compAfter);
      const bc = G.betweenness(n, adjAfter);
      const maxBc = Math.max(1e-9, ...bc);
      const degree = adjAfter[k.index] ? [...adjAfter[k.index].values()].reduce((s, w) => s + w, 0) : 0;
      const maxDeg = Math.max(1e-9, ...adjAfter.map((nb) => [...nb.values()].reduce((s, w) => s + w, 0)));
      const pr = attr.pr;
      const posK = attr.members.findIndex((m) => m.index === k.index);
      const maxPr = Math.max(1e-9, ...pr);
      const commSet = new Set(attr.community.map((id) => this.kById(id).index));
      const present = this.present();
      const maxInfl = Math.max(1e-9, ...present.ranking.map((p) => p.influence));
      let maxSim = 0;
      let nearest = null;
      for (const other of this.knowledge) {
        if (ks.some((x) => x.id === other.id)) continue;
        const s = this.simText[k.index][other.index];
        if (s > maxSim) {
          maxSim = s;
          nearest = other;
        }
      }
      const dEff = effAfter - effBefore;
      // сшивание: сколько компонент связности соединил K + рост глобальной эффективности + доля посредничества
      const bridgeRaw = U.clamp(0.45 * Math.min(1, stitched / 2) + 30 * dEff + 0.35 * (bc[k.index] / maxBc), 0, 1);
      // ядро: рост счёта аттрактора после добавления K + доля PageRank внутри аттрактора + связность
      const gain = without.score > 0 ? Math.max(0, attr.score - without.score) / without.score : 0;
      const coreRaw = U.clamp(0.4 * Math.min(1, gain / 0.25) + 0.35 * (posK >= 0 ? pr[posK] / maxPr : 0) + 0.25 * Math.min(1, degree / (0.5 * maxDeg)), 0, 1);
      const presentRaw = U.clamp(present.normalized[k.index] / maxInfl, 0, 1);
      const content = U.clamp(0.45 * bridgeRaw + 0.35 * coreRaw + 0.2 * presentRaw, 0, 1);
      const planes = Engine.Q_PLANES;
      let num = 0;
      let den = 0;
      const breakdown = [];
      for (const [name, plane] of Object.entries(planes)) {
        if (plane.reserved) {
          breakdown.push({ plane: name, weight: plane.weight, score: null, note: plane.note });
          continue;
        }
        num += plane.weight * plane.score({ content });
        den += plane.weight;
        breakdown.push({ plane: name, weight: plane.weight, score: content });
      }
      return {
        q: den > 0 ? num / den : 0,
        bridge: bridgeRaw,
        core: coreRaw,
        present: presentRaw,
        novelty: 1 - maxSim,
        nearest: nearest ? { id: nearest.id, title: nearest.title, sim: maxSim } : null,
        dEff,
        effBefore,
        effAfter,
        stitched,
        compBefore,
        compAfter,
        attractorGain: gain,
        degree,
        betweenness: bc[k.index] / maxBc,
        inAttractor: commSet.has(k.index),
        epoch: e,
        planes: breakdown,
        kIds: ks.map((x) => x.id),
      };
    }

    // ------------------------------------------------------------------ добавление знаний и peer-review
    addKnowledge(rec) {
      const k = {
        id: rec.id || 'k-' + U.uuid(),
        title: rec.title,
        text: rec.text,
        tags: rec.tags || [],
        aspect: rec.aspect,
        an: rec.an,
        t0: rec.t0,
        t1: rec.t1 == null ? rec.t0 : rec.t1,
        w: { ...rec.w },
        g: rec.g == null ? 0.5 : rec.g,
        src: rec.src || [],
        origin: rec.origin || 'student',
        author: rec.author || 'вы',
        reviews: rec.reviews || [],
        confirmed: 0,
        history: [],
        lat: rec.lat,
        lon: rec.lon,
      };
      this.knowledge.push(k);
      this.rebuild();
      return k;
    }

    addReview(kId, review) {
      const k = this.kById(kId);
      if (!k) return null;
      k.reviews.push(review);
      const before = k.W;
      k.W = this.weightOf(k);
      k.history.push({ W: k.W, event: review.decision === 'confirm' ? 'подтверждение' : 'оспаривание', by: review.reviewer, delta: k.W - before });
      this.cache = {};
      this.reviewLog.push({ kId, ...review, ts: Date.now(), delta: k.W - before, W: k.W });
      return { before, after: k.W, status: this.statusOf(k) };
    }

    /** Проверка согласованности K с подтверждённой базой: противоречие по времени (то же событие, другая дата) или отрицание проверенного факта. */
    checkConsistency(k) {
      const issues = [];
      const base = this.knowledge.filter((o) => o !== k && o.origin === 'base');
      const negated = /(никогда|не было|не бывает|не существовало|миф|вымысел)/i.test(k.text);
      let bestSupport = null;
      for (const o of base) {
        const s = this.simText[k.index] ? this.simText[k.index][o.index] : 0;
        const sameCell = o.an === k.an;
        if (s < 0.3 && !sameCell) continue;
        const dx = Math.abs(o.xa - k.xa);
        const yearHit = o.t0 > -10000 && new RegExp('(^|[^\\d])' + Math.abs(Math.round(o.t0)) + '([^\\d]|$)').test(k.text);
        if (negated) {
          issues.push({ type: 'negation', withId: o.id, withTitle: o.title, sim: s, note: `Факт отрицает уже подтверждённое знание «${o.title}»` });
        } else if (dx > 0.12 && (yearHit || s >= 0.5)) {
          issues.push({ type: 'time', withId: o.id, withTitle: o.title, sim: s, note: `Похожий факт «${o.title}» относится к другому времени (${U.formatYear(o.t0)})` });
        } else if (!bestSupport || s > bestSupport.sim) {
          bestSupport = { id: o.id, title: o.title, sim: s };
        }
      }
      return { issues, support: bestSupport };
    }

    /** Симуляция peer-review: ученик-рецензент проверяет K своим исследованием (детерминированно по seed). */
    simulateReview(kId, reviewerId) {
      const k = this.kById(kId);
      const r = this.data.reviewers.find((x) => x.id === reviewerId) || this.data.reviewers[0];
      if (!k || !r) return null;
      const v = this.embedder.transform(r.keywords, []);
      const affinity = projectedCosine(this.vecK[k.index], v);
      const { issues, support } = this.checkConsistency(k);
      const contradiction = issues.length > 0 ? 1 : 0;
      const supportVal = support ? support.sim : 0;
      const rng = U.rng(U.hash32(k.id + r.id + ':' + k.reviews.length));
      // пристрастие рецензента: интерес к теме (affinity) и строгость (rigor); факт: надёжность g, опора на базу, противоречия
      const logitConfirm = 7 * (affinity - 0.06) + 5 * (supportVal - 0.28) + 2.5 * (k.g - 0.5) - 2.5 * (r.rigor - 0.5) - 0.8 - 5 * contradiction;
      const logitDispute = 7 * contradiction + 2.5 * (0.5 - k.g) - 3 * affinity + 1.5 * (r.rigor - 0.5) - 3.2;
      let pConfirm = U.sigmoid(logitConfirm);
      let pDispute = U.sigmoid(logitDispute);
      if (pConfirm + pDispute > 1) {
        pConfirm /= pConfirm + pDispute;
        pDispute = 1 - pConfirm;
      }
      const roll = rng();
      let decision;
      if (roll < pDispute) decision = 'dispute';
      else if (roll < pDispute + pConfirm) decision = 'confirm';
      else decision = 'skip';
      let note;
      if (decision === 'confirm') {
        note = support
          ? `Моё исследование перекликается с «${support.title}» — подтверждаю.`
          : 'Тема мне знакома, противоречий не вижу — подтверждаю.';
      } else if (decision === 'dispute') {
        note = issues.length
          ? issues[0].note + '. Оспариваю.'
          : 'Нет ни источника, ни опоры на уже проверенные факты — оспариваю.';
      } else {
        note = 'Это вне темы моих исследований — пропускаю.';
      }
      return { decision, note, weight: decision === 'skip' ? 0 : r.g, reviewer: r.name, reviewerId: r.id, affinity, issues, pConfirm, pDispute };
    }

    // ------------------------------------------------------------------ обучение системы на решениях ученика
    learn(an, text, tags, sign) {
      this.learning.push({ an, text, tags: tags || [], sign });
      this.rebuild();
    }

    // ------------------------------------------------------------------ «ИИ-ассистент»: разложение исследования E
    propose(text, meta = {}) {
      const D = this.data;
      const clean = String(text || '').trim();
      const firstLine = clean.split(/\n/).map((s) => s.trim()).find((s) => s.length > 0) || '';
      const firstSentence = (clean.replace(/\s+/g, ' ').match(/^[^.!?]{10,}?[.!?](\s|$)/) || ['', clean.slice(0, 90)])[0].trim();
      let title = meta.title || (firstLine.length <= 90 ? firstLine : firstSentence);
      if (title.length > 90) title = title.slice(0, 87) + '…';
      const vec = this.embedder.transform(title + '. ' + clean, meta.tags || []);
      const anScores = D.ans.map((an, j) => this.embedder.cosine(vec, this.vecAn[j]));
      const order = U.argsort(Array.from(anScores));
      const top = anScores[order[0]] || 0;
      const second = anScores[order[1]] || 0;
      const anConf = U.clamp(0.45 + 0.5 * (top - second) + top, 0.2, 0.98);
      const an = D.ans[order[0]];
      const aspect = D.aspects.find((a) => a.name === an.path[0]) || D.aspects[0];
      const years = extractYears(clean);
      const t0 = meta.t0 != null ? meta.t0 : years.t0;
      const t1 = meta.t1 != null ? meta.t1 : meta.t0 != null ? meta.t0 : years.t1 != null ? years.t1 : years.t0;
      const tConf = meta.t0 != null ? meta.tConf == null ? 0.9 : meta.tConf : years.confidence;
      const placeHit = /(афин|акропол|аттик|пире|лаврион|ликавит|пникс|керамик|парфенон|эрехтей|панафин|марафон|саламин)/i.test(clean) || meta.placeHit;
      const mConf = placeHit ? 0.95 : 0.4;
      const links = [];
      this.knowledge.forEach((o, i) => {
        const s = this.embedder.cosine(vec, this.vecK[i]);
        if (s >= 0.25) links.push({ id: o.id, title: o.title, sim: s });
      });
      links.sort((a, b) => b.sim - a.sim);
      const maxSim = links.length ? links[0].sim : 0;
      return {
        title,
        statement: clean.length > 600 ? clean.slice(0, 597) + '…' : clean,
        text: clean,
        tags: meta.tags || [],
        M: { place: D.place, confidence: mConf },
        t: { t0, t1, confidence: tConf, yearsFound: years.list },
        A: { aspectId: aspect.id, name: aspect.name, confidence: anConf },
        An: { anId: an.id, path: an.path, confidence: anConf, alternatives: order.slice(0, 3).map((j) => ({ an: D.ans[j], score: anScores[j] })) },
        K: { title },
        links: links.slice(0, 6),
        w: { M: mConf, t: tConf, A: Math.min(0.98, anConf + 0.1), An: anConf },
        g: meta.g == null ? (/источник|вikip|вики|по данным|encyclop|doi|книга/i.test(clean) ? 0.7 : 0.5) : meta.g,
        novelty: 1 - maxSim,
        duplicateOf: maxSim >= 0.6 ? links[0] : null,
        lat: meta.lat,
        lon: meta.lon,
      };
    }
  }

  function x_in(x, s) {
    return x >= s.x0 - 1e-9 && x <= s.x1 + 1e-9;
  }

  const ROMAN = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
  function romanToInt(s) {
    let v = 0;
    for (let i = 0; i < s.length; i++) {
      const a = ROMAN[s[i]] || 0;
      const b = ROMAN[s[i + 1]] || 0;
      v += a < b ? -a : a;
    }
    return v;
  }
  const ROMAN_RE = 'X(?:X(?:I|V|X)?|I(?:I|I|V|X)?|V(?:I{0,3}|X)?)?|I(?:I|I|V|X)?|V(?:I{0,3})?';
  const BC_RE = '(?:до\\s*н\\.?\\s*э\\.?)';

  /** Извлечение дат из текста исследования: сначала заголовок (первая строка), затем основной текст. */
  function extractYears(text) {
    const norm = (s) => s.replace(/−/g, '-').replace(/–/g, '-');
    const scan = (src) => {
      const list = [];
      const t = norm(src);
      let m;
      const hasBcAfter = (pos) => new RegExp('^\\s*' + BC_RE, 'i').test(t.slice(pos, pos + 14));
      // \b в JS без флага u не работает для кириллицы — используем негативный опережающий просмотр
      const UNIT = 'г(?:одах|оду|ода|од|г)?(?![а-яёa-z])\\.?';
      // интервал: «480–479 гг.», «447–438 до н.э.» — обязательна единица или «до н.э.» после второго числа
      const reRange = new RegExp('(\\d{1,4})\\s*-\\s*(\\d{1,4})\\s*(?:(' + UNIT + ')|(' + BC_RE + '))', 'gi');
      while ((m = reRange.exec(t))) {
        const a = parseInt(m[1], 10);
        const b = parseInt(m[2], 10);
        const bc = !!m[4] || hasBcAfter(m.index + m[0].length);
        list.push({ a: bc ? -Math.max(a, b) : Math.min(a, b), b: bc ? -Math.min(a, b) : Math.max(a, b), range: true });
      }
      // одиночный год: «490 г. до н.э.», «в 1834 году», «около 420 года»
      const reSingle = new RegExp('(\\d{1,4})\\s*' + UNIT + '\\s*(' + BC_RE + ')?', 'gi');
      while ((m = reSingle.exec(t))) {
        const y = parseInt(m[1], 10);
        const bc = !!m[2] || hasBcAfter(m.index + m[0].length);
        list.push({ a: bc ? -y : y, b: bc ? -y : y, range: false });
      }
      // век: «V век до н.э.», «5-й век»
      const reCentury = new RegExp('(^|[^а-яёa-z])(' + ROMAN_RE + '|\\d{1,2})(?:-?м|-?й|-?го)?\\s*век(?:а|е|у|ами|ах)?\\s*(' + BC_RE + ')?', 'gi');
      while ((m = reCentury.exec(t))) {
        const raw = m[2];
        const c = /^\d/.test(raw) ? parseInt(raw, 10) : romanToInt(raw.toUpperCase());
        if (c >= 1 && c <= 21) {
          const center = c * 100 - 50;
          const bc = !!m[3] || hasBcAfter(m.index + m[0].length);
          list.push({ a: bc ? -center : center, b: bc ? -center : center, range: false, century: true });
        }
      }
      // четырёхзначный год без единицы: «1687», «2004»
      const bare = /(?<![\d-])(1[0-9]{3}|20[0-2]\d)(?![\d])/g;
      while ((m = bare.exec(t))) list.push({ a: parseInt(m[1], 10), b: parseInt(m[1], 10), range: false, bare: true });
      // табличная запись «-330;…» / «-447,…» — год до н.э. со знаком минус в начале поля
      const negCell = /(^|;|,)\s*-(\d{1,4})(?=;|,|\s|$)/gm;
      while ((m = negCell.exec(t))) {
        const y = parseInt(m[2], 10);
        list.push({ a: -y, b: -y, range: false, negative: true });
      }
      return list;
    };
    const lines = String(text).split(/\n/);
    const title = lines.find((s) => s.trim().length > 0) || '';
    const rest = lines.slice(lines.indexOf(title) + 1).join('\n');
    const titleList = scan(title);
    const restList = scan(rest);
    const list = [...titleList, ...restList];
    if (!list.length) return { t0: null, t1: null, confidence: 0.2, list: [] };
    const fromTitle = titleList.length > 0;
    const best = (fromTitle ? titleList : restList).find((x) => x.range) || (fromTitle ? titleList : restList)[0];
    const vague = /около|примерно|приблизительно|~/.test(text);
    const confidence = U.clamp((best.century ? 0.45 : vague ? 0.65 : best.range ? 0.85 : 0.9) + (fromTitle ? 0.08 : 0), 0, 1);
    return { t0: best.a, t1: best.b, confidence, list, fromTitle };
  }

  BKM.Engine = Engine;
  Engine.extractYears = extractYears;
  BKM.VEC = { vDot, vAddScaled, vNorm, vNormalize };
  BKM.CONST = { THETA, C0, FUNDAMENTAL_W };
})(typeof window !== 'undefined' ? window : globalThis);
