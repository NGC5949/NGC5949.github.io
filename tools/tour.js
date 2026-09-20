/**
 * 分幕巡览 —— 八幕各截一张图。
 * 用法: node tools/tour.js [前缀]
 */
import puppeteer from 'puppeteer';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const OUT = resolve(ROOT, 'shots');
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = process.env.PORT || 5188;
const prefix = process.argv[2] || 'tour';


const ACTS = process.argv[3] ? process.argv[3].split(',') : ['river', 'grove', 'cliff', 'passage', 'paradise', 'feast', 'history', 'loss'];

async function main() {
  await mkdir(OUT, { recursive: true });
  const browser = await puppeteer.launch({
    executablePath: EDGE, headless: 'new',
    args: ['--no-sandbox', '--use-gl=angle', '--enable-unsafe-swiftshader', '--hide-scrollbars'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1600, height: 900, deviceScaleFactor: 1 });

  const errs = [];
  page.on('pageerror', (e) => errs.push('PAGEERROR: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('CONSOLE: ' + m.text()); });

  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'domcontentloaded', timeout: 45000 });
  // 开始幕要点「入卷」才进游戏
  await page.waitForSelector('#enterBtn', { timeout: 30000 }).catch(() => {});
  await page.click('#enterBtn').catch(() => {});
  await new Promise((r) => setTimeout(r, 800));

  for (const [i, id] of ACTS.entries()) {
    const info = await page.evaluate((x) => window.__goto(x), id);
    await new Promise((r) => setTimeout(r, 1400));
    await page.screenshot({ path: resolve(OUT, `${prefix}-${i + 1}-${id}.png`) });
    console.log(`${String(i + 1).padStart(2)} ${id.padEnd(10)} ->`, JSON.stringify(info));
  }

  if (errs.length) {
    console.log('ERRORS(' + errs.length + '):');
    for (const e of [...new Set(errs)].slice(0, 12)) console.log('  ', e);
  } else {
    console.log('ERRORS: none');
  }
  await browser.close();
}

main().catch((e) => { console.error('FAIL:', e.message); process.exit(1); });
