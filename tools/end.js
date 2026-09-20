/** 第八幕：做记号 -> 站定 -> 转身回望 -> 雾吞来路 */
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
await p.screenshot({ path: resolve('shots','end-0-before.png') });
console.log('0 未做记号      ', JSON.stringify(await p.evaluate(()=>window.__probe())));

// 插五根
for (let k=0;k<7;k++){
  await p.mouse.move(430+k*70, 505);
  await p.mouse.down(); await p.mouse.up();
  await new Promise(r=>setTimeout(r,340));
}
await new Promise(r=>setTimeout(r,1800));
await p.screenshot({ path: resolve('shots','end-1-planted.png') });
console.log('1 五根插好      ', JSON.stringify(await p.evaluate(()=>window.__probe())));

for (const [sec,label] of [[6,'2 开始转身'],[8,'3 转身中'],[8,'4 雾涌上来'],[10,'5 记号消失']]) {
  await new Promise(r=>setTimeout(r,sec*1000));
  await p.screenshot({ path: resolve('shots',`end-${label}.png`) });
  console.log(label.padEnd(14), JSON.stringify(await p.evaluate(()=>window.__probe())));
}
console.log('末态:', JSON.stringify(await p.evaluate(()=>window.__state())));
await b.close();
