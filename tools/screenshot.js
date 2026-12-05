/* Скриншоты интерфейса для README. Запуск: node tools/screenshot.js → screenshots/*.png */
let playwright;
try { playwright = require('playwright'); } catch { playwright = require('/home/z/.npm-global/lib/node_modules/playwright'); } // локальная установка или глобальная в песочнице
const { chromium } = playwright;
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const FILE = pathToFileURL(path.join(__dirname, '..', 'index.html')).href;
const OUT = path.join(__dirname, '..', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const report = [];

  const shot = async (page, name) => {
    const p = path.join(OUT, name);
    await page.screenshot({ path: p });
    report.push({ name, kb: Math.round(fs.statSync(p).size / 1024) });
  };

  // десктоп
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1.5 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => report.push({ error: e.message }));
  await page.goto(FILE);
  await page.waitForTimeout(1100);
  await shot(page, 'place.png');

  // 3D-режим
  await page.evaluate(() => BKM.app.store.set({ mode3d: true }));
  await page.waitForTimeout(800);
  await shot(page, 'place-3d.png');
  await page.evaluate(() => BKM.app.store.set({ mode3d: false }));

  // исследование: образец → предложение ассистента
  await page.click('[data-tab="research"]');
  await page.click('#rs-samples [data-sample]');
  await page.waitForTimeout(700);
  await shot(page, 'research.png');

  // экспертиза: работа в экспертизе, собранные рецензии, разбор методиста
  await page.click('[data-tab="review"]');
  await page.waitForTimeout(300);
  await page.evaluate(() => document.querySelector('#rv-main [data-act="take"]')?.click());
  await page.waitForTimeout(400);
  await page.evaluate(() => document.querySelector('#rv-main [data-act="all"]')?.click());
  await page.waitForTimeout(6200);
  await page.evaluate(() => {
    const el = document.querySelector('#rv-main');
    if (el) el.scrollTop = el.scrollHeight;
  });
  await page.waitForTimeout(300);
  await shot(page, 'review.png');

  // МАРСИ: разбор монолита
  await page.click('[data-tab="marsi"]');
  await page.click('#ms-samples [data-sample]');
  await page.waitForTimeout(700);
  await shot(page, 'marsi.png');
  await ctx.close();

  // мобильная ширина
  const mob = await browser.newContext({ viewport: { width: 375, height: 800 }, deviceScaleFactor: 2 });
  const mpage = await mob.newPage();
  mpage.on('pageerror', (e) => report.push({ error: e.message }));
  await mpage.goto(FILE);
  await mpage.waitForTimeout(1100);
  await shot(mpage, 'mobile.png');
  await mob.close();

  await browser.close();
  report.forEach((r) => console.log(`${r.error ? 'ОШИБКА: ' + r.error : `${r.name} ${r.kb} КБ`}`));
  const bad = report.filter((r) => r.error);
  process.exit(bad.length ? 1 : 0);
})();
