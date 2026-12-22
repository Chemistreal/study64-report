/* ============================================================
   PRISM 리포트가 글자 하나까지 그대로인가 — 가짜 응답 44벌
   ------------------------------------------------------------
   2026-12-22 에 옛 렌더러(renderReport 를 겹겹이 감싸던 것)를 걷어냈다. 그때 걷기 전과
   뒤의 리포트가 같은지 이 자로 견줬다. 기준(report-same.json)은 **걷기 전** index.html 에서
   만든 것이다. 앞으로도 index.html 을 정리하다가 리포트나 시트로 가는 값이 모르는 새
   바뀌면 여기서 걸린다.

   응답: 모두 같은 번호 5벌 · 번갈아 3벌 · 한 극만 5점 12벌 · 한 극만 1점 12벌 · 무작위 12벌.
   견주는 것: 학생이 96문항을 답하고 «결과 분석하기» 를 누른 뒤의
     · #report 의 HTML (단추 줄과 전송 안내는 뺀다 — 단추를 더해도 빨간불이 안 되게)
     · 시트로 보내는 몸통 (보낸 시각 · 브라우저 정보는 뺀다)
     · 이 기기에 저장된 답
   앞의 몇 벌은 결과 링크(#s64=)로도 연다.

   리포트 글을 **일부러** 고쳤으면:  node tests/report-same.js --write
   다른 판을 재려면:                node tests/report-same.js --html 경로
   시계와 난수를 고정하고 창구는 가짜로 막는다. 운영 창구에는 닿지 않는다.
   ============================================================ */
'use strict';
const fs = require('fs'), http = require('http'), path = require('path'), crypto = require('crypto');
const PLAYWRIGHT = process.env.PLAYWRIGHT_MODULE || 'playwright';
const CHROMIUM = process.env.CHROMIUM_PATH || undefined;
const argv = process.argv.slice(2);
const FILE = argv.includes('--html') ? argv[argv.indexOf('--html') + 1] : path.join(__dirname, '..', 'index.html');
const GOLD = path.join(__dirname, 'report-same.json');
let chromium;
try { ({ chromium } = require(PLAYWRIGHT)); }
catch (e) {
  if (process.env.REQUIRE_BROWSER) { console.log('실패: playwright 를 찾지 못했다 (REQUIRE_BROWSER 가 켜져 있다)'); process.exit(1); }
  console.log('건너뜀: playwright 를 찾지 못했다'); process.exit(0);
}
const HTML = fs.readFileSync(FILE);
const Q = [...HTML.toString('utf8').matchAll(/\{id:(\d+),text:'[^']+',axis:'(\w+)',pole:'(\w+)'/g)].map(m => ({ id: +m[1], axis: m[2], pole: m[3] }));
const AXES = [['understanding', 'deep', 'practice'], ['execution', 'plan', 'situational'], ['autonomy', 'self', 'structured'],
  ['help', 'ask', 'solve'], ['errorStyle', 'complete', 'trial'], ['motivation', 'future', 'feedback']];
const POLES = AXES.flatMap(a => [a[1], a[2]]);
const NAMES = ['테스트갑', '가나중', '가상갑', '가상을', '가상병'];
const sha = s => crypto.createHash('sha256').update(s).digest('hex').slice(0, 20);
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const mk = f => { const a = {}; Q.forEach(q => { a[q.id] = f(q); }); return a; };
const SETS = [];
for (let v = 1; v <= 5; v++) SETS.push(['모두 ' + v, mk(() => v)]);
SETS.push(['번갈아 1·5', mk(q => q.id % 2 ? 1 : 5)], ['번갈아 5·1', mk(q => q.id % 2 ? 5 : 1)], ['차례 1~5', mk(q => q.id % 5 + 1)]);
POLES.forEach(p => SETS.push(['한 극만 5점 ' + p, mk(q => q.pole === p ? 5 : 1)]));
POLES.forEach(p => SETS.push(['한 극만 1점 ' + p, mk(q => q.pole === p ? 1 : 5)]));
for (let i = 0; i < 12; i++) { const r = rng(1000 + i); SETS.push(['무작위 ' + (i + 1), mk(() => 1 + Math.floor(r() * 5))]); }
const link = (a, n) => {
  const sc = p => { const x = Q.filter(q => q.pole === p).map(q => a[q.id]); return Math.round(x.reduce((s, v) => s + v, 0) / x.length / 5 * 100); };
  return '#s64=' + encodeURIComponent(Buffer.from(JSON.stringify({ v: 1, n, c: '', b: '', m: '', r: AXES.map(x => [sc(x[1]), sc(x[2])]), t: { g: '분석 가능', s: 88 } }), 'utf8').toString('base64'));
};

(async () => {
  const srv = http.createServer((q, r) => { r.setHeader('Content-Type', 'text/html;charset=utf-8'); r.end(HTML); });
  await new Promise(r => srv.listen(0, r));
  const BASE = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const browser = await chromium.launch({ executablePath: CHROMIUM });
  async function one(a, name, viaLink) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const p = await ctx.newPage(); const sent = [];
    p.on('dialog', d => d.accept());
    await p.route('**/*', r => {
      const u = r.request().url(); if (u.startsWith('http://127.0.0.1')) return r.continue();
      if (/script\.google/.test(u)) { if (r.request().method() === 'POST') sent.push(r.request().postData() || ''); return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"ok":true}' }); }
      return r.abort();
    });
    await p.clock.install({ time: new Date('2026-12-22T01:00:00Z') });
    await p.addInitScript(() => { let a = 12345; Math.random = () => { a = (a * 16807) % 2147483647; return a / 2147483647; }; });
    await p.goto(BASE + (viaLink ? link(a, name) : ''), { waitUntil: 'domcontentloaded' });
    await p.clock.runFor(1500);
    let kept = '';
    if (!viaLink) {
      await p.fill('#studentName', name);
      await p.evaluate(() => window.prismStart()); await p.clock.runFor(500);
      await p.evaluate(a => { for (let q = 1; q <= 96; q++) window.selectAnswer(q, a[q]); }, a); await p.clock.runFor(400);
      kept = await p.evaluate(() => localStorage.getItem('studyPatternAnswers'));
      await p.evaluate(() => { window.__done = 0; window.calculateResult().then(() => { window.__done = 1; }); });
      for (let i = 0; i < 40; i++) { await p.clock.runFor(200); if (await p.evaluate(() => window.__done)) break; }
    }
    await p.clock.runFor(1500); await p.waitForTimeout(20); await p.clock.runFor(3000);
    const html = await p.evaluate(() => {
      if (!document.getElementById('myCleanReport')) return '';
      const c = document.getElementById('report').cloneNode(true);
      c.querySelectorAll('.s64bar,.s64btns,#prismSendNotice').forEach(e => e.remove());
      return c.innerHTML;
    });
    await ctx.close();
    const body = sent.map(s => { const j = JSON.parse(s); j.submittedAtClient = ''; j.browserInfo = ''; return JSON.stringify(j); });
    return { html, len: html.length, r: sha(html), s: viaLink ? '' : sha(body.join('\n')), k: viaLink ? '' : sha(kept || ''), n: sent.length };
  }
  const jobs = SETS.map(([t, a], i) => ['응시 · ' + t, a, NAMES[i % NAMES.length], false])
    .concat(SETS.filter((_, i) => i % 6 === 0).map(([t, a], i) => ['링크 · ' + t, a, NAMES[i % NAMES.length], true]));
  const out = {}; let k = 0;
  const work = async () => { while (k < jobs.length) { const j = jobs[k++]; out[j[0]] = await one(j[1], j[2], j[3]); } };
  await Promise.all([work(), work(), work()]);
  await browser.close(); srv.close();
  const now = {}; for (const j of jobs) { const o = out[j[0]]; now[j[0]] = [o.r, o.s, o.k, o.len]; }
  const empty = jobs.filter(j => !out[j[0]].html).map(j => j[0]);
  const noSend = jobs.filter(j => out[j[0]].n !== (j[3] ? 0 : 1)).map(j => j[0]);
  const kinds = new Set(Object.values(now).map(x => x[0])).size;
  if (argv.includes('--write')) {
    if (empty.length) { console.log('실패: 리포트가 안 뜬 응답이 있다 — ' + empty.join(', ')); process.exit(1); }
    fs.writeFileSync(GOLD, '{\n' + Object.keys(now).map(k => '  ' + JSON.stringify(k) + ': ' + JSON.stringify(now[k])).join(',\n') + '\n}\n');
    console.log('기준을 적었다 · ' + jobs.length + '벌'); return;
  }
  const gold = JSON.parse(fs.readFileSync(GOLD, 'utf8')); let fail = 0;
  const chk = (n, bad, extra) => { console.log((bad.length ? '  FAIL  ' : '  PASS  ') + n + (extra ? '  ' + extra : '') + (bad.length ? '  → ' + bad.slice(0, 5).join(', ') : '')); if (bad.length) fail++; };
  chk('모든 응답에서 리포트가 뜬다', empty, `(${jobs.length}벌)`);
  chk('응답이 다르면 리포트도 다르다(빈 껍데기를 견주고 있지 않다)', kinds >= SETS.length - 3 ? [] : ['서로 다른 리포트 ' + kinds + '벌'], `(${kinds}가지)`);
  chk('기준과 벌 수가 같다', Object.keys(gold).filter(k => !now[k]).concat(Object.keys(now).filter(k => !gold[k])));
  const diff = i => Object.keys(now).filter(k => gold[k] && gold[k][i] !== now[k][i]);
  chk('리포트 HTML 이 글자 하나까지 같다', diff(0));
  chk('시트로 가는 몸통이 같다', diff(1));
  chk('이 기기에 저장되는 답이 같다', diff(2));
  chk('응시는 꼭 한 번 보내고, 링크로 열면 안 보낸다', noSend);
  console.log(fail ? `\n실패 ${fail}건 — 일부러 고친 글이면 node tests/report-same.js --write` : '\n전부 통과');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('실패:', e); process.exit(1); });
