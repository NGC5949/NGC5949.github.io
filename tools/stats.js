import puppeteer from 'puppeteer';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const browser = await puppeteer.launch({ executablePath: EDGE, headless: 'new',
  args: ['--no-sandbox','--use-gl=angle','--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
await page.setViewport({ width: 1200, height: 700 });
await page.goto('http://localhost:5188/', { waitUntil: 'domcontentloaded', timeout: 30000 });
await new Promise(r => setTimeout(r, 8000));
const r = await page.evaluate(async () => {
  const t0 = performance.now(); let n = 0;
  await new Promise(res => { (function tick(){ n++; if(n>=60) return res(); requestAnimationFrame(tick); })(); });
  const ms = performance.now() - t0;
  return { fps: Math.round(n/(ms/1000)) };
});
console.log('FPS:', r.fps);
await browser.close();
