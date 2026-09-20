/** 细查第八幕的标记交互 */
import puppeteer from 'puppeteer';
import { resolve } from 'node:path';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const b = await puppeteer.launch({ executablePath: EDGE, headless:'new',
  args:['--no-sandbox','--use-gl=angle','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1280, height: 720 });
p.on('pageerror', e=>console.log('[ERR]', e.message));
await p.goto('http://localhost:5188/', { waitUntil:'domcontentloaded', timeout:30000 });
await p.waitForSelector('#enterBtn', { timeout: 30000 }).catch(()=>{});
await p.click('#enterBtn').catch(()=>{});
await new Promise(r=>setTimeout(r,700));
await p.evaluate(()=>window.__goto('loss'));
await new Promise(r=>setTimeout(r,1400));

console.log('初始:', JSON.stringify(await p.evaluate(()=>window.__state())));

// 在画面各处点，看是不是任何地方都算
const spots = [[200,200],[640,360],[1100,600],[100,650],[1200,150]];
for (const [x,y] of spots) {
  await p.mouse.move(x,y);
  await p.mouse.down(); await p.mouse.up();
  await new Promise(r=>setTimeout(r,260));
  const s = await p.evaluate(()=>window.__state());
  console.log(`  点(${x},${y}) -> 进度 ${s.progress}  hint="${s.hint}"`);
}
console.log('结果:', JSON.stringify(await p.evaluate(()=>window.__state())));
await p.screenshot({ path: resolve('shots','dbg-marks.png') });
await b.close();
