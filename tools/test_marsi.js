/* Тест движка МАРСИ в Node. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const dir = path.join(__dirname, '..', 'src', 'js');
const ctx = { console, Math, Date, JSON, Map, Set, Float64Array, Float32Array, Int32Array, Uint8Array, Array, Object, Number, String, RegExp, Error };
ctx.globalThis = ctx;
vm.createContext(ctx);
for (const f of ['util.js', 'embedder.js', 'graph.js', 'data.js', 'marsi-data.js', 'marsi.js']) vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f });
const BKM = ctx.BKM;
const M = new BKM.Marsi(BKM.MARSI_DATA);
const f = (x, d = 2) => Number(x).toFixed(d);
for (const smp of BKM.MARSI_DATA.samples) {
  const m = M.parse(smp.text);
  console.log('=====', smp.id, 'cells', m.cells.length, 'edges', m.edges.length, 'damage', f(m.damage), 'root', m.root, 'iteration', m.iteration);
  m.cells
    .slice()
    .sort((a, b) => b.P - a.P)
    .forEach((c) => {
      console.log(' ', c.id.padEnd(12), 'A', f(c.A), 'S', f(c.S), 'W', f(c.Wn), 'O', f(c.O), 'Z', f(c.Z), 'B', f(c.B), 'P', f(c.P), 'ε', f(c.epsilon), '| top:', c.topMethod ? c.topMethod.method.name + ' (' + f(c.topMethod.score) + ', eff ' + f(c.topMethod.effect) + ')' : '-', '| ev:', c.evidence.length);
    });
  console.log('  valence:', (m.valencePath || []).join(' -> '));
  console.log('  plan:', m.plan.items.map((it) => it.method.name + '←' + it.cellName).join(' ; '));
  console.log('  glue', f(m.plan.glue), 'ΣW', f(m.plan.sumW), 'Σr', f(m.plan.sumR), 'ΣΦ', f(m.plan.sumPhi), 'ε', f(m.plan.eps), 'pairs', m.plan.pairs.map((p) => p.phi).join(','));
  // шаги
  for (let i = 0; i < 3; i++) {
    const it = m.plan.items[0];
    if (!it) break;
    const r = M.applyMethod(it.method.id);
    console.log('  step', m.iteration, r.method.name, 'touched', r.touched.join(','), 'damage', f(r.damage), 'root', r.root, 'weights', Object.entries(m.weights).map(([k, v]) => k + ':' + f(v)).join(' '));
  }
  console.log('  plan after:', m.plan.items.map((it) => it.method.name).join(' ; '));
}
