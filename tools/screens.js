/** 开始幕 / 结束幕 的截图与流程验证 */
import puppeteer from 'puppeteer';
import { resolve } from 'node:path';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const b = await puppeteer.launch({ executablePath: EDGE, headless:'new',
  args:['--no-sandbox','--use-gl=angle','--enable-unsafe-swiftshader','--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1280, height: 720 });
p.on('pageerror', e=>console.log('[ERR]', e.message));
p.on('console', m=>{ if(m.type()==='error' && !/favicon/.test(m.text())) console.log('[CERR]', m.text().slice(0,160)); });

await p.goto('http://localhost:5188/', { waitUntil:'domcontentloaded', timeout:30000 });
await p.waitForSelector('#enterBtn', { timeout: 30000 });
await new Promise(r=>setTimeout(r,1800));
await p.screenshot({ path: resolve('shots','ui-title.png') });
console.log('开始幕:', JSON.stringify(await p.evaluate(()=>({
  title: document.getElementById('title').className,
  ending: document.getElementById('ending').className,
  started: window.__state().started,
}))));

// 未入卷时点击不该推进任何东西
await p.mouse.move(640, 500);
await p.mouse.down(); await p.mouse.up();
await new Promise(r=>setTimeout(r,400));
console.log('未入卷时点击:', JSON.stringify(await p.evaluate(()=>window.__state())));

await p.click('#enterBtn');
await new Promise(r=>setTimeout(r,2600));
await p.screenshot({ path: resolve('shots','ui-after-enter.png') });
console.log('入卷后:', JSON.stringify(await p.evaluate(()=>({
  title: document.getElementById('title').className,
  started: window.__state().started,
  act: window.__state().id,
}))));

// 直接跳到最后一幕，做完动作，看结束幕
await p.evaluate(()=>window.__goto('loss'));
await new Promise(r=>setTimeout(r,1200));
for (let k=0;k<7;k++){
  await p.mouse.move(430+k*70, 505);
  await p.mouse.down(); await p.mouse.up();
  await new Promise(r=>setTimeout(r,340));
}
// 最后一幕会自动收束，等它走完雾吞过程即可
await new Promise(r=>setTimeout(r,32000));
await p.screenshot({ path: resolve('shots','ui-ending.png') });
console.log('终局:', JSON.stringify(await p.evaluate(()=>({
  ending: document.getElementById('ending').className,
  canAdvance: window.__state().canAdvance,
}))));
await b.close();
