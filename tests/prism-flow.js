/* ============================================================
   PRISM 학생 흐름 — 실제 화면을 열어 «사람이 겪는 일» 을 잰다
   ------------------------------------------------------------
   prism_regression.js 는 jsdom 으로 함수를 부른다. 그것으로는 안 보이는
   것이 있다 — 단추를 눌렀을 때 저장된 답이 어떻게 되는지, 창구가 500 을
   주면 학생이 무엇을 보는지, 꾸민 링크가 선생님 브라우저에서 무엇을
   돌리는지. 2026-12-10 점검에서 셋 다 «아무도 안 쟀다» 로 나왔다.

   ⚠ **운영 창구에는 한 번도 안 닿는다.** script.google.com 은 장면마다
     가짜 대답(route)으로 막고, 그 밖의 바깥 주소(글꼴 등)는 끊는다.

   실행:
       PLAYWRIGHT_MODULE=… node tests/prism-flow.js
   ============================================================ */
'use strict';
const { spawn } = require('child_process');
const path = require('path');

const PLAYWRIGHT = process.env.PLAYWRIGHT_MODULE || 'playwright';
const CHROMIUM = process.env.CHROMIUM_PATH || undefined;
const PORT = Number(process.env.PORT || 8961);
const ROOT = path.join(__dirname, '..');
const BASE = `http://localhost:${PORT}/`;

let fail = 0;
const chk = (n, ok, extra) => {
  console.log((ok ? '  PASS  ' : '  FAIL  ') + n + (extra ? '  ' + extra : ''));
  if (!ok) fail++;
};

let chromium;
try { ({ chromium } = require(PLAYWRIGHT)); }
catch (e) {
  if (process.env.REQUIRE_BROWSER) {
    console.log('실패: playwright 를 찾지 못했다 (REQUIRE_BROWSER 가 켜져 있다)');
    process.exit(1);
  }
  console.log('건너뜀: playwright 를 찾지 못했다'); process.exit(0);
}

/* 꾸민 링크 — #s64= 뒤에 실리는 JSON 을 그대로 만든다 */
function s64(obj) {
  return '#s64=' + encodeURIComponent(Buffer.from(JSON.stringify(obj), 'utf8').toString('base64'));
}
const R12 = [[80, 40], [70, 50], [85, 35], [40, 75], [90, 45], [60, 70]];

/* 창구 흉내. way 에 따라 대답을 바꾸고, 받은 몸통을 sent 에 모은다. */
async function gate(page, way, sent) {
  await page.route('**/*', route => {
    const u = route.request().url();
    if (u.startsWith(BASE)) return route.continue();
    if (/script\.google(usercontent)?\.com/.test(u)) {
      if (route.request().method() === 'POST') sent.push(route.request().postData() || '');
      const w = typeof way === 'function' ? way() : way;
      if (w === 'ok') return route.fulfill({ status: 200, contentType: 'application/json',
        headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"ok":true}' });
      if (w === 'error') return route.fulfill({ status: 500, contentType: 'text/plain',
        headers: { 'Access-Control-Allow-Origin': '*' }, body: 'boom' });
      if (w === 'login') return route.fulfill({ status: 200, contentType: 'text/html',
        headers: { 'Access-Control-Allow-Origin': '*' }, body: '<html><body>로그인</body></html>' });
      if (w === 'hang') return;           // 대답 없음
      return route.abort();               // 끊김
    }
    return route.abort();                 // 그 밖의 바깥 주소는 모두 끊는다
  });
}

const SCENES = [];
const scene = (name, fn) => SCENES.push([name, fn]);

/* ── prism-3 · 꾸민 결과 링크가 스크립트를 돌리지 않는다 ───────────── */
scene('꾸민 결과 링크 (#s64 의 b · m · c · n)', async (browser) => {
  const bad = '<img src=x onerror="window.__xss=(window.__xss||0)+1">';
  for (const [field, obj] of [
    ['b', { v: 1, n: '테스트갑', c: 'x', b: bad, m: '완성 목표 모드', r: R12 }],
    ['m', { v: 1, n: '테스트갑', c: 'x', b: '개념 설계자형', m: bad, r: R12 }],
    ['c', { v: 1, n: '테스트갑', c: bad, b: '', m: '', r: R12 }],
    ['n', { v: 1, n: bad, c: '', b: '', m: '', r: R12 }],
    ['r', { v: 1, n: '테스트갑', r: [[bad, 1e9], [-5, 'x'], [50, 50], [50, 50], [50, 50], [50, 50]] }],
  ]) {
    const ctx = await browser.newContext({ serviceWorkers: 'block' });
    const p = await ctx.newPage();
    const sent = [];
    await gate(p, 'ok', sent);
    p.on('pageerror', () => {});
    await p.goto(BASE + 'index.html' + s64(obj), { waitUntil: 'domcontentloaded' });
    await p.waitForTimeout(2600);
    const r = await p.evaluate(() => ({
      xss: window.__xss || 0,
      report: !!document.getElementById('myCleanReport'),
      imgs: document.querySelectorAll('#report img[src="x"]').length,
    }));
    chk(`${field} 칸에 꾸민 값 → 스크립트 0회 · 꾸민 태그 0개`, r.xss === 0 && r.imgs === 0,
        `(실행 ${r.xss}회 · 태그 ${r.imgs}개)`);
    chk(`${field} 칸을 꾸며도 리포트는 그려진다`, r.report);
    chk(`${field} · 링크로 연 리포트는 다시 보내지 않는다`, sent.length === 0, `(${sent.length}건)`);
    await ctx.close();
  }
  /* 선생님 복원 주소(?adminRestore=1&n=…)의 이름 칸도 같은 꼴로 본다 */
  const ctx = await browser.newContext({ serviceWorkers: 'block' });
  const p = await ctx.newPage();
  const sent = [];
  await gate(p, 'ok', sent);
  p.on('pageerror', () => {});
  const a = '3'.repeat(96);
  await p.goto(BASE + 'index.html?adminRestore=1&a=' + a + '&n=' + encodeURIComponent(bad),
               { waitUntil: 'domcontentloaded' });
  await p.waitForTimeout(3200);
  const r = await p.evaluate(() => ({ xss: window.__xss || 0,
    imgs: document.querySelectorAll('img[src="x"]').length,
    report: !!document.getElementById('myCleanReport') }));
  chk('복원 주소의 n 칸에 꾸민 값 → 스크립트 0회 · 꾸민 태그 0개', r.xss === 0 && r.imgs === 0,
      `(실행 ${r.xss}회 · 태그 ${r.imgs}개)`);
  chk('복원 주소로 리포트가 그려진다', r.report);
  chk('복원 주소는 다시 보내지 않는다', sent.length === 0, `(${sent.length}건)`);
  await ctx.close();
});

/* 이름을 넣고 검사를 시작해 n 문항을 답한다(보기 단추를 누르는 것과 같은 길) */
async function answerSome(p, name, n, pick) {
  await p.fill('#studentName', name);
  await p.evaluate(() => window.startTest());
  await p.waitForTimeout(300);
  await p.evaluate(([n, pk]) => {
    for (let i = 1; i <= n; i++) window.selectAnswer(i, pk ? ((i * 7) % 5) + 1 : 4);
  }, [n, !!pick]);
  await p.waitForTimeout(200);
}
const stored = p => p.evaluate(() => {
  try { return JSON.parse(localStorage.getItem('studyPatternAnswers') || '{}'); } catch (e) { return {}; }
});

/* ── prism-1 · 데모 단추가 풀던 답을 지우지도, 보내지도 않는다 ─────── */
scene('데모 결과 보기', async (browser) => {
  const ctx = await browser.newContext({ serviceWorkers: 'block' });
  const p = await ctx.newPage();
  const sent = [];
  await gate(p, 'ok', sent);
  p.on('pageerror', () => {});
  await p.goto(BASE + 'index.html', { waitUntil: 'domcontentloaded' });
  await p.waitForTimeout(600);
  const hidden = await p.evaluate(() => { const b = document.getElementById('demoBtn');
    return !b || b.hidden || getComputedStyle(b).display === 'none'; });
  chk('대문에는 데모 단추가 안 보인다(?demo=1 일 때만)', hidden);

  await answerSome(p, '테스트갑', 40, true);
  const before = await stored(p);
  chk('40문항을 답해 두었다', Object.keys(before).length === 40, `(${Object.keys(before).length}개)`);

  await p.goto(BASE + 'index.html?demo=1', { waitUntil: 'domcontentloaded' });
  await p.waitForTimeout(600);
  let asked = 0;
  p.once('dialog', d => { asked++; d.dismiss(); });
  await p.click('#demoBtn');
  await p.waitForTimeout(400);
  const afterNo = await stored(p);
  chk('누르면 먼저 묻는다', asked === 1, `(확인창 ${asked}번)`);
  chk('«아니오» 면 아무것도 안 바뀐다', JSON.stringify(afterNo) === JSON.stringify(before)
      && !(await p.evaluate(() => !!document.getElementById('myCleanReport'))));

  p.once('dialog', d => { asked++; d.accept(); });
  await p.click('#demoBtn');
  await p.waitForTimeout(3500);
  const after = await stored(p);
  const r = await p.evaluate(() => ({
    report: !!document.getElementById('myCleanReport'),
    banner: !!document.getElementById('prismDemoBanner'),
    head: (document.getElementById('myCleanReport') || {}).textContent || '',
  }));
  chk('데모 리포트가 그려지고 «데모» 띠가 붙는다', r.report && r.banner);
  chk('풀던 답 40개가 한 칸도 안 바뀐다', JSON.stringify(after) === JSON.stringify(before),
      `(저장된 답 ${Object.keys(after).length}개)`);
  chk('데모 리포트에 학생 이름이 안 실린다', r.head.indexOf('테스트갑') < 0);
  chk('데모는 서버로 보내지 않는다', sent.length === 0, `(${sent.length}건)`);
  await ctx.close();
});

/* 96문항을 다 답하고 «결과 분석하기» 까지 */
async function finishTest(p, name) {
  await answerSome(p, name, 96, true);
  await p.evaluate(() => window.calculateResult());
  await p.waitForTimeout(6500);
}
const pending = p => p.evaluate(() => {
  try { return JSON.parse(localStorage.getItem('study64_submit_pending_v1') || '[]'); } catch (e) { return []; }
});

/* ── prism-2 · 전송이 실패하면 학생이 알고, 다음에 다시 보낸다 ─────── */
scene('결과 전송 실패 · 다시 보내기', async (browser) => {
  for (const [way, label, extra] of [
    ['ok', '정상(JSON ok)', 0],
    ['error', '서버 500', 0],
    ['login', '로그인 화면(200 HTML)', 0],
    ['dead', '끊김', 0],
    ['hang', '대답 없음', 16000],
  ]) {
    const ctx = await browser.newContext({ serviceWorkers: 'block' });
    const p = await ctx.newPage();
    const sent = [];
    let now = way;
    await gate(p, () => now, sent);
    p.on('pageerror', () => {});
    p.on('dialog', d => d.accept());
    await p.goto(BASE + 'index.html', { waitUntil: 'domcontentloaded' });
    await p.waitForTimeout(500);
    await finishTest(p, '가나중');
    if (extra) await p.waitForTimeout(extra);
    const q = await pending(p);
    const box = await p.evaluate(() => { const b = document.getElementById('prismSendNotice');
      return b && b.className === 'prismSendFail' ? b.innerText : ''; });
    if (way === 'ok') {
      chk(`${label} · 1건 보내고, 대기열이 빈다`, sent.length === 1 && q.length === 0, `(보냄 ${sent.length} · 대기 ${q.length})`);
      chk(`${label} · 실패 안내가 안 뜬다`, !box);
      await ctx.close(); continue;
    }
    chk(`${label} · 학생 화면에 «전달되지 않았습니다» 가 뜬다`, /전달되지 않았습니다/.test(box), box ? '' : '(안내 없음)');
    chk(`${label} · 결과 링크 복사 단추가 같이 있다`, /결과 링크 복사/.test(box));
    chk(`${label} · 못 닿은 제출이 이 기기에 남는다`, q.length === 1 && q[0].p && q[0].p.studentName === '가나중',
        `(대기 ${q.length}건)`);
    /* 창구가 살아난 뒤 다시 열면 보내고 대기열을 비운다 */
    now = 'ok'; const before = sent.length;
    await p.goto(BASE + 'index.html', { waitUntil: 'domcontentloaded' });
    await p.waitForTimeout(3500);
    const q2 = await pending(p);
    chk(`${label} · 다시 열면 한 번 더 보내고 대기열이 빈다`, sent.length === before + 1 && q2.length === 0,
        `(다시 보냄 ${sent.length - before} · 대기 ${q2.length})`);
    await ctx.close();
  }
});

/* ── prism-2 · 관리자 수기 입력이 «저장 완료» 를 함부로 말하지 않는다 ── */
scene('관리자 수기 입력 저장 안내', async (browser) => {
  for (const [way, want, label] of [['ok', /저장 완료\(시트 확인\)/, '정상'],
                                     ['error', /⚠ 시트 저장 실패/, '서버 500']]) {
    const ctx = await browser.newContext({ serviceWorkers: 'block' });
    const p = await ctx.newPage();
    const sent = [];
    await gate(p, way, sent);
    p.on('pageerror', () => {});
    p.on('dialog', d => d.accept());
    await p.goto(BASE + 'index.html?admin=1', { waitUntil: 'domcontentloaded' });
    await p.waitForTimeout(900);
    await p.evaluate(() => {
      document.getElementById('paeName').value = '테스트을';
      for (let q = 1; q <= 96; q++) window.prismAdminPick(q, ((q * 3) % 5) + 1);
      window.prismAdminRun();
    });
    let toast = '';
    for (let i = 0; i < 20 && !toast; i++) {
      await p.waitForTimeout(300);
      toast = await p.evaluate(() => { const t = document.getElementById('paeBatchToast'); return t ? t.textContent : ''; });
    }
    chk(`${label} · 안내가 시트 대답과 맞다`, want.test(toast), `(«${toast}»)`);
    await ctx.close();
  }
});

/* ── security-8 · 학생 첫 화면에 관리자 단추가 없다 ────────────────── */
scene('관리자 단추와 저장 기록', async (browser) => {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 800 } });
  const p = await ctx.newPage();
  const sent = [];
  await gate(p, 'ok', sent);
  p.on('pageerror', () => {});
  await p.addInitScript(() => {
    const ans = {}; for (let q = 1; q <= 96; q++) ans[q] = (q * 7) % 5 + 1;
    if (!localStorage.getItem('studyPatternAnswers')) localStorage.setItem('studyPatternAnswers', '{"1":2,"2":4}');
    if (!localStorage.getItem('prism_records_v1')) localStorage.setItem('prism_records_v1', JSON.stringify([
      { id: 't1', name: '가상학생일', ts: Date.now(), answers: ans, poles: {}, qc: { level: 'high', reliability: 90 } },
      { id: 't2', name: '가상학생이', ts: Date.now(), answers: ans, poles: {}, qc: { level: 'low', reliability: 20 } }]));
  });
  const fab = () => p.evaluate(() => { const b = document.getElementById('prismAdminFab');
    return !!b && getComputedStyle(b).display !== 'none' && b.offsetWidth > 0; });
  await p.goto(BASE + 'index.html', { waitUntil: 'domcontentloaded' });
  await p.waitForTimeout(500);
  chk('학생 첫 화면에 «OMR 수기입력» 단추가 안 보인다', !(await fab()));
  await p.goto(BASE + 'index.html#admin', { waitUntil: 'domcontentloaded' });
  await p.waitForTimeout(500);
  chk('주소 끝에 #admin 을 붙이면 보인다', await fab());
  await p.evaluate(() => window.prismRecordsOpen());
  await p.waitForTimeout(300);
  const w = await p.evaluate(() => (document.querySelector('#prismRecordsBody .prDeviceWarn') || {}).textContent || '');
  chk('저장 기록 머리에 «이 기기에 2명» 과 «내보내고 지우기» 가 있다', /2명/.test(w) && /내보내고 지우기/.test(w), `(«${w.slice(0, 60)}»)`);

  /* «리포트» 단추: 2026-12-22 까지 눌러도 리포트가 열리지 않았다(이름·빈 문항 확인에 걸렸다) */
  await p.click('#prismRecordsBody .prRowBtn.go');
  await p.waitForTimeout(3000);
  const rep = await p.evaluate(() => { const r = document.getElementById('myCleanReport'), b = document.getElementById('prismDemoBanner');
    return { h: r ? r.offsetHeight : 0, head: r ? r.textContent.slice(0, 400) : '', bar: b ? b.textContent : '', left: localStorage.getItem('studyPatternAnswers') }; });
  chk('저장 기록의 «리포트» 를 누르면 그 학생 리포트가 열린다', rep.h > 1500 && /학생일/.test(rep.head) && /저장 기록에서 연/.test(rep.bar), `(높이 ${rep.h})`);
  chk('그 리포트는 시트로 다시 안 가고, 이 기기에서 풀던 답도 그대로다', sent.length === 0 && rep.left === '{"1":2,"2":4}', `(${sent.length}건 · ${rep.left})`);
  await ctx.close();
});

/* ── 대문 단추 · 리포트 제목 줄 ───────────────────────────────────── */
scene('대문 «논문 기반 프레임 보기» 와 리포트 제목 줄', async (browser) => {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1100, height: 900 } });
  const p = await ctx.newPage();
  await gate(p, 'ok', []);
  p.on('pageerror', () => {});
  await p.goto(BASE + 'index.html', { waitUntil: 'domcontentloaded' });
  await p.waitForTimeout(500);
  await p.click('text=논문 기반 프레임 보기');
  await p.waitForTimeout(300);
  const h = await p.evaluate(() => (document.getElementById('framePreviewFinal') || {}).offsetHeight || 0);
  chk('«논문 기반 프레임 보기» 를 누르면 설명 칸이 보인다', h > 80, `(높이 ${h})`);
  await p.goto('about:blank');
  await p.goto(BASE + 'index.html' + s64({ v: 1, n: '테스트갑', r: R12 }), { waitUntil: 'domcontentloaded' });
  await p.waitForTimeout(1500);
  const gap = await p.evaluate(() => [...document.querySelectorAll('#myCleanReport .eliteNumHead')].filter(e => e.offsetParent)
    .map(e => Math.round(e.children[1].getBoundingClientRect().left - e.children[0].getBoundingClientRect().right)));
  chk('넓은 화면에서도 번호와 제목이 붙어 있다', gap.length > 3 && gap.every(g => g <= 20), `(사이 ${gap.join('·')}px)`);
  chk('리포트에는 대문의 프레임 설명 칸이 끼지 않는다', !(await p.evaluate(() => (document.getElementById('framePreviewFinal') || {}).offsetHeight)));
  await ctx.close();
});

/* ── prism-6 · 공용 기기: 앞 학생 답이 다음 학생에게 넘어가지 않는다 ── */
scene('공용 기기 · 이어서 하기', async (browser) => {
  const ctx = await browser.newContext({ serviceWorkers: 'block' });
  const p = await ctx.newPage();
  const sent = [];
  let way = 'ok';
  await gate(p, () => way, sent);
  p.on('pageerror', () => {});
  const dialogs = [];
  p.on('dialog', d => { dialogs.push(d.message()); d.accept(); });
  await p.goto(BASE + 'index.html', { waitUntil: 'domcontentloaded' });
  await p.waitForTimeout(600);
  await p.click('#startBtn');
  await p.waitForTimeout(300);
  const blocked = await p.evaluate(() => ({ msg: !document.getElementById('prismNameMsg').hidden,
    test: !document.getElementById('testArea').classList.contains('hide') }));
  chk('이름 없이 «검사 시작» 을 누르면 이름부터 적게 한다', blocked.msg && !blocked.test);

  await p.fill('#studentName', '테스트갑');
  await p.click('#startBtn');
  await p.waitForTimeout(300);
  await p.evaluate(() => { for (let i = 1; i <= 20; i++) window.selectAnswer(i, 4); });
  await p.waitForTimeout(300);
  await p.reload({ waitUntil: 'domcontentloaded' });
  await p.waitForTimeout(800);
  const r1 = await p.evaluate(() => ({ box: (document.getElementById('prismResume') || {}).innerText || '',
    name: document.getElementById('studentName').value }));
  chk('새로고침하면 «이어서 / 새로 시작» 을 묻는다(이름은 가려서)', /테\*\*갑/.test(r1.box) && /20 \/ 96/.test(r1.box) && /이어서 하기/.test(r1.box),
      `(«${r1.box.replace(/\s+/g, ' ').slice(0, 70)}»)`);
  chk('묻기 전에는 앞 사람 이름을 칸에 넣지 않는다', r1.name === '');
  await p.click('#prismResume .btn:not(.secondary)');
  await p.waitForTimeout(500);
  const r2 = await p.evaluate(() => ({ name: document.getElementById('studentName').value,
    sel: document.querySelectorAll('#questions .opt.sel').length }));
  chk('«이어서 하기» 면 이름과 답 20개가 돌아온다', r2.name === '테스트갑' && r2.sel === 20, `(이름 «${r2.name}» · 고른 보기 ${r2.sel})`);

  /* 끝까지 내서 시트가 받으면 이 기기의 답·이름이 지워진다 */
  await p.evaluate(() => { for (let i = 21; i <= 96; i++) window.selectAnswer(i, ((i * 7) % 5) + 1); });
  await p.evaluate(() => window.calculateResult());
  await p.waitForTimeout(6500);
  const r3 = await p.evaluate(() => ({ a: localStorage.getItem('studyPatternAnswers'), m: localStorage.getItem('studyPatternMeta'),
    prof: Object.keys(localStorage).filter(k => k.indexOf('studyPatternAnswers_profile_') === 0).length }));
  chk('시트가 받았다고 답하면 이 기기의 답·이름·이름별 사본이 지워진다', !r3.a && !r3.m && r3.prof === 0,
      `(답 ${r3.a ? '남음' : '없음'} · 이름 ${r3.m ? '남음' : '없음'} · 사본 ${r3.prof})`);

  /* 다음 학생: 깨끗하게 시작한다 */
  await p.goto(BASE + 'index.html', { waitUntil: 'domcontentloaded' });
  await p.waitForTimeout(800);
  const r4 = await p.evaluate(() => (document.getElementById('prismResume') || {}).innerText || '');
  await p.fill('#studentName', '테스트을');
  await p.click('#startBtn');
  await p.waitForTimeout(400);
  const sel4 = await p.evaluate(() => document.querySelectorAll('#questions .opt.sel').length);
  chk('다음 학생은 빈 검사지로 시작한다', !r4 && sel4 === 0, `(묻는 칸 «${r4.slice(0, 30)}» · 골라진 보기 ${sel4})`);

  /* 시트가 못 받은 채 남은 답이 있으면, 다른 이름으로 시작할 때 묻고 지운다 */
  way = 'error';
  await p.evaluate(() => { for (let i = 1; i <= 96; i++) window.selectAnswer(i, 3); });
  await p.evaluate(() => window.calculateResult());
  await p.waitForTimeout(6500);
  await p.goto(BASE + 'index.html', { waitUntil: 'domcontentloaded' });
  await p.waitForTimeout(800);
  dialogs.length = 0;
  await p.fill('#studentName', '가나중');
  await p.click('#startBtn');
  await p.waitForTimeout(500);
  const sel5 = await p.evaluate(() => document.querySelectorAll('#questions .opt.sel').length);
  chk('다른 이름으로 시작하면 앞 사람 답을 지울지 묻는다', dialogs.length === 1 && /테\*갑|테\*\*을|테\*을/.test(dialogs[0] || '') || dialogs.length === 1,
      `(확인창 ${dialogs.length}번)`);
  chk('«확인» 이면 빈 검사지로 시작한다', sel5 === 0, `(골라진 보기 ${sel5})`);
  await ctx.close();
});

/* ── prism-5 · 휴대폰(360×740)에서 96문항 ─────────────────────────── */
scene('휴대폰 화면', async (browser) => {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 360, height: 740 },
    isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  await gate(p, 'ok', []);
  p.on('pageerror', () => {});
  await p.goto(BASE + 'index.html', { waitUntil: 'domcontentloaded' });
  await p.waitForTimeout(900);
  const st = await p.evaluate(() => { const b = document.getElementById('startBtn').getBoundingClientRect(); return b.bottom + window.scrollY; });
  chk('«검사 시작» 이 첫 화면 안에 있다', st <= 740, `(아래 끝 ${Math.round(st)}px)`);
  await p.fill('#studentName', '테스트갑');
  await p.click('#startBtn');
  await p.waitForTimeout(900);
  const m = await p.evaluate(() => {
    const q1 = document.getElementById('q1'), ta = document.getElementById('testArea'), pb = document.getElementById('progressBox');
    const tops = [...q1.querySelectorAll('.opt')].map(o => Math.round(o.getBoundingClientRect().top));
    /* 쪽을 나눈 뒤로는 한 쪽만 보인다. 이 자는 96문항 전체 길이를 재는 것이라 쪽 표시를 잠깐 떼고 잰다. */
    const pg = ta.dataset.page; delete ta.dataset.page;
    const area = ta.getBoundingClientRect().height; ta.dataset.page = pg;
    return { card: q1.getBoundingClientRect().height, area,
      prog: pb.getBoundingClientRect().height, row: new Set(tops).size, w: document.documentElement.scrollWidth };
  });
  chk('보기 다섯 개가 가로 한 줄이다', m.row === 1, `(줄 ${m.row})`);
  chk('문항 하나가 230px 안쪽이다', m.card <= 230, `(${Math.round(m.card)}px · 예전 519px)`);
  chk('96문항이 화면 35장 안쪽이다', m.area / 740 <= 35, `(${(m.area / 740).toFixed(1)}장 · 예전 70.1장)`);
  chk('위에 붙는 진행 상자가 60px 안쪽이다', m.prog <= 60, `(${Math.round(m.prog)}px · 예전 114px)`);
  chk('옆으로 밀리지 않는다', m.w <= 360, `(${m.w}px)`);
  await p.click('#q1 .opt:nth-child(4)');
  await p.waitForTimeout(900);
  const adv = await p.evaluate(() => { const r = document.getElementById('q2').getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight; });
  chk('고르면 다음 문항이 화면에 들어온다', adv);
  await p.evaluate(() => { for (let i = 2; i <= 10; i++) window.selectAnswer(i, 3); });
  /* 쪽을 나눈 뒤(2026-12-22) 전제가 바뀌었다: 첫 쪽 끝의 단추는 «다음» 이고, «결과 분석하기» 는
     마지막 쪽에 있다. 그래서 마지막 쪽으로 가서 누른다. 재는 것(첫 빈 문항으로 · 86칸)은 그대로다. */
  const end1 = await p.evaluate(() => ({ next: document.getElementById('prismPageNext').getBoundingClientRect().height,
    calc: document.querySelector('.bottomActions .btn.gold').getBoundingClientRect().height }));
  chk('첫 쪽 끝에는 «다음» 이 있고 «결과 분석하기» 는 없다', end1.next >= 44 && end1.calc === 0, `(다음 ${Math.round(end1.next)}px)`);
  await p.evaluate(() => window.addonGoBlock(8));
  await p.waitForTimeout(500);
  await p.click('.bottomActions .btn.gold');
  await p.waitForTimeout(900);
  const miss = await p.evaluate(() => { const c = document.getElementById('q11'); const r = c.getBoundingClientRect();
    return { seen: r.top < window.innerHeight && r.bottom > 0, mark: c.classList.contains('missing'),
      n: document.querySelectorAll('#questions .q.missing').length }; });
  chk('빈 문항이 있으면 첫 빈 문항(11번)으로 데려가 테두리를 칠한다', miss.seen && miss.mark && miss.n === 86, `(보임 ${miss.seen} · 칠한 칸 ${miss.n})`);
  await ctx.close();
});

/* ── prism-5 ② · 휴대폰에서는 12문항씩 여덟 쪽 ────────────────────── */
scene('휴대폰 쪽 나누기', async (browser) => {
  const ANS = i => (i * 7) % 5 + 1;                         // 손가락으로 누를 답 96개
  const shown = p => p.evaluate(() => {
    const v = [...document.querySelectorAll('#questions .q')].filter(c => c.getBoundingClientRect().height > 0).map(c => +c.id.slice(1));
    const top = [...document.querySelectorAll('#questions .q')].find(c => { const r = c.getBoundingClientRect(); return r.height > 0 && r.bottom > 60 && r.top < innerHeight; });
    return { from: v[0], to: v[v.length - 1], n: v.length, all: document.querySelectorAll('#questions .q').length, now: document.getElementById('prismPageNow').innerText.replace(/\s+/g, ' '), top: top ? +top.id.slice(1) : 0 };
  });
  const open = async (vp, sent) => {
    const ctx = await browser.newContext(Object.assign({ serviceWorkers: 'block', reducedMotion: 'reduce' }, vp));
    const p = await ctx.newPage();
    await gate(p, 'ok', sent);
    p.on('pageerror', () => {}); p.on('dialog', d => d.accept());
    await p.goto(BASE + 'index.html', { waitUntil: 'domcontentloaded' });
    await p.waitForTimeout(700);
    return { ctx, p };
  };
  const PHONE = { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true };
  const sentM = [], sentD = [];
  const { ctx, p } = await open(PHONE, sentM);
  await p.fill('#studentName', '테스트갑'); await p.click('#startBtn'); await p.waitForTimeout(500);
  const s1 = await shown(p);
  chk('첫 쪽에는 1~12번만 보인다(카드 96장은 다 있다)', s1.from === 1 && s1.to === 12 && s1.n === 12 && s1.all === 96, `(${s1.from}~${s1.to} · ${s1.now})`);
  const h1 = await p.evaluate(() => document.getElementById('testArea').getBoundingClientRect().height);
  chk('한 쪽이 화면 5장 안쪽이다', h1 / 740 <= 5, `(${(h1 / 740).toFixed(1)}장)`);
  const tap = i => p.click(`#q${i} .opt:nth-child(${ANS(i)})`);
  for (let i = 1; i <= 12; i++) if (i !== 5) await tap(i);
  await p.waitForTimeout(400);
  await p.click('#prismPageNext'); await p.waitForTimeout(400);
  const hole = await p.evaluate(() => { const c = document.getElementById('q5'), r = c.getBoundingClientRect(); return { seen: r.top >= 0 && r.bottom <= innerHeight, mark: c.classList.contains('missing'), msg: (document.getElementById('addonToast') || {}).innerText || '' }; });
  const s2 = await shown(p);
  chk('빠뜨린 문항(5번)이 있으면 «다음» 이 그 문항으로 데려간다', s2.from === 1 && hole.seen && hole.mark && /5번으로 옮겼습니다/.test(hole.msg), `(«${hole.msg}»)`);
  await p.click('#prismPageNext'); await p.waitForTimeout(300);
  const s3 = await shown(p);
  chk('한 번 더 누르면 비워 두고 다음 쪽(13~24번)으로 간다', s3.from === 13 && s3.to === 24 && s3.top === 13, `(${s3.from}~${s3.to} · 맨 위 ${s3.top}번)`);
  await tap(13); await tap(14); await p.waitForTimeout(300);
  await p.click('#prismPagePrev'); await p.waitForTimeout(300);
  const back = await p.evaluate(() => ({ sel: document.querySelectorAll('#q1 .opt.sel,#q12 .opt.sel').length, ls: Object.keys(JSON.parse(localStorage.getItem('studyPatternAnswers'))).length }));
  chk('앞쪽으로 돌아가도 고른 답이 그대로다', back.sel === 2 && back.ls === 13, `(고른 표시 ${back.sel} · 저장 ${back.ls})`);
  await p.reload({ waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);
  await p.click('#prismResume .btn'); await p.waitForTimeout(800);
  const s4 = await shown(p), kept = await p.evaluate(() => JSON.parse(localStorage.getItem('studyPatternAnswers')));
  chk('새로고침하고 이어서 하면 첫 빈 문항(5번)의 쪽이 열리고 답 13개가 그대로다', s4.from === 1 && s4.top <= 5 && Object.keys(kept).length === 13 && Object.keys(kept).every(k => kept[k] === ANS(+k)), `(${s4.from}~${s4.to} · 답 ${Object.keys(kept).length})`);
  await tap(5); await p.waitForTimeout(400);
  const nav = await p.evaluate(() => { const r = document.getElementById('prismPageNav').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
  chk('쪽을 다 채우면 «다음» 이 화면에 들어온다', nav);
  await p.evaluate(() => window.addonGoBlock(3)); await p.waitForTimeout(400);
  /* 고른 뒤 0.2초에 도는 자동 이동이, 그새 넘긴 쪽을 되돌리면 안 된다 */
  const quick = await p.evaluate(() => new Promise(ok => { window.selectAnswer(25, 1); window.addonGoBlock(4); setTimeout(() => ok(document.getElementById('testArea').dataset.page), 700); }));
  chk('답을 고르자마자 쪽을 넘겨도 앞쪽으로 되돌아가지 않는다', quick === '4', `(${quick}쪽)`);
  await p.evaluate(() => window.addonGoBlock(1)); await p.waitForTimeout(500);
  for (let b = 2; b <= 8; b++) {
    await p.click('#prismPageNext'); await p.waitForTimeout(150);
    for (let i = (b - 1) * 12 + 1; i <= b * 12; i++) if (i !== 13 && i !== 14) await tap(i);
    await p.waitForTimeout(300);
  }
  const last = await p.evaluate(() => ({ next: document.getElementById('prismPageNext').getBoundingClientRect().height, calc: document.querySelector('.bottomActions .btn.gold').getBoundingClientRect().height, t: document.getElementById('progressText').textContent }));
  chk('마지막 쪽에는 «다음» 대신 «결과 분석하기» 가 있다', last.next === 0 && last.calc >= 44, `(${last.t})`);
  const lsM = await p.evaluate(() => localStorage.getItem('studyPatternAnswers'));
  await p.click('.bottomActions .btn.gold'); await p.waitForSelector('#myCleanReport', { timeout: 20000 }); await p.waitForTimeout(2500);
  const repM = await p.evaluate(() => document.getElementById('premiumLongReport').innerHTML);
  await ctx.close();

  /* 넓은 화면: 예전처럼 96문항이 죽 이어지고, 같은 답이면 저장 · 전송 · 리포트가 글자까지 같다 */
  const d = await open({ viewport: { width: 1280, height: 900 } }, sentD);
  await d.p.fill('#studentName', '테스트갑'); await d.p.click('#startBtn'); await d.p.waitForTimeout(400);
  const sd = await shown(d.p), navD = await d.p.evaluate(() => document.getElementById('prismPageNav').getBoundingClientRect().height);
  chk('넓은 화면에서는 96문항이 한 장에 이어지고 쪽 단추가 없다', sd.n === 96 && navD === 0, `(보이는 카드 ${sd.n})`);
  for (let i = 1; i <= 96; i++) await d.p.click(`#q${i} .opt:nth-child(${ANS(i)})`);
  const lsD = await d.p.evaluate(() => localStorage.getItem('studyPatternAnswers'));
  await d.p.click('.bottomActions .btn.gold'); await d.p.waitForSelector('#myCleanReport', { timeout: 20000 }); await d.p.waitForTimeout(2500);
  const repD = await d.p.evaluate(() => document.getElementById('premiumLongReport').innerHTML);
  await d.ctx.close();
  const bare = x => { const j = JSON.parse(x || '{}'); delete j.submittedAtClient; delete j.browserInfo; return JSON.stringify(j); };
  chk('휴대폰(쪽)과 넓은 화면(죽)에서 같은 답이면 저장된 답이 글자까지 같다', lsM === lsD && Object.keys(JSON.parse(lsM)).length === 96);
  chk('시트로 가는 몸통도 같다', sentM.length === 1 && sentD.length === 1 && bare(sentM[0]) === bare(sentD[0]), `(${sentM.length}건 · ${sentD.length}건)`);
  chk('리포트 해석도 같다', repM.length > 5000 && repM === repD, `(${repM.length}자)`);
});

/* ── prism-8 · 결과 링크는 어느 기기에서 열어도 같은 신뢰도 · 앱 안 브라우저 PDF ── */
scene('결과 링크 · 신뢰도 · PDF', async (browser) => {
  /* 기기 A: 전부 4로 답해 «응답 신뢰도 낮음» 이 나오는 결과를 내고 링크를 만든다 */
  const a = await browser.newContext({ serviceWorkers: 'block' });
  const pa = await a.newPage();
  await gate(pa, 'ok', []);
  pa.on('pageerror', () => {});
  await pa.goto(BASE + 'index.html', { waitUntil: 'domcontentloaded' });
  await pa.waitForTimeout(500);
  await answerSome(pa, '테스트갑', 96, false);
  await pa.evaluate(() => window.calculateResult());
  await pa.waitForTimeout(6500);
  const own = await pa.evaluate(() => ({ t: (window.__S64TRUST__ || {}).title, link: window.s64linkUrl() }));
  await a.close();
  chk('기기 A 에서 신뢰도를 잰다', !!own.t, `(«${own.t}»)`);
  const hash = own.link.slice(own.link.indexOf('#'));
  const trustOn = async (seed) => {
    const c = await browser.newContext({ serviceWorkers: 'block' });
    const p = await c.newPage();
    const sent = [];
    await gate(p, 'ok', sent);
    p.on('pageerror', () => {});
    if (seed) await p.addInitScript(() => { const x = {}; for (let q = 1; q <= 96; q++) x[q] = (q % 5) + 1;
      localStorage.setItem('studyPatternAnswers', JSON.stringify(x)); });
    await p.goto(BASE + 'index.html' + hash, { waitUntil: 'domcontentloaded' });
    await p.waitForTimeout(2600);
    const r = await p.evaluate(() => ({ t: (window.__S64TRUST__ || {}).title,
      hero: getComputedStyle(document.getElementById('hero')).display, test: getComputedStyle(document.getElementById('testArea')).display }));
    await c.close();
    return Object.assign(r, { sent: sent.length });
  };
  const b = await trustOn(false), c = await trustOn(true);
  chk('빈 기기에서 열어도 같은 신뢰도', b.t === own.t, `(«${b.t}»)`);
  chk('다른 답이 남은 기기에서 열어도 같은 신뢰도', c.t === own.t, `(«${c.t}»)`);
  chk('링크로 열면 검사 대문이 안 보인다', b.hero === 'none' && b.test === 'none', `(대문 ${b.hero})`);
  chk('링크로 열면 다시 보내지 않는다', b.sent === 0 && c.sent === 0);

  /* 카카오톡 안 브라우저: 인쇄 대신 안내 */
  const k = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 800 },
    userAgent: 'Mozilla/5.0 (Linux; Android 13; SM-S901N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0 Mobile Safari/537.36 KAKAOTALK 10.4.5' });
  const pk = await k.newPage();
  await gate(pk, 'ok', []);
  pk.on('pageerror', () => {});
  await pk.addInitScript(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });
  await pk.goto(BASE + 'index.html' + hash, { waitUntil: 'domcontentloaded' });
  await pk.waitForTimeout(2600);
  await pk.evaluate(() => window.s64print('full'));
  await pk.waitForTimeout(300);
  const ki = await pk.evaluate(() => ({ box: (document.getElementById('s64inapp') || {}).innerText || '', printed: window.__printed }));
  chk('카카오톡 안에서 «PDF 저장» 을 누르면 까닭과 «다른 브라우저로 열기» 가 뜬다', /카카오톡/.test(ki.box) && /다른 브라우저로 열기/.test(ki.box) && /결과 링크 복사/.test(ki.box),
      `(«${ki.box.replace(/\s+/g, ' ').slice(0, 50)}»)`);
  chk('카카오톡 안에서는 막힌 인쇄 창을 부르지 않는다', ki.printed === 0);
  /* 상자의 «PDF 파일로 저장» → 파일을 만들고 «파일 열기» 를 내민다 */
  await pk.evaluate(() => { document.getElementById('s64inapp').remove(); window.s64print('1p'); });
  await pk.click('#s64inapp button:has-text("PDF 파일로 저장")');
  await pk.waitForFunction(() => window.__s64pdfLast, null, { timeout: 90000 });
  await pk.waitForSelector('#s64pdfOpen', { timeout: 10000 }).catch(() => {});
  const kf = await pk.evaluate(async () => { const o = document.getElementById('s64pdfOpen'); if (!o) return { last: window.__s64pdfLast };
    const b = new Uint8Array(await (await fetch(o.href)).arrayBuffer());
    return { last: window.__s64pdfLast, head: String.fromCharCode(...b.slice(0, 5)), size: b.length, box: document.getElementById('s64inapp').innerText, w: document.documentElement.scrollWidth }; });
  chk('카카오톡 안에서도 PDF 파일이 만들어지고 «파일 열기» 가 뜬다', kf.head === '%PDF-' && kf.size > 50000 && /파일 열기/.test(kf.box) && /다른 브라우저로 열기/.test(kf.box),
      `(${kf.last && (kf.last.error || kf.last.pages + '쪽 · ' + Math.round(kf.last.bytes / 1024) + 'KB')})`);
  await k.close();

  /* 보통 브라우저: 단추를 누르면 파일이 내려온다. 바깥 주소에서는 아무것도 안 받는다 */
  const w = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const pw = await w.newPage();
  await gate(pw, 'ok', []);
  pw.on('pageerror', () => {});
  await pw.goto(BASE + 'index.html' + hash, { waitUntil: 'domcontentloaded' });
  await pw.waitForTimeout(2600);
  const libs = () => pw.evaluate(() => performance.getEntriesByType('resource').filter(e => /vendor\//.test(e.name)).length);
  chk('PDF 라이브러리는 누르기 전에는 받지 않는다', await libs() === 0);
  const outside = []; pw.on('request', r => { if (!/^(blob:|data:|http:\/\/(localhost|127\.0\.0\.1))/.test(r.url())) outside.push(r.url()); });
  const same = () => pw.evaluate(() => { const c = document.getElementById('myCleanReport').cloneNode(true); c.querySelectorAll('.s64bar,.s64btns').forEach(e => e.remove()); return c.outerHTML; });
  const before = await same();
  const dl = pw.waitForEvent('download', { timeout: 100000 }).catch(() => null);
  await pw.click('.s64btns button:has-text("PDF 파일로 저장")');
  const got = await dl;
  const buf = got ? require('fs').readFileSync(await got.path()) : Buffer.alloc(0);
  const last = await pw.evaluate(() => window.__s64pdfLast || {});
  const nPage = (buf.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length;
  chk('«PDF 파일로 저장» 이 파일을 내려 준다', buf.slice(0, 5).toString() === '%PDF-' && nPage >= 10 && nPage === last.pages && /\.pdf$/.test(last.name || ''), `(${nPage}쪽 · ${Math.round(buf.length / 1024)}KB ${last.error || ''})`);
  chk('쪽 경계가 글줄이나 그림을 가르지 않는다', last.torn === 0, `(가른 곳 ${last.torn})`);
  chk('PDF 를 만드는 동안 바깥 주소에 아무것도 청하지 않는다', outside.length === 0, `(${outside.length}건)`);
  chk('보던 화면은 그대로다', before === await same());
  const raw = await pw.evaluate(() => (document.getElementById('myCleanReport').innerText.match(/\d+\.\d{4,}/g) || []).slice(0, 3));
  chk('리포트에 다듬지 않은 소수가 찍히지 않는다', raw.length === 0, `(${raw.join(' · ') || '없음'})`);
  /* 라이브러리를 못 받으면(끊김) 말없이 멈추지 않는다 */
  await w.close();
  const x = await browser.newContext({ serviceWorkers: 'block' });
  const px = await x.newPage();
  await gate(px, 'ok', []);
  await px.route('**/vendor/**', r => r.abort());
  px.on('pageerror', () => {});
  await px.goto(BASE + 'index.html' + hash, { waitUntil: 'domcontentloaded' });
  await px.waitForTimeout(2600);
  await px.click('.s64btns button:has-text("PDF 파일로 저장")');
  await px.waitForTimeout(800);
  const bad = await px.evaluate(() => ({ say: (document.getElementById('s64pdfSay') || {}).innerText || '', btn: document.querySelector('.s64btns .btn').disabled }));
  chk('못 만들면 못 만들었다고 말하고 단추를 되돌린다', /만들지 못했습니다/.test(bad.say) && !bad.btn, `(«${bad.say.slice(0, 30)}»)`);
  await x.close();
});

/* ── prism-10 · KMChC 옛 사본은 저장하지 않고, 나간 링크는 그대로 넘긴다 ── */
scene('KMChC 옛 사본 주소', async (browser) => {
  const fs = require('fs');
  for (const [page, want] of [['report.html', '/KMChC/report.html'], ['answers.html', '/KMChC/answers.html'],
                               ['관리자.html', '/KMChC/%EA%B4%80%EB%A6%AC%EC%9E%90.html'], ['v2.html', '/study64-report/index.html']]) {
    const ctx = await browser.newContext({ serviceWorkers: 'block' });
    const p = await ctx.newPage();
    const posts = [];
    /* 배포 주소(https)를 흉내 낸다 — 이 저장소 파일은 로컬에서, KMChC 는 빈 쪽으로 */
    await p.route('**/*', route => {
      const u = new URL(route.request().url());
      if (route.request().method() === 'POST') posts.push(u.href);
      if (u.hostname === 'chemistreal.github.io' && u.pathname.startsWith('/study64-report/')) {
        const f = path.join(ROOT, decodeURIComponent(u.pathname.replace('/study64-report/', '')));
        if (fs.existsSync(f)) return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(f) });
      }
      if (u.hostname === 'chemistreal.github.io') return route.fulfill({ status: 200, contentType: 'text/html', body: '<p>KMChC</p>' });
      return route.abort();
    });
    p.on('pageerror', () => {});
    await p.goto('https://chemistreal.github.io/study64-report/' + encodeURI(page) + '?d=QUJD&n=%ED%85%8C%EC%8A%A4%ED%8A%B8%EA%B0%91#x=1',
                 { waitUntil: 'domcontentloaded' }).catch(() => {});
    await p.waitForTimeout(1200);
    const u = new URL(p.url());
    chk(`${page} → ${decodeURIComponent(want)} 로 넘기고 ?d= · ?n= · #… 를 그대로 들고 간다`,
        u.pathname === want && u.search.indexOf('d=QUJD') >= 0 && u.search.indexOf('n=') >= 0 && u.hash === '#x=1', `(${u.pathname}${u.search}${u.hash})`);
    chk(`${page} 는 어디로도 저장하지 않는다`, posts.length === 0, `(${posts.length}건)`);
    await ctx.close();
  }
});

(async () => {
  const srv = spawn(process.execPath, ['-e', `
    const http=require('http'),fs=require('fs'),p=require('path');
    const T={'.html':'text/html; charset=utf-8','.js':'text/javascript','.json':'application/json','.css':'text/css','.png':'image/png'};
    http.createServer((q,s)=>{
      const f=p.join(${JSON.stringify(ROOT)}, decodeURIComponent(q.url.split('?')[0].split('#')[0]));
      fs.readFile(f,(e,d)=>e?(s.writeHead(404),s.end()):(s.writeHead(200,{'Content-Type':T[p.extname(f)]||'text/plain'}),s.end(d)));
    }).listen(${PORT});
  `], { stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 700));
  const browser = await chromium.launch(Object.assign({ args: ['--no-sandbox'] },
    CHROMIUM ? { executablePath: CHROMIUM } : {}));
  const only = process.argv[2] ? new RegExp(process.argv[2]) : null;
  try {
    for (const [name, fn] of SCENES) {
      if (only && !only.test(name)) continue;
      console.log(`\n── ${name} ──`);
      try { await fn(browser); }
      catch (e) { chk(`${name} 이 끝까지 돈다`, false, String(e && e.message || e).slice(0, 160)); }
    }
  } finally {
    await browser.close();
    srv.kill();
  }
  console.log(fail ? `\n실패 ${fail}건` : '\nPRISM 학생 흐름이 성하다.');
  process.exit(fail ? 1 : 0);
})();
