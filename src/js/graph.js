/* БКМ · теория графов и Марковские цепи: PageRank (стационарное распределение случайного блуждания),
 * взвешенный коэффициент кластеризации, сообщества (Лувен), связность, центральность, «убегание» из кластера. */
(function (root) {
  'use strict';
  const BKM = (root.BKM = root.BKM || {});
  const G = {};

  /** Построить списки смежности. pairs: [{a, b, w}]. */
  G.buildAdj = function (n, pairs) {
    const adj = Array.from({ length: n }, () => new Map());
    for (const { a, b, w } of pairs) {
      if (a === b || !(w > 0)) continue;
      adj[a].set(b, (adj[a].get(b) || 0) + w);
      adj[b].set(a, (adj[b].get(a) || 0) + w);
    }
    return adj;
  };

  /**
   * PageRank = стационарное распределение цепи Маркова с телепортацией.
   * opts.teleport — персонализированный вектор (Float64Array, суммируется в 1); иначе равномерный.
   */
  G.pagerank = function (n, adj, opts = {}) {
    const d = opts.damping == null ? 0.85 : opts.damping;
    const eps = opts.eps == null ? 1e-10 : opts.eps;
    const maxIter = opts.maxIter == null ? 500 : opts.maxIter;
    let teleport = opts.teleport;
    if (!teleport) {
      teleport = new Float64Array(n).fill(1 / Math.max(1, n));
    } else {
      const s = teleport.reduce((a, b) => a + b, 0);
      if (s <= 0) teleport = new Float64Array(n).fill(1 / Math.max(1, n));
      else teleport = Float64Array.from(teleport, (x) => x / s);
    }
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) for (const w of adj[i].values()) out[i] += w;
    let pr = new Float64Array(n).fill(1 / Math.max(1, n));
    const next = new Float64Array(n);
    for (let it = 0; it < maxIter; it++) {
      let dangling = 0;
      for (let i = 0; i < n; i++) if (out[i] === 0) dangling += pr[i];
      for (let j = 0; j < n; j++) next[j] = 0;
      for (let i = 0; i < n; i++) {
        if (out[i] === 0) continue;
        const share = (pr[i] * d) / out[i];
        for (const [j, w] of adj[i]) next[j] += share * w;
      }
      let sum = 0;
      for (let j = 0; j < n; j++) {
        next[j] += (1 - d) * teleport[j] + d * dangling * teleport[j];
        sum += next[j];
      }
      for (let j = 0; j < n; j++) next[j] /= sum || 1;
      let diff = 0;
      for (let j = 0; j < n; j++) diff += Math.abs(next[j] - pr[j]);
      pr = next.slice();
      if (diff < eps) break;
    }
    return pr;
  };

  /** Взвешенный коэффициент кластеризации (веса нормированы на максимум в узле). */
  G.clustering = function (n, adj) {
    const C = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const nb = [...adj[i].keys()];
      const k = nb.length;
      if (k < 2) continue;
      let mx = 0;
      for (const w of adj[i].values()) mx = Math.max(mx, w);
      if (mx <= 0) continue;
      let tri = 0;
      for (let a = 0; a < k; a++) {
        for (let b = a + 1; b < k; b++) {
          const wab = adj[nb[a]].get(nb[b]);
          if (wab === undefined) continue;
          const x = adj[i].get(nb[a]) / mx;
          const y = adj[i].get(nb[b]) / mx;
          const z = wab / mx;
          tri += Math.cbrt(x * y * z);
        }
      }
      C[i] = (2 * tri) / (k * (k - 1));
    }
    return C;
  };

  /** Компоненты связности (Union-Find). */
  G.components = function (n, adj) {
    const arange = BKM.U.arange;
    const parent = arange(n);
    const find = (x) => (parent[x] === x ? x : (parent[x] = find(parent[x])));
    for (let i = 0; i < n; i++) for (const j of adj[i].keys()) parent[find(i)] = find(j);
    const labels = new Int32Array(n).fill(-1);
    const map = new Map();
    for (let i = 0; i < n; i++) {
      const r = find(i);
      if (!map.has(r)) map.set(r, map.size);
      labels[i] = map.get(r);
    }
    return labels;
  };

  /** Алгоритм Лувена (один уровень + агрегация). Возвращает метки сообществ. */
  G.louvain = function (n, adj, opts = {}) {
    const arange = BKM.U.arange;
    const rng = opts.seed == null ? null : BKM.U.rng(opts.seed);
    let nodes = n;
    let edges = [];
    for (let i = 0; i < nodes; i++) for (const [j, w] of adj[i]) if (i < j) edges.push([i, j, w]);
    let mapping = arange(n); // узел -> суперузел
    for (let level = 0; level < 8; level++) {
      const strength = new Float64Array(nodes);
      for (const [a, b, w] of edges) {
        strength[a] += w;
        strength[b] += w;
      }
      const m2 = strength.reduce((s, x) => s + x, 0);
      if (m2 <= 0) break;
      const nbrs = Array.from({ length: nodes }, () => new Map());
      for (const [a, b, w] of edges) {
        if (a === b) continue;
        nbrs[a].set(b, (nbrs[a].get(b) || 0) + w);
        nbrs[b].set(a, (nbrs[b].get(a) || 0) + w);
      }
      const comm = arange(nodes);
      const commStrength = Float64Array.from(strength);
      let moved = 0;
      const order = arange(nodes);
      if (rng) {
        for (let i = order.length - 1; i > 0; i--) {
          const j = Math.floor(rng() * (i + 1));
          [order[i], order[j]] = [order[j], order[i]];
        }
      }
      for (let pass = 0; pass < 20; pass++) {
        let moves = 0;
        for (const i of order) {
          const target = new Map();
          for (const [j, w] of nbrs[i]) target.set(comm[j], (target.get(comm[j]) || 0) + w);
          const from = comm[i];
          // прирост модулярности: вставка в C минус возврат в прежнее сообщество (узел сначала «вынимается»)
          const gainInto = (c, kin) => kin / m2 - (commStrength[c] * strength[i]) / (m2 * m2);
          // для «остаться» сила прежнего сообщества уменьшается на силу самого узла (он уже вынут)
          const gainStay = gainInto(from, target.get(from) || 0) + (strength[i] * strength[i]) / (m2 * m2);
          let best = from;
          let bestGain = 0;
          for (const [c, kin] of target) {
            if (c === from) continue;
            const gain = gainInto(c, kin) - gainStay;
            if (gain > bestGain + 1e-12) {
              bestGain = gain;
              best = c;
            }
          }
          if (best !== from) {
            commStrength[from] -= strength[i];
            commStrength[best] += strength[i];
            comm[i] = best;
            moved++;
            moves++;
          }
        }
        if (!moves) break;
      }
      if (moved === 0) break;
      // агрегация сообществ в суперузлы
      const ids = new Map();
      const newComm = new Int32Array(nodes);
      for (let i = 0; i < nodes; i++) {
        if (!ids.has(comm[i])) ids.set(comm[i], ids.size);
        newComm[i] = ids.get(comm[i]);
      }
      const agg = new Map();
      for (const [a, b, w] of edges) {
        const x = newComm[a];
        const y = newComm[b];
        const key = x <= y ? x + ':' + y : y + ':' + x;
        const prev = agg.get(key);
        if (prev) prev[2] += w;
        else agg.set(key, [x, y, w]);
      }
      edges = [...agg.values()];
      nodes = ids.size;
      const nm = new Int32Array(n);
      for (let i = 0; i < n; i++) nm[i] = newComm[mapping[i]];
      mapping = nm;
    }
    return Array.from(mapping);
  };

  /** Глобальная эффективность: среднее 1/d(i,j) по парам (d — число рёбер кратчайшего пути, порог по весу). */
  G.globalEfficiency = function (n, adj, threshold = 0) {
    let total = 0;
    let count = 0;
    for (let s = 0; s < n; s++) {
      const dist = new Int32Array(n).fill(-1);
      dist[s] = 0;
      const queue = [s];
      for (let q = 0; q < queue.length; q++) {
        const u = queue[q];
        for (const [v, w] of adj[u]) {
          if (w < threshold || dist[v] !== -1) continue;
          dist[v] = dist[u] + 1;
          queue.push(v);
        }
      }
      for (let j = 0; j < n; j++) {
        if (j === s) continue;
        count++;
        if (dist[j] > 0) total += 1 / dist[j];
      }
    }
    return count ? total / count : 0;
  };

  /** Центральность по посредничеству (Brandes, невзвешенно). */
  G.betweenness = function (n, adj, threshold = 0) {
    const bc = new Float64Array(n);
    for (let s = 0; s < n; s++) {
      const stack = [];
      const pred = Array.from({ length: n }, () => []);
      const sigma = new Float64Array(n);
      const dist = new Int32Array(n).fill(-1);
      sigma[s] = 1;
      dist[s] = 0;
      const queue = [s];
      for (let q = 0; q < queue.length; q++) {
        const v = queue[q];
        stack.push(v);
        for (const [w, weight] of adj[v]) {
          if (weight < threshold) continue;
          if (dist[w] < 0) {
            dist[w] = dist[v] + 1;
            queue.push(w);
          }
          if (dist[w] === dist[v] + 1) {
            sigma[w] += sigma[v];
            pred[w].push(v);
          }
        }
      }
      const delta = new Float64Array(n);
      while (stack.length) {
        const w = stack.pop();
        for (const v of pred[w]) delta[v] += (sigma[v] / sigma[w]) * (1 + delta[w]);
        if (w !== s) bc[w] += delta[w];
      }
    }
    if (n > 2) for (let i = 0; i < n; i++) bc[i] /= (n - 1) * (n - 2);
    return bc;
  };

  /** Вероятность выхода случайного блуждания из сообщества за один шаг (по стационарному распределению). */
  G.escapeProbability = function (members, adj, pr) {
    const set = new Set(members);
    let flowOut = 0;
    let mass = 0;
    for (const i of members) {
      mass += pr[i];
      let tot = 0;
      let outW = 0;
      for (const [j, w] of adj[i]) {
        tot += w;
        if (!set.has(j)) outW += w;
      }
      if (tot > 0) flowOut += pr[i] * (outW / tot);
    }
    return { pOut: mass > 0 ? flowOut / mass : 1, mass };
  };

  BKM.Graph = G;
})(typeof window !== 'undefined' ? window : globalThis);
