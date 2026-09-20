/**
 * 动作验证 —— 八幕，八种动作，逐一断言可推进。
 */
import puppeteer from 'puppeteer';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const browser = await puppeteer.launch({ executablePath: EDGE, headless:'new',
  args:['--no-sandbox','--use-gl=angle','--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
page.on('pageerror', e => console.log('[PAGEERROR]', e.message));
page.on('console', m => { if (m.type()==='error' && !/favicon/.test(m.text())) console.log('[ERR]', m.text().slice(0,140)); });

await page.goto('http://localhost:5188/', { waitUntil:'domcontentloaded', timeout:30000 });
// 开始幕要点「入卷」才进游戏
  await page.waitForSelector('#enterBtn', { timeout: 30000 }).catch(() => {});
  await page.click('#enterBtn').catch(() => {});
await new Promise(r=>setTimeout(r,700));

const st = () => page.evaluate(()=>window.__state());
const hold = (on) => page.evaluate(o=>window.__hold(o), on);
const wait = (ms) => new Promise(r=>setTimeout(r,ms));

// 拖拽：真实鼠标按下 -> 移动 -> 抬起
async function drag(px, py, dx, dy, steps=14) {
  await page.mouse.move(px, py);
  await page.mouse.down();
  for (let i=1;i<=steps;i++) {
    await page.mouse.move(px + dx*i/steps, py + dy*i/steps);
    await wait(16);
  }
  await page.mouse.up();
}

const PLANS = {
  river:    { act: '撑篙', do: async ()=>{ for(let k=0;k<3;k++){ await drag(640,400,-260,240); await wait(500);} } },
  grove:    { act: '拨枝', do: async ()=>{ for(const d of [[-260,0],[260,0],[-260,0]]){ await drag(640,400,d[0],d[1]); await wait(500);} } },
  cliff:    { act: '觅光', do: async ()=>{ const p=await page.evaluate(()=>{const v=window.__actPoint('cave'); return v;}); await page.mouse.move(p.sx,p.sy); await wait(2200); } },
  passage:  { act: '侧身', do: async ()=>{ await hold(true); await wait(5200); } },
  paradise: { act: '注酒', do: async ()=>{ await hold(true); await wait(1500); await hold(false); await wait(400); } },
  feast:    { act: '递碗', do: async ()=>{ const g=await page.evaluate(()=>window.__actPoint('bowl')); const t=await page.evaluate(()=>window.__actPoint('hand'));
                await page.mouse.move(g.sx,g.sy); await page.mouse.down(); await wait(120);
                for(let i=1;i<=16;i++){ await page.mouse.move(g.sx+(t.sx-g.sx)*i/16, g.sy+(t.sy-g.sy)*i/16); await wait(20);} await page.mouse.up(); await wait(500); } },
  history:  { act: '引水', do: async ()=>{ for(let k=0;k<6;k++){ await page.mouse.move(560+k*40, 470); await page.mouse.down(); await page.mouse.up(); await wait(320);} } },
  loss:     { act: '志路', do: async ()=>{ for(let k=0;k<7;k++){ await page.mouse.move(480+k*55, 500); await page.mouse.down(); await page.mouse.up(); await wait(340);} await wait(33000); } },
};

let pass = 0, fail = 0;
for (const [id, plan] of Object.entries(PLANS)) {
  await page.evaluate(x=>window.__goto(x), id);
  await wait(1200);
  const s0 = await st();
  process.stdout.write(`${String(s0.index+1).padStart(2)} ${id.padEnd(9)} ${plan.act.padEnd(4)} `);
  await plan.do();
  await wait(600);
  const s1 = await st();
  /*
   * 最后一幕会自己收束（记号被雾吃掉后直接进终章），
   * 所以断言要放宽：可推进，或者已经进了结束幕，都算通过。
   */
  const endingUp = await page.evaluate(
    () => !document.getElementById('ending').classList.contains('gone'));
  const ok = s1.canAdvance || endingUp;
  const how = endingUp ? '已自动收束进终章' : `动作=${s1.action ?? '完成'}`;
  console.log(ok ? `可推进 ✓   (${how})` : `卡住 ✗  action=${s1.action} prog=${s1.progress} hint="${s1.hint}"`);
  ok ? pass++ : fail++;
}
console.log(`\n通过 ${pass} / ${pass+fail}`);
await browser.close();
