/* Программная визуальная проверка собранного bkm.html: переливы текста, выход за экран, наложения,
   заполнение canvas, геометрия дерева МАРСИ (рёбра не должны пересекать чужие ячейки).
   Запуск: node audit_ui.js  → отчёт audit_report.json + краткий вывод в консоль. */
let playwright;
try { playwright = require('playwright'); } catch { playwright = require('/home/z/.npm-global/lib/node_modules/playwright'); } // локальная установка или глобальная в песочнице
const { chromium } = playwright;
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const FILE = pathToFileURL(path.join(__dirname, '..', 'index.html')).href;
const REPORT = path.join(__dirname, 'audit_report.json');

function domAudit() {
  const out = { overflow: [], outOfViewport: [], tinyFonts: [], overlaps: [], empty: [], badText: [] };
  const vw = window.innerWidth;
  const allowed = (el) => el.closest('.svgwrap, .wrap-table, .formula, .panel.scroll, textarea, input, select, pre, code');
  const label = (el) => ({ tag: el.tagName.toLowerCase(), cls: typeof el.className === 'string' ? el.className : (el.className.baseVal || ''), text: (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 50) });
  const all = document.querySelectorAll('#view *, .topbar *');
  all.forEach((el) => {
    if (allowed(el)) return;
    const cs = getComputedStyle(el);
    if (el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0 && cs.overflowX !== 'auto' && cs.overflowX !== 'scroll') {
      out.overflow.push({ ...label(el), sw: el.scrollWidth, cw: el.clientWidth });
    }
    const r = el.getBoundingClientRect();
    if (r.width > 0 && (r.right > vw + 1 || r.left < -1)) out.outOfViewport.push({ ...label(el), left: Math.round(r.left), right: Math.round(r.right) });
    const fs = parseFloat(cs.fontSize);
    if (fs < 11 && (el.textContent || '').trim() && el.children.length === 0) out.tinyFonts.push({ ...label(el), fs });
  });
  // служебные слова, случайно попавшие в видимый текст
  all.forEach((el) => {
    if (el.children.length === 0 && /\b(undefined|NaN|null|Infinity)\b/.test(el.textContent || '')) out.badText.push((el.textContent || '').trim().slice(0, 60));
  });
  // пустые панели-заглушки
  document.querySelectorAll('#view .panel, #view .card').forEach((el) => {
    if (!(el.textContent || '').trim() && !el.querySelector('canvas, svg, input, textarea')) out.empty.push(label(el));
  });
  // наложения текста: точные прямоугольники текстовых узлов
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const rects = [];
  let n;
  while ((n = walker.nextNode())) {
    if (!n.nodeValue.trim()) continue;
    const p = n.parentElement;
    if (!p || p.closest('script, style, noscript, textarea, input, option, #toast, title')) continue;
    // свёрнутые <details> не отображают содержимое, но Chromium всё равно отдаёт прямоугольники — пропускаем
    const det = p.closest('details');
    if (det && !det.open && !p.closest('summary')) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    const rs = range.getClientRects();
    for (const r of rs) {
      if (r.width <= 2 || r.height <= 2) continue;
      // текст, обрезанный прокручиваемым предком, на экране не виден — не учитываем
      let clipped = false;
      for (let a = p.parentElement; a && a !== document.body; a = a.parentElement) {
        const cs = getComputedStyle(a);
        if (cs.overflowY !== 'visible' || cs.overflowX !== 'visible') {
          const b = a.getBoundingClientRect();
          if (r.bottom <= b.top + 1 || r.top >= b.bottom - 1 || r.right <= b.left + 1 || r.left >= b.right - 1) {
            clipped = true;
            break;
          }
        }
      }
      if (!clipped) rects.push({ r, el: p, text: n.nodeValue.trim().slice(0, 40) });
    }
  }
  rects.sort((a, b) => a.r.left - b.r.left);
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      if (rects[j].r.left >= rects[i].r.right) break;
      const A = rects[i];
      const B = rects[j];
      if (A.el === B.el || A.el.contains(B.el) || B.el.contains(A.el)) continue;
      const ix = Math.min(A.r.right, B.r.right) - Math.max(A.r.left, B.r.left);
      const iy = Math.min(A.r.bottom, B.r.bottom) - Math.max(A.r.top, B.r.top);
      if (ix > 1 && iy > 1) out.overlaps.push({ a: A.text, b: B.text, ea: A.el.tagName + '.' + (A.el.getAttribute('class') || ''), eb: B.el.tagName + '.' + (B.el.getAttribute('class') || ''), ix: Math.round(ix), iy: Math.round(iy) });
    }
  }
  return out;
}

function ink(canvas) {
  const ctx = canvas.getContext('2d');
  const { width, height } = canvas;
  const img = ctx.getImageData(0, 0, width, height).data;
  const corner = [img[0], img[1], img[2], img[3]];
  const cols = 8;
  const rows = 6;
  const grid = new Array(cols * rows).fill(0);
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let inkCount = 0;
  let total = 0;
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      const i = (y * width + x) * 4;
      total++;
      const d = Math.abs(img[i] - corner[0]) + Math.abs(img[i + 1] - corner[1]) + Math.abs(img[i + 2] - corner[2]);
      const diffAlpha = Math.abs(img[i + 3] - corner[3]);
      if (d > 36 || diffAlpha > 30) {
        inkCount++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        grid[Math.min(rows - 1, Math.floor((y / height) * rows)) * cols + Math.min(cols - 1, Math.floor((x / width) * cols))]++;
      }
    }
  }
  return { width, height, inkRatio: +(inkCount / total).toFixed(3), bbox: maxX < 0 ? null : [+(minX / width).toFixed(2), +(minY / height).toFixed(2), +(maxX / width).toFixed(2), +(maxY / height).toFixed(2)], grid };
}

function svgAudit() {
  const svg = document.querySelector('#ms-svgwrap svg');
  const wrap = document.querySelector('#ms-svgwrap');
  if (!svg) return null;
  const res = { svgW: +svg.getAttribute('width'), svgH: +svg.getAttribute('height'), wrapCW: wrap.clientWidth, wrapSW: wrap.scrollWidth, textOverflow: [], edgeCross: {}, nodeOverlaps: 0, cells: 0, aspects: 0 };
  const nodeRects = [];
  svg.querySelectorAll('.cell rect:first-child, .aspectnode rect').forEach((r) => {
    const g = r.parentElement;
    const b = r.getBoundingClientRect();
    nodeRects.push({ b, g, kind: g.classList.contains('cell') && g.classList.contains('mono') ? 'v' : g.classList.contains('aspectnode') ? 'aspect' : 'cell' });
    if (g.classList.contains('mono')) return;
    res[g.classList.contains('aspectnode') ? 'aspects' : 'cells']++;
    const t = g.querySelector('text');
    const tb = t.getBoundingClientRect();
    if (tb.left < b.left + 5 || tb.right > b.right - 5) res.textOverflow.push({ name: t.textContent, textW: Math.round(tb.width), rectW: Math.round(b.width) });
    const sub = g.querySelector('text.sub');
    if (sub) {
      const sb = sub.getBoundingClientRect();
      if (sb.right > b.right - 5) res.textOverflow.push({ name: sub.textContent, textW: Math.round(sb.width), rectW: Math.round(b.width) });
    }
  });
  for (let i = 0; i < nodeRects.length; i++) {
    for (let j = i + 1; j < nodeRects.length; j++) {
      const A = nodeRects[i].b;
      const B = nodeRects[j].b;
      if (A.left < B.right - 0.5 && B.left < A.right - 0.5 && A.top < B.bottom - 0.5 && B.top < A.bottom - 0.5) res.nodeOverlaps++;
    }
  }
  svg.querySelectorAll('path.edge').forEach((p) => {
    const cls = p.classList.contains('valence') ? 'valence' : p.classList.contains('expand') ? 'expand' : p.classList.contains('mono') ? 'mono' : 'causal';
    const len = p.getTotalLength();
    const first = p.getPointAtLength(0);
    const last = p.getPointAtLength(len);
    let inside = 0;
    for (let l = 0; l <= len; l += 4) {
      const pt = p.getPointAtLength(l);
      const rr = svg.getBoundingClientRect();
      const x = pt.x + rr.left;
      const y = pt.y + rr.top;
      for (const nr of nodeRects) {
        if (x > nr.b.left + 1 && x < nr.b.right - 1 && y > nr.b.top + 1 && y < nr.b.bottom - 1) {
          // концы маршрута лежат на границе своих узлов — не считаем
          const dFirst = Math.hypot(pt.x - first.x, pt.y - first.y);
          const dLast = Math.hypot(pt.x - last.x, pt.y - last.y);
          if (dFirst > 3 && dLast > 3) inside++;
          break;
        }
      }
    }
    res.edgeCross[cls] = (res.edgeCross[cls] || 0) + inside;
  });
  return res;
}

async function audit(page, name, report) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(120);
  const dom = await page.evaluate(domAudit);
  const row = { name, overflow: dom.overflow, outOfViewport: dom.outOfViewport, tinyFonts: dom.tinyFonts.length, tiny: dom.tinyFonts.slice(0, 6), overlaps: dom.overlaps.slice(0, 12), overlapCount: dom.overlaps.length, empty: dom.empty, ink: {} };
  report.rows.push(row);
  const short = (arr) => arr.slice(0, 4).map((o) => `${o.tag}.${o.cls.split(' ')[0]}(${o.text.slice(0, 28)}) ${o.sw || o.left}>${o.cw || ''}`);
  console.log(`\n== ${name}`);
  console.log(` overflow ${dom.overflow.length}: ${short(dom.overflow).join(' | ')}`);
  console.log(` outOfViewport ${dom.outOfViewport.length}: ${short(dom.outOfViewport).join(' | ')}`);
  console.log(` tinyFonts ${dom.tinyFonts.length}: ${dom.tinyFonts.slice(0, 3).map((t) => `${t.cls}:${t.fs}`).join(', ')}`);
  console.log(` overlaps ${dom.overlaps.length}: ${dom.overlaps.slice(0, 8).map((o) => `[${o.ea} «${o.a.slice(0, 22)}» × ${o.eb} «${o.b.slice(0, 22)}»]`).join(' | ')}`);
  if (dom.empty.length) console.log(` EMPTY: ${JSON.stringify(dom.empty)}`);
  if (dom.badText.length) console.log(` BAD TEXT: ${JSON.stringify(dom.badText.slice(0, 6))}`);
  else console.log(' badText 0');
  return row;
}

async function inkOf(page, sel, key) {
  const data = await page.evaluate((s) => {
    const c = document.querySelector(s);
    if (!c) return null;
    const probe = document.createElement('canvas');
    probe.width = c.width;
    probe.height = c.height;
    const ctx = probe.getContext('2d');
    ctx.drawImage(c, 0, 0);
    const { width, height } = probe;
    const img = ctx.getImageData(0, 0, width, height).data;
    const corner = [img[0], img[1], img[2], img[3]];
    const cols = 8;
    const rows = 6;
    const grid = new Array(cols * rows).fill(0);
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    let inkCount = 0;
    let total = 0;
    for (let y = 0; y < height; y += 2) {
      for (let x = 0; x < width; x += 2) {
        const i = (y * width + x) * 4;
        total++;
        const d = Math.abs(img[i] - corner[0]) + Math.abs(img[i + 1] - corner[1]) + Math.abs(img[i + 2] - corner[2]);
        if (d > 36 || Math.abs(img[i + 3] - corner[3]) > 30) {
          inkCount++;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          grid[Math.min(rows - 1, Math.floor((y / height) * rows)) * cols + Math.min(cols - 1, Math.floor((x / width) * cols))]++;
        }
      }
    }
    return { width, height, inkRatio: +(inkCount / total).toFixed(3), bbox: maxX < 0 ? null : [+(minX / width).toFixed(2), +(minY / height).toFixed(2), +(maxX / width).toFixed(2), +(maxY / height).toFixed(2)], grid, cells: grid.filter((v) => v > 0).length };
  }, sel);
  return data;
}

async function graph3dInk(page) {
  return page.evaluate(() => {
    const g = BKM.app.view.graph;
    g.renderGL();
    const c = g.glCanvas;
    const probe = document.createElement('canvas');
    probe.width = c.width;
    probe.height = c.height;
    const ctx = probe.getContext('2d');
    ctx.drawImage(c, 0, 0);
    const { width, height } = probe;
    const img = ctx.getImageData(0, 0, width, height).data;
    const corner = [img[0], img[1], img[2]];
    let inkCount = 0;
    let total = 0;
    for (let i = 0; i < img.length; i += 16) {
      total++;
      if (Math.abs(img[i] - corner[0]) + Math.abs(img[i + 1] - corner[1]) + Math.abs(img[i + 2] - corner[2]) > 40) inkCount++;
    }
    return { width, height, inkRatio: +(inkCount / total).toFixed(3) };
  });
}

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const report = { rows: [], errors: [] };
  for (const [tag, vw, vh] of [['desktop', 1440, 900], ['mobile', 375, 800]]) {
    const ctx = await browser.newContext({ viewport: { width: vw, height: vh }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => report.errors.push(`${tag} pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error') report.errors.push(`${tag} console: ${m.text()}`);
    });
    await page.goto(FILE);
    await page.waitForTimeout(500);
    const tl = await page.evaluate(() => { const l = document.querySelector('.tl-legend'); return l ? l.innerText.replace(/\s+/g, ' ').slice(0, 420) : null; });
    console.log(` legend: ${tl}`);
    let row = await audit(page, `${tag}: place`, report);
    row.ink.graph2d = await inkOf(page, '#pl-graph canvas.c2d', 'g2d');
    row.ink.timeline = await inkOf(page, '#pl-tl canvas', 'tl');
    console.log(` ink graph2d ${JSON.stringify(row.ink.graph2d)}\n ink timeline ${JSON.stringify(row.ink.timeline)}`);
    // выбранная ячейка K
    await page.evaluate(() => {
      const app = BKM.app;
      const k = app.engine.knowledge.find((x) => x.id === 'k-salamis') || app.engine.knowledge[10];
      app.store.set({ selected: k.id, panel: 'k' });
    });
    await page.waitForTimeout(300);
    const cardTitle = await page.evaluate(() => { const h = document.querySelector('#pl-right h3'); return h ? h.textContent : null; });
    console.log(` K card title: ${cardTitle}`);
    await audit(page, `${tag}: place+K`, report);
    // 3D
    await page.evaluate(() => BKM.app.store.set({ mode3d: true }));
    await page.waitForTimeout(400);
    const g3 = await graph3dInk(page);
    console.log(` ink graph3d ${JSON.stringify(g3)}`);
    await page.evaluate(() => BKM.app.store.set({ mode3d: false }));
    // исследование: образец → предложение → тренажёр
    await page.click('[data-tab="research"]');
    await page.waitForTimeout(200);
    await audit(page, `${tag}: research`, report);
    await page.click('#rs-samples [data-sample]');
    await page.waitForTimeout(300);
    await audit(page, `${tag}: research+proposal`, report);
    const editBtn = await page.$('#rs-proposal [data-act="edit"]');
    if (editBtn) {
      await editBtn.click();
      await page.waitForTimeout(300);
      await audit(page, `${tag}: research+trainer`, report);
      // сохранение исправленного факта → карточка ценности q
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.evaluate(() => document.querySelector('#rs-trainer [data-act="save"]')?.click());
      await page.waitForTimeout(400);
      await audit(page, `${tag}: research+saved(q)`, report);
    }
    // экспертиза
    await page.click('[data-tab="review"]');
    await page.waitForTimeout(200);
    await audit(page, `${tag}: review`, report);
    // работа взята в экспертизу, собраны рецензии → карточка с вердиктом
    await page.evaluate(() => document.querySelector('#rv-main [data-act="take"]')?.click());
    await page.waitForTimeout(300);
    await audit(page, `${tag}: review+taken`, report);
    await page.evaluate(() => document.querySelector('#rv-main [data-act="all"]')?.click());
    await page.waitForTimeout(3800);
    await audit(page, `${tag}: review+votes`, report);
    const verdict = await page.evaluate(() => { const h = Array.from(document.querySelectorAll('#rv-main h4')).find((x) => x.textContent.includes('Разбор методиста')); return h ? h.parentElement.innerText.replace(/\s+/g, ' ').slice(0, 220) : null; });
    console.log(` verdict: ${verdict}`);
    // МАРСИ
    await page.click('[data-tab="marsi"]');
    await page.waitForTimeout(200);
    await page.click('#ms-samples [data-sample]');
    await page.waitForTimeout(400);
    const svg = await page.evaluate(svgAudit);
    console.log(` МАРСИ svg: ${JSON.stringify(svg)}`);
    report.rows[report.rows.length - 1].svg = svg;
    await audit(page, `${tag}: marsi`, report);
    report.rows[report.rows.length - 1].svg = svg;
    // применён метод и выполнено углубление → карточка, план и история
    await page.evaluate(() => document.querySelector('#ms-right [data-act="apply"]')?.click());
    await page.waitForTimeout(300);
    await page.evaluate(() => document.querySelector('#ms-right [data-act="runplan"]')?.click());
    await page.waitForTimeout(400);
    await audit(page, `${tag}: marsi+plan`, report);
    // метод
    await page.click('[data-tab="method"]');
    await page.waitForTimeout(200);
    await audit(page, `${tag}: method`, report);
    await ctx.close();
  }
  await browser.close();
  fs.writeFileSync(REPORT, JSON.stringify(report, null, 1));
  console.log(`\nERRORS: ${report.errors.length}`);
  report.errors.slice(0, 10).forEach((e) => console.log('  ' + e));
  process.exit(report.errors.length ? 1 : 0);
})();
