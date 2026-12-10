/* ============================================================
   영어 과정 세션 시계가 «지난 시간» 을 센다 (2026-12-10 점검 english-10)
   ------------------------------------------------------------
   english.html 은 학원 화면이 아니라 성인 학습자 두 사람의 영어 과정 콘솔이다.
   그 세션 시계의 tick() 은 1초 타이머가 **불릴 때마다** 남은 초를 1 줄였다.
   휴대폰은 화면이 잠기거나 탭이 뒤로 가면 타이머를 멈춘다 — 그만큼 2시간 세션이
   길어지고 블록 끝 종이 늦게 울렸다.

   여기서는 타이머가 2분 동안 한 번도 안 불린 것을 흉내 낸다(마지막으로 센 시각을
   2분 앞으로 돌린다). 다음 한 번의 tick 에 시계가 2분을 따라잡아야 한다. 블록 끝을
   넘긴 만큼은 다음 블록에서 뺀다.

   고친 곳은 조각이다(eng2p/app/js/08_script.js · 10_run.js). english.html 은
   derive_app.py 가 만든 파생물이다.

   실행:  NODE_PATH=tests/node_modules node tests/english-clock.js
   ============================================================ */
'use strict';
const { spawn } = require('child_process');
const path = require('path');

const PLAYWRIGHT = process.env.PLAYWRIGHT_MODULE || 'playwright';
const CHROMIUM = process.env.CHROMIUM_PATH || undefined;
const PORT = Number(process.env.PORT || 8963);
const ROOT = path.join(__dirname, '..');

let fail = 0;
const chk = (n, ok, extra) => {
  console.log((ok ? '  PASS  ' : '  FAIL  ') + n + (extra ? '  ' + extra : ''));
  if (!ok) fail++;
};

let chromium;
try { ({ chromium } = require(PLAYWRIGHT)); }
catch (e) {
  if (process.env.REQUIRE_BROWSER) { console.log('실패: playwright 를 찾지 못했다 (REQUIRE_BROWSER 가 켜져 있다)'); process.exit(1); }
  console.log('건너뜀: playwright 를 찾지 못했다'); process.exit(0);
}

(async () => {
  const srv = spawn(process.execPath, ['-e', `
    const http=require('http'),fs=require('fs'),p=require('path');
    const T={'.html':'text/html; charset=utf-8','.js':'text/javascript','.json':'application/json','.css':'text/css','.mp3':'audio/mpeg'};
    http.createServer((q,s)=>{
      const f=p.join(${JSON.stringify(ROOT)}, decodeURIComponent(q.url.split('?')[0]));
      fs.readFile(f,(e,d)=>e?(s.writeHead(404),s.end()):(s.writeHead(200,{'Content-Type':T[p.extname(f)]||'application/octet-stream'}),s.end(d)));
    }).listen(${PORT});
  `], { stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 700));
  const browser = await chromium.launch(Object.assign({ args: ['--no-sandbox'] }, CHROMIUM ? { executablePath: CHROMIUM } : {}));
  try {
    const ctx = await browser.newContext({ serviceWorkers: 'block' });
    const p = await ctx.newPage();
    await p.route('**/*', r => r.request().url().startsWith(`http://localhost:${PORT}/`) ? r.continue() : r.abort());
    p.on('pageerror', () => {});
    await p.goto(`http://localhost:${PORT}/english.html`, { waitUntil: 'domcontentloaded' });
    await p.waitForTimeout(1500);
    const r = await p.evaluate(async () => {
      document.getElementById('tOne').click();
      await new Promise(res => setTimeout(res, 1300));
      const a = { idx: T.idx, left: T.left, run: T.run };
      clearInterval(T.tick);                 // 화면이 잠겨 타이머가 멈춘 것처럼
      T.last -= 120000;                      // 그동안 2분이 흘렀다
      tick();
      const b = { idx: T.idx, left: T.left };
      /* 블록 끝을 넘긴 경우: 남은 30초에서 90초가 흘렀다 */
      T.left = 30; T.last = Date.now() - 90000; T.carry = 0;
      const before = T.idx; tick();
      const c = { idx: T.idx, left: T.left, full: BLOCKS[T.idx] ? BLOCKS[T.idx].m * 60 : 0, before };
      T.run = false; clearInterval(T.tick);
      return { a, b, c };
    });
    chk('세션이 시작된다', r.a.run === true);
    chk('타이머가 2분 동안 안 불려도 다음 한 번에 2분을 따라잡는다', Math.abs((r.a.left - r.b.left) - 120) <= 1,
        `(${r.a.left}초 → ${r.b.left}초)`);
    chk('블록 끝을 넘긴 만큼은 다음 블록에서 뺀다', r.c.idx === r.c.before + 1 && Math.abs((r.c.full - r.c.left) - 60) <= 1,
        `(블록 ${r.c.before + 1} → ${r.c.idx + 1} · ${r.c.full - r.c.left}초 지남)`);
    await ctx.close();
  } finally {
    await browser.close();
    srv.kill();
  }
  console.log(fail ? `\n실패 ${fail}건` : '\n세션 시계가 지난 시간을 센다.');
  process.exit(fail ? 1 : 0);
})();
