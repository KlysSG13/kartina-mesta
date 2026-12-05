/* Тест движка БКМ в Node: загружает модули через vm и печатает диагностику. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const dir = path.join(__dirname, '..', 'src', 'js');
const ctx = { console, Math, Date, JSON, Map, Set, Float64Array, Float32Array, Int32Array, Uint8Array, Array, Object, Number, String, RegExp, Error, crypto: undefined };
ctx.globalThis = ctx;
ctx.window = undefined;
vm.createContext(ctx);
for (const f of ['util.js', 'embedder.js', 'graph.js', 'data.js', 'engine.js']) {
  vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f });
}
const BKM = ctx.BKM;
const D = BKM.DATA;
const E = new BKM.Engine(D);
const U = BKM.U;
const fmt = (x, d = 3) => Number(x).toFixed(d);

console.log('N facts', E.knowledge.length, 'ans', D.ans.length, 'vocab', E.embedder.dims);
const W = E.knowledge.map((k) => k.W).sort((a, b) => a - b);
console.log('W min/med/max', fmt(W[0]), fmt(W[Math.floor(W.length / 2)]), fmt(W[W.length - 1]));
const st = {};
E.knowledge.forEach((k) => (st[E.statusOf(k).id] = (st[E.statusOf(k).id] || 0) + 1));
console.log('statuses', st);
console.log('low W:', E.knowledge.filter((k) => k.W < 0.5).map((k) => k.id + ':' + fmt(k.W, 2) + '/c' + k.confirmed).join(', '));
console.log('composite sample', E.knowledge[0].composite, 'unique', new Set(E.knowledge.map((k) => k.composite)).size);

console.log('\n--- timeline');
let s = 0;
E.segments.forEach((sg) => {
  s += sg.members.length;
  console.log(sg.id.padEnd(8), String(sg.members.length).padStart(2), 'width', fmt(sg.x1 - sg.x0), 'x0', fmt(sg.x0));
});
console.log('members total', s, 'x1 last', fmt(E.segments[E.segments.length - 1].x1));
// round-trip
let err = 0;
for (const k of E.knowledge) {
  const x = E.timeToX(k.t0);
  const t = E.xToTime(x);
  const rel = Math.abs(t - k.t0) / Math.max(1, Math.abs(k.t0));
  err = Math.max(err, rel);
}
console.log('time→x→time max rel err', fmt(err, 4));
// raw time widths vs event widths
const total = D.NOW - D.place.birth;
D.epochs.forEach((e, i) => {
  const sg = E.segments[i];
  const rawW = (e.t1 - e.t0) / total;
  if (rawW > 0 || sg.x1 - sg.x0 > 0) console.log(' ', e.id.padEnd(8), 'phys', (100 * rawW).toFixed(4).padStart(8) + '%', 'event', (100 * (sg.x1 - sg.x0)).toFixed(1).padStart(5) + '%');
});

console.log('\n--- edges', E.graphEdges.length, 'mean sim of edges', fmt(U.mean(E.graphEdges.map((e) => e.w))));
const comps = BKM.Graph.components(E.knowledge.length, BKM.Graph.buildAdj(E.knowledge.length, E.graphEdges));
console.log('components', new Set(comps).size, 'isolated', E.knowledge.filter((k, i) => !E.graphEdges.some((e) => e.a === i || e.b === i)).map((k) => k.id).join(','));

console.log('\n--- attractors');
for (let e = 0; e < E.segments.length; e++) {
  const a = E.attractor(e);
  const names = a.core.map((id) => E.kById(id).title.slice(0, 28));
  console.log(E.segments[e].id.padEnd(8), 'members', String(a.members.length).padStart(2), 'comm', String(a.community.length).padStart(2), 'dens', fmt(a.density, 2), 'clust', fmt(a.clustering, 2), 'prShare', fmt(a.pagerankShare, 2), 'persist', fmt(a.persistence, 2), 'stab', fmt(a.stability, 2), '|', names.slice(0, 3).join(' / '));
}

console.log('\n--- transitions');
for (let e = 0; e < E.segments.length - 1; e++) {
  const tr = E.transition(e);
  const top = tr.byAn.slice(0, 3).map((b) => b.an + ':' + fmt(b.u, 2));
  console.log(E.segments[e].id.padEnd(8), '->', E.segments[e + 1].id.padEnd(8), 'Y', fmt(tr.Y, 3), 'sumU', fmt(tr.sumU, 6), '|', top.join(' ; '));
}

console.log('\n--- present');
const P = E.present();
console.log('present nodes', P.presentNodes.map((p) => p.k.id).join(','));
P.ranking.slice(0, 8).forEach((p) => console.log('  ', fmt(p.influence, 3), p.k.id, '|', p.k.title.slice(0, 50)));

console.log('\n--- propose samples');
for (const smp of D.samples) {
  const meta = {};
  if (smp.geojson) {
    const f = smp.geojson.features[1];
    meta.title = f.properties.name;
    meta.t0 = f.properties.year;
    meta.placeHit = true;
  }
  const text = smp.geojson ? smp.geojson.features.map((f) => f.properties.name + '. ' + f.properties.note).join(' ') : smp.text;
  const p = E.propose(text, meta);
  console.log('*', smp.id, '| title:', p.title.slice(0, 60));
  console.log('   An:', p.An.path.join(' > '), 'conf', fmt(p.An.confidence, 2), '| alt:', p.An.alternatives.map((a) => a.an.path.slice(-1)[0] + ':' + fmt(a.score, 2)).join(', '));
  console.log('   t:', p.t.t0, p.t.t1, 'conf', p.t.confidence, 'years', JSON.stringify(p.t.yearsFound.slice(0, 3)), '| M', p.M.confidence, '| g', p.g, '| novelty', fmt(p.novelty, 2), 'dup', p.duplicateOf ? p.duplicateOf.title : '-');
  console.log('   links:', p.links.slice(0, 3).map((l) => l.title.slice(0, 30) + ':' + fmt(l.sim, 2)).join(' ; '));
}
const extra = [
  'Храм Афины Ники на акрополе разобран турками в 1687 году при осаде.',
  'В V веке до н.э. Афины стали морской державой.',
  'Парфенон построен в 447–438 гг. до н.э.',
  'Первые Олимпийские игры современности прошли в 1896 г.',
];
for (const t of extra) {
  const p = E.propose(t);
  console.log('·', t, '=>', p.t.t0, p.t.t1, 'conf', p.t.confidence, '| An', p.An.path.slice(-1)[0]);
}

console.log('\n--- pending + peer review');
const pend = D.pending.map((p) => E.addKnowledge({ ...p, origin: 'peer' }));
pend.forEach((k) => {
  const row = D.reviewers.map((r) => {
    const res = E.simulateReview(k.id, r.id);
    return r.id + ':' + (res.decision === 'confirm' ? '+' : res.decision === 'dispute' ? '-' : '0') + '(' + fmt(res.pConfirm, 2) + '/' + fmt(res.pDispute, 2) + ')';
  });
  const cc = E.checkConsistency(k);
  console.log('*', k.id, 'W', fmt(k.W, 3), 'issues', cc.issues.length, 'support', cc.support ? cc.support.title.slice(0, 30) + ':' + fmt(cc.support.sim, 2) : '-');
  console.log('   ', row.join(' '));
});
// W dynamics
const k0 = E.kById('p-laurion-19');
console.log('W start', fmt(k0.W, 3));
for (const r of ['r-timur', 'r-grisha', 'r-sonya']) {
  const res = E.simulateReview(k0.id, r);
  if (!res) {
    console.log('  no reviewer', r, D.reviewers.map((x) => x.id).join(','));
    break;
  }
  const out = E.addReview(k0.id, res);
  console.log('  ', r, res.decision, 'W', fmt(out.before, 3), '->', fmt(out.after, 3), out.status.label);
}
const q = E.evaluateResearch(['p-laurion-19']);
console.log('q', JSON.stringify({ q: fmt(q.q, 3), bridge: fmt(q.bridge, 2), core: fmt(q.core, 2), present: fmt(q.present, 2), novelty: fmt(q.novelty, 2), dEff: q.dEff, inAttr: q.inAttractor }));
console.log('skills plane', JSON.stringify(E.constructor.Q_PLANES.skills));
