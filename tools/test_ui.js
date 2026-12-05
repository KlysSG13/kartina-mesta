/* Проверка собранного bkm.html в headless-браузере: ошибки консоли, вкладки, сценарии, скриншоты, ширина 375px. */
let playwright;
try { playwright = require('playwright'); } catch { playwright = require('/home/z/.npm-global/lib/node_modules/playwright'); } // локальная установка или глобальная в песочнице
const { chromium } = playwright;
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const URL = pathToFileURL(path.join(__dirname, '..', 'index.html')).href;
const SHOTS = path.join(require('os').tmpdir(), 'render');
fs.mkdirSync(SHOTS, { recursive: true });

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const logs = [];
  const out = {};

  async function newPage(width, height, opts = {}) {
    const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, ...opts });
    const page = await ctx.newPage();
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push('console: ' + m.text());
      else logs.push(m.type() + ': ' + m.text());
    });
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    page.on('requestfailed', (r) => errors.push('requestfailed: ' + r.url()));
    return page;
  }

  const shot = async (page, name) => {
    await page.screenshot({ path: `${SHOTS}/${name}.jpg`, type: 'jpeg', quality: 55, fullPage: false });
  };
  const step = async (name, fn) => {
    try {
      out[name] = await fn();
      console.log('ok   ', name, JSON.stringify(out[name]).slice(0, 300));
    } catch (e) {
      out[name] = 'FAIL: ' + e.message;
      console.log('FAIL ', name, e.message);
    }
  };

  // ------------------------------------------------------------------ десктоп
  const page = await newPage(1440, 900);
  await page.goto(URL);
  await page.waitForTimeout(900);

  await step('boot', async () => {
    const r = await page.evaluate(() => ({
      title: document.title,
      tabs: [...document.querySelectorAll('#tabs button')].map((b) => b.textContent),
      aspects: document.querySelectorAll('#pl-left .aspect').length,
      ans: document.querySelectorAll('#pl-left .an').length,
      epochCard: (document.querySelector('#pl-right h3') || {}).textContent,
      stats: document.getElementById('topstats').textContent,
      canvas: [document.querySelector('#pl-graph canvas.c2d').width, document.querySelector('#pl-graph canvas.c2d').height],
      tl: [document.querySelector('#pl-tl canvas').width, document.querySelector('#pl-tl canvas').height],
      webgl: !!BKM.app.view.graph.gl,
      k: BKM.app.engine.knowledge.length,
    }));
    return r;
  });

  await step('canvas-not-blank', async () => {
    return page.evaluate(() => {
      const c = document.querySelector('#pl-graph canvas.c2d');
      const ctx = c.getContext('2d');
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      let non = 0;
      for (let i = 3; i < d.length; i += 4 * 97) if (d[i] > 0) non++;
      const t = document.querySelector('#pl-tl canvas');
      const td = t.getContext('2d').getImageData(0, 0, t.width, t.height).data;
      let tnon = 0;
      for (let i = 0; i < td.length; i += 4 * 53) if (td[i] + td[i + 1] + td[i + 2] > 60) tnon++;
      return { graphSamples: Math.floor(d.length / (4 * 97)), graphNonTransparent: non, tlSamples: Math.floor(td.length / (4 * 53)), tlNonDark: tnon };
    });
  });
  await shot(page, 'place-2d');

  await step('timeline-drag', async () => {
    const box = await page.locator('#pl-tl canvas').boundingBox();
    const res = [];
    for (const fx of [0.08, 0.25, 0.42, 0.55, 0.68, 0.82, 0.95]) {
      await page.mouse.click(box.x + box.width * fx, box.y + box.height * 0.6);
      await page.waitForTimeout(120);
      res.push(await page.evaluate(() => {
        const s = BKM.app.store.get();
        const e = BKM.app.engine.epochAt(s.cursor);
        const a = BKM.app.engine.attractor(e);
        return `${BKM.app.engine.segments[e].name} | ядро: ${(BKM.app.engine.kById(a.core[0]) || {}).title} | u-строк: ${document.querySelectorAll('#pl-right .list').length}`;
      }));
    }
    return res;
  });
  await shot(page, 'place-classic');

  await step('click-node', async () => {
    return page.evaluate(() => {
      const g = BKM.app.view.graph;
      const s = BKM.app.store.get();
      let best = null;
      BKM.app.engine.knowledge.forEach((k, i) => {
        const a = g.act(k, s);
        if (!best || a > best.a) best = { k, i, a };
      });
      const [x, y] = g.xy(best.i);
      const r = g.box.getBoundingClientRect();
      const c = g.canvas;
      c.dispatchEvent(new PointerEvent('pointerdown', { clientX: r.left + x, clientY: r.top + y, pointerId: 1, bubbles: true }));
      c.dispatchEvent(new PointerEvent('pointerup', { clientX: r.left + x, clientY: r.top + y, pointerId: 1, bubbles: true }));
      const after = BKM.app.store.get();
      return { node: best.k.title, selected: after.selected === best.k.id, panel: after.panel, cardTitle: (document.querySelector('#pl-right h3') || {}).textContent };
    });
  });
  await shot(page, 'place-k-card');

  await step('aspect-filter', async () => {
    await page.click('#pl-left .aspect[data-aspect="war"]');
    await page.waitForTimeout(150);
    const r1 = await page.evaluate(() => ({ ans: document.querySelectorAll('#pl-left .an').length, filter: BKM.app.store.get().aspectFilter }));
    await page.click('#pl-left .an[data-an="an-salamis"]');
    await page.waitForTimeout(150);
    const r2 = await page.evaluate(() => ({ panel: BKM.app.store.get().panel, anFilter: BKM.app.store.get().anFilter, card: (document.querySelector('#pl-right .card h3') || {}).textContent }));
    await page.click('#pl-left .aspect[data-all]');
    await page.waitForTimeout(100);
    return { r1, r2, cleared: await page.evaluate(() => BKM.app.store.get().aspectFilter) };
  });

  await step('present', async () => {
    await page.click('[data-present]');
    await page.waitForTimeout(200);
    const r = await page.evaluate(() => ({ show: BKM.app.store.get().showPresent, h4: [...document.querySelectorAll('#pl-right h4')].map((h) => h.textContent).slice(0, 3) }));
    await shot(page, 'place-present');
    await page.click('[data-present]');
    return r;
  });

  await step('mode-3d', async () => {
    await page.click('[data-mode="3d"]');
    await page.waitForTimeout(400);
    const box = await page.locator('#pl-graph').boundingBox();
    await page.mouse.move(box.x + 300, box.y + 200);
    await page.mouse.down();
    await page.mouse.move(box.x + 420, box.y + 240, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    const r = await page.evaluate(() => ({
      mode3d: BKM.app.store.get().mode3d,
      gl: !!BKM.app.view.graph.gl,
      c2dHidden: document.querySelector('#pl-graph canvas.c2d').classList.contains('hidden'),
      c3dHidden: document.querySelector('#pl-graph canvas.c3d').classList.contains('hidden'),
      yaw: Math.round(BKM.app.view.graph.yaw * 100) / 100,
    }));
    await shot(page, 'place-3d');
    await page.click('[data-mode="2d"]');
    return r;
  });

  // ------------------------------------------------------------------ исследование
  await step('research-text', async () => {
    await page.click('#tabs button[data-tab="research"]');
    await page.waitForTimeout(200);
    await page.click('[data-sample="s-text-nike"]');
    await page.waitForTimeout(300);
    const p = await page.evaluate(() => {
      const p = BKM.app.store.get().research.proposals[0];
      return { an: p.An.path.join(' > '), t0: p.t.t0, t1: p.t.t1, say: document.querySelector('#rs-proposal .say').textContent.slice(0, 160) };
    });
    await shot(page, 'research-proposal');
    await page.click('[data-act="agree"]');
    await page.waitForTimeout(400);
    const after = await page.evaluate(() => ({
      k: BKM.app.engine.knowledge.length,
      q: BKM.app.store.get().research.qResult && BKM.app.store.get().research.qResult.result.q,
      qTitle: (document.querySelector('#rs-q h3') || {}).textContent,
      learned: BKM.app.store.get().research.learned.length,
      mine: document.querySelectorAll('#rs-mine .item').length,
    }));
    await shot(page, 'research-q');
    return { p, after };
  });

  await step('research-edit-dispute', async () => {
    await page.click('[data-sample="s-text-lightning"]');
    await page.waitForTimeout(250);
    await page.click('[data-act="edit"]');
    await page.waitForTimeout(200);
    const t = await page.evaluate(() => {
      const d = BKM.app.store.get().research.draft;
      const r = { title: d.title, an: d.an, t0: d.t0, preview: (document.querySelector('#rs-preview .stat b') || {}).textContent };
      d.title = 'Молния ударила в Пропилеи (исправлено)';
      return r;
    });
    await page.fill('#rs-title', 'Молния ударила в Пропилеи (исправлено)');
    await page.click('[data-act="save"]');
    await page.waitForTimeout(400);
    const saved = await page.evaluate(() => {
      const k = BKM.app.engine.knowledge.slice(-1)[0];
      return { title: k.title, origin: k.origin, W: k.W, status: BKM.app.engine.statusOf(k).label, learned: BKM.app.store.get().research.learned.length };
    });
    await page.click('[data-sample="s-csv-stadium"]');
    await page.waitForTimeout(300);
    const items = await page.evaluate(() => document.querySelectorAll('#rs-items .item').length);
    await page.click('[data-act="addall"]');
    await page.waitForTimeout(600);
    const added = await page.evaluate(() => ({ k: BKM.app.engine.knowledge.length, q: BKM.app.store.get().research.qResult.title }));
    await page.click('[data-sample="s-map-athens"]');
    await page.waitForTimeout(300);
    const map = await page.evaluate(() => {
      const r = BKM.app.store.get().research;
      return { items: r.items.length, first: r.proposals[0].An.path.slice(-1)[0], lat: r.proposals[0].lat, t0: r.proposals[0].t.t0 };
    });
    await shot(page, 'research-map');
    return { t, saved, csvItems: items, added, map };
  });

  // ------------------------------------------------------------------ экспертиза
  await step('review', async () => {
    await page.click('#tabs button[data-tab="review"]');
    await page.waitForTimeout(250);
    const q0 = await page.evaluate(() => document.querySelectorAll('#rv-queue .item').length);
    await page.click('[data-act="take"]');
    await page.waitForTimeout(250);
    const w0 = await page.evaluate(() => {
      const k = BKM.app.engine.knowledge.slice(-1)[0];
      return { title: k.title, W: k.W, status: BKM.app.engine.statusOf(k).label };
    });
    await page.click('[data-act="check"]');
    await page.waitForTimeout(200);
    const chk = await page.evaluate(() => [...document.querySelectorAll('#rv-main .card')].map((c) => c.textContent).find((t) => /противоре/i.test(t)).slice(0, 120));
    await page.click('[data-act="all"]');
    await page.waitForTimeout(3600);
    const w1 = await page.evaluate(() => {
      const k = BKM.app.engine.knowledge.slice(-1)[0];
      return { reviews: k.reviews.length, W: k.W, status: BKM.app.engine.statusOf(k).label, verdict: /Разбор методиста/.test(document.getElementById('rv-main').textContent), log: BKM.app.engine.reviewLog.length };
    });
    await shot(page, 'review');
    // ошибочная работа: Парфенон «нашей эры»
    await page.click('[data-open="p-parthenon-ad"]');
    await page.waitForTimeout(200);
    await page.click('[data-act="take"]');
    await page.waitForTimeout(200);
    await page.click('[data-act="all"]');
    await page.waitForTimeout(3600);
    const bad = await page.evaluate(() => {
      const k = BKM.app.engine.knowledge.slice(-1)[0];
      return { title: k.title, reviews: k.reviews.length, decisions: k.reviews.map((r) => r.decision), W: k.W, status: BKM.app.engine.statusOf(k).label, verdict: /Работа содержит ошибку/.test(document.getElementById('rv-main').textContent) };
    });
    await shot(page, 'review-bad');
    return { queue0: q0, w0, chk, w1, bad };
  });

  // ------------------------------------------------------------------ МАРСИ
  await step('marsi', async () => {
    await page.click('#tabs button[data-tab="marsi"]');
    await page.waitForTimeout(250);
    await page.click('#ms-samples [data-sample="bakery"]');
    await page.waitForTimeout(500);
    const r0 = await page.evaluate(() => ({
      cells: document.querySelectorAll('#ms-svgwrap .cell:not(.mono)').length,
      root: (document.querySelector('#ms-svgwrap .cell.root text') || {}).textContent,
      valence: document.querySelectorAll('#ms-svgwrap .edge.valence').length,
      expand: document.querySelectorAll('#ms-svgwrap .edge.expand').length,
      causal: document.querySelectorAll('#ms-svgwrap .edge.causal').length,
      card: (document.querySelector('#ms-right h3') || {}).textContent,
      plan: document.querySelectorAll('#ms-plan .list > div').length,
      glue: (document.querySelector('#ms-plan .formula b') || {}).textContent,
      svg: [document.querySelector('#ms-svgwrap svg').getAttribute('width'), document.querySelector('#ms-svgwrap svg').getAttribute('height')],
    }));
    await shot(page, 'marsi-tree');
    const applyBtn = page.locator('#ms-right [data-act="apply"]:not([disabled])').first();
    await applyBtn.click();
    await page.waitForTimeout(400);
    const r1 = await page.evaluate(() => ({
      iter: BKM.app.marsi.model.iteration,
      damage: Math.round(BKM.app.marsi.model.damage * 100) / 100,
      hist: document.querySelectorAll('#ms-history .list > div').length,
    }));
    await page.fill('#ms-child', 'Пекари уходят из-за зарплаты');
    await page.click('[data-act="expand"]');
    await page.waitForTimeout(300);
    const r2 = await page.evaluate(() => ({ cells: BKM.app.marsi.model.cells.length, sel: BKM.app.store.get().marsi.selected }));
    await page.click('[data-act="bb"]');
    await page.waitForTimeout(200);
    const r3 = await page.evaluate(() => ({ bb: document.querySelectorAll('#ms-svgwrap .cell.bb').length }));
    await shot(page, 'marsi-after');
    return { r0, r1, r2, r3 };
  });

  await step('method', async () => {
    await page.click('#tabs button[data-tab="method"]');
    await page.waitForTimeout(200);
    const r = await page.evaluate(() => ({ h2: document.querySelectorAll('.method h2').length, sources: document.querySelectorAll('.method ul:last-of-type li').length, text: document.querySelector('.method').textContent.length }));
    await shot(page, 'method');
    return r;
  });

  await step('persistence', async () => {
    const before = await page.evaluate(() => BKM.app.engine.knowledge.length);
    await page.waitForTimeout(900);
    await page.reload();
    await page.waitForTimeout(900);
    const after = await page.evaluate(() => ({ k: BKM.app.engine.knowledge.length, learned: BKM.app.engine.learning.length, log: BKM.app.engine.reviewLog.length }));
    return { before, after };
  });

  await step('export', async () => {
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#btn-export')]);
    const p = await dl.path();
    const text = fs.readFileSync(p, 'utf8');
    const obj = JSON.parse(text);
    return { name: dl.suggestedFilename(), bytes: text.length, k: obj.state.knowledge.length, log: obj.state.reviewLog.length };
  });

  // ------------------------------------------------------------------ ширина 375
  const mobile = await newPage(375, 760);
  await mobile.goto(URL);
  await mobile.waitForTimeout(800);
  await step('mobile-375', async () => {
    const res = {};
    for (const tab of ['place', 'research', 'review', 'marsi', 'method']) {
      await mobile.click(`#tabs button[data-tab="${tab}"]`);
      await mobile.waitForTimeout(450);
      res[tab] = await mobile.evaluate(() => ({
        scrollW: document.documentElement.scrollWidth,
        clientW: document.documentElement.clientWidth,
        wide: [...document.querySelectorAll('body *')].filter((el) => el.getBoundingClientRect().right > window.innerWidth + 2 && !el.closest('.wrap-table') && !el.closest('.svgwrap') && !el.closest('.formula')).length,
      }));
      await mobile.screenshot({ path: `${SHOTS}/m-${tab}.jpg`, type: 'jpeg', quality: 50, fullPage: false });
    }
    return res;
  });

  console.log('\nERRORS:', errors.length);
  errors.slice(0, 20).forEach((e) => console.log('  ' + e));
  console.log('LOGS:', logs.length);
  logs.slice(0, 10).forEach((e) => console.log('  ' + e));
  fs.writeFileSync(path.join(__dirname, 'ui_report.json'), JSON.stringify({ out, errors }, null, 1));
  await browser.close();
  process.exit(errors.length ? 1 : 0);
})();
