/**
 * 无头截图 —— 视觉自查工具。
 *
 * 用法:
 *   node tools/shoot.js [输出名] [等待秒数]
 *
 * 用 Edge 走 headless=new，因为实测只有它能拿到完整的 WebGL 2.0
 * （通过 Direct3D11）。chrome-headless-shell 会因 GL 初始化失败而退出。
 */
import puppeteer from 'puppeteer';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const OUT_DIR = resolve(ROOT, 'shots');

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = process.env.PORT || 5188;

const name = process.argv[2] || 'shot';
const waitSec = Number(process.argv[3] || 6);

const width = Number(process.env.W || 1600);
const height = Number(process.env.H || 900);

async function main() {
  await mkdir(OUT_DIR, { recursive: true });

  const browser = await puppeteer.launch({
    executablePath: EDGE,
    headless: 'new',
    args: [
      '--no-sandbox',
      '--use-gl=angle',
      '--enable-unsafe-swiftshader',
      '--hide-scrollbars',
      '--mute-audio',
    ],
  });

  const page = await browser.newPage();
  await page.setViewport({ width, height, deviceScaleFactor: 1 });

  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push('CONSOLE: ' + m.text());
  });
  page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message));
  page.on('requestfailed', (r) => errors.push('REQFAIL: ' + r.url() + ' ' + (r.failure()?.errorText || '')));

  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'domcontentloaded', timeout: 45000 });

  // 点「入卷」进游戏，再等场景稳定
  await page.waitForSelector('#enterBtn', { timeout: 30000 }).catch(() => {});
  await page.click('#enterBtn').catch(() => {});
  await new Promise((r) => setTimeout(r, 1600));

  const file = resolve(OUT_DIR, `${name}.png`);
  await page.screenshot({ path: file });

  // 顺手取一些运行时信息，便于判断是否真的渲染了
  const info = await page.evaluate(() => {
    const c = document.getElementById('scene');
    const gl = c && (c.getContext('webgl2') || c.getContext('webgl'));
    return {
      canvas: c ? `${c.width}x${c.height}` : 'none',
      gl: gl ? gl.getParameter(gl.VERSION) : 'none',
      line: (document.getElementById('line') || {}).textContent || '',
      title: document.getElementById('title')?.className || '',
    };
  });

  console.log('SHOT  ->', file);
  console.log('INFO  ->', JSON.stringify(info));
  if (errors.length) {
    console.log('ERRORS(' + errors.length + '):');
    for (const e of errors.slice(0, 15)) console.log('  ', e);
  } else {
    console.log('ERRORS: none');
  }

  await browser.close();
}

main().catch((e) => { console.error('FAIL:', e.message); process.exit(1); });
