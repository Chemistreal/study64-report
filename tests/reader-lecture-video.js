'use strict';
// 여백 '강의 영상': lecture-videos의 index.json(시리즈·강의·자막·목차)을 서재 칸에 보이고, 누르면 영상 화면에서 바로 본다.
// 배속(0.5~3, 설정에 저장) · 10초 앞뒤 · 목차로 바로 가기 · 자막 켜기/끄기(vtt를 받아 blob:으로 — 영상에 crossorigin을 켜지 않음) · 이어 보기(본 위치 저장) · 다 봄 표시 · 잠금 화면 정보.
// 목록이 없으면(404) 칸을 숨긴다. 영상 대신 소리 파일(WAV)을 쓴다(브라우저가 코덱 없이 재생).
const {chromium}=require('playwright');
const http=require('node:http'),fs=require('node:fs/promises'),path=require('node:path');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const wav=(sec,rate=8000)=>{const n=sec*rate,b=Buffer.alloc(44+n*2);b.write('RIFF',0);b.writeUInt32LE(36+n*2,4);b.write('WAVE',8);b.write('fmt ',12);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*2,40);return b};
(async()=>{
 const media=wav(90),vtt='WEBVTT\n\n00:00:01.000 --> 00:00:05.000\n옷의 족보를 봅니다\n';
 let index=null;
 const server=http.createServer(async(req,res)=>{
  const url=decodeURIComponent((req.url||'/').split('?')[0]);
  if(url==='/lec/index.json'){if(!index){res.writeHead(404);res.end();return}res.setHeader('Content-Type','application/json');res.end(JSON.stringify(index));return}
  if(url.startsWith('/lec/')&&url.endsWith('.mp4')){   // 영상 자리(소리 파일) — 범위 요청도 받는다
   const range=/bytes=(\d+)-(\d*)/.exec(req.headers.range||'');res.setHeader('Content-Type','audio/wav');res.setHeader('Accept-Ranges','bytes');
   if(range){const a=Number(range[1]),z=range[2]?Number(range[2]):media.length-1;res.writeHead(206,{'Content-Range':`bytes ${a}-${z}/${media.length}`,'Content-Length':z-a+1});res.end(media.subarray(a,z+1))}else res.end(media);return}
  if(url==='/lec/B01.vtt'){res.setHeader('Content-Type','text/vtt');res.end(vtt);return}
  if(url.startsWith('/yeobaek-audio/')){res.writeHead(404);res.end();return}
  const filename=path.resolve(root,url==='/'?'reader/index.html':'reader/'+url.replace(/^\//,''));
  try{const data=await fs.readFile(filename);res.setHeader('Content-Type',filename.endsWith('.js')?'text/javascript; charset=utf-8':filename.endsWith('.json')?'application/json':'text/html; charset=utf-8');res.end(data)}catch(e){res.writeHead(404);res.end()}
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port+'/';
 index={updated:'2026-12-02',series:[
  {id:'basics',title:'패션 기초 사전',items:[{id:'B01',n:1,title:'옷의 족보',duration:90,size:media.length,video:origin+'lec/B01.mp4',vtt:origin+'lec/B01.vtt',chapters:[{t:0,title:'들어가며'},{t:30,title:'족보 그리기'},{t:60,title:'정리'}]},{id:'B02',n:2,title:'원단',duration:90,video:origin+'lec/B02.mp4'}]},
  {id:'c100',title:'패션 코디네이션 100강',items:[]},
  {id:'bad',title:'이상한 것',items:[{id:'X',video:'javascript:alert(1)'}]}]};
 let browser;
 try{
  browser=await chromium.launch({headless:true,args:['--autoplay-policy=no-user-gesture-required']});
  const page=await browser.newPage({viewport:{width:390,height:844}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(o=>{window.__ybLectureUrl=o+'lec/index.json'},origin);
  // 1) 목록이 없으면 칸을 숨긴다
  const saved=index;index=null;
  await page.goto(origin,{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>typeof state!=='undefined'&&state.db);
  await page.waitForTimeout(600);assert.equal(await page.locator('#lectureShelf').isHidden(),true,'no index → no lecture shelf');
  // 2) 목록: 시리즈 하나(빈 시리즈·이상한 주소는 뺌)와 강의 두 편
  index=saved;await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForSelector('#lectureShelf:not([hidden]) .lecture-item',{state:'attached'});
  const shelf=await page.evaluate(()=>({series:[...document.querySelectorAll('.lecture-series')].map(d=>d.querySelector('summary').textContent),items:[...document.querySelectorAll('.lecture-item')].map(b=>b.textContent)}));
  assert.deepEqual(shelf.series,['패션 기초 사전2편 · 3:00'],JSON.stringify(shelf));assert.match(shelf.items[0],/^1\. 옷의 족보1:30/);
  // 3) 열기: 제목·목차, 영상에는 crossorigin 없음
  await page.click('.lecture-series summary');if(process.env.YB_SHOT){await page.locator('#lectureShelf').scrollIntoViewIfNeeded();await page.screenshot({path:process.env.YB_SHOT+'-shelf.png'})}await page.click('.lecture-item[data-id="B01"]');
  await page.waitForFunction(()=>!$('#videoView').classList.contains('hidden')&&$('#lectureVideo').readyState>=1);
  let st=await page.evaluate(()=>({title:$('#videoTitle').textContent,chapters:[...$('#videoChapters').children].map(b=>b.textContent),cors:$('#lectureVideo').hasAttribute('crossorigin'),dl:$('#videoDownload').href,library:$('#libraryView').classList.contains('hidden'),ms:navigator.mediaSession?.metadata?.title}));
  assert.deepEqual(st,{title:'옷의 족보',chapters:['0:00들어가며','0:30족보 그리기','1:00정리'],cors:false,dl:origin+'lec/B01.mp4',library:true,ms:'옷의 족보'});
  // 4) 배속 2× → 영상 배속·설정에 저장 / 10초 앞으로 / 목차로 바로 가기
  await page.click('#videoRate button[data-rate="2"]');
  st=await page.evaluate(()=>({rate:$('#lectureVideo').playbackRate,saved:state.settings.videoRate,pressed:$('#videoRate button[data-rate="2"]').getAttribute('aria-pressed')}));
  assert.deepEqual(st,{rate:2,saved:2,pressed:'true'});
  await page.click('#videoFwdSkip');assert.ok(Math.abs(await page.evaluate(()=>$('#lectureVideo').currentTime)-10)<1,'10 seconds forward');
  await page.click('#videoChapters button:nth-child(2)');await page.waitForFunction(()=>Math.abs($('#lectureVideo').currentTime-30)<1.5);
  await page.evaluate(()=>$('#lectureVideo').pause());
  await page.waitForFunction(()=>$('#videoChapters button:nth-child(2)').classList.contains('now'));
  // 5) 자막: vtt를 받아 blob: 트랙으로 보이기 · 끄기
  await page.click('#videoSubsBtn');
  if(process.env.YB_SHOT)await page.screenshot({path:process.env.YB_SHOT+'-video.png',fullPage:true});
  await page.waitForFunction(()=>$('#lectureVideo').querySelector('track')?.src.startsWith('blob:')&&$('#lectureVideo').textTracks[0]?.mode==='showing');
  assert.equal(await page.locator('#videoSubsBtn').textContent(),'자막 끄기');
  await page.click('#videoSubsBtn');assert.equal(await page.evaluate(()=>$('#lectureVideo').querySelectorAll('track').length),0);
  // 6) 휴대폰 폭에서 옆으로 밀리지 않는다
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth),0,'video view fits 390px');
  // 7) 이어 보기: 나갔다 들어오면 본 자리(30초 근처)부터 · 서재 칸에 %
  await page.evaluate(()=>{$('#lectureVideo').currentTime=40});await page.waitForFunction(()=>Math.abs($('#lectureVideo').currentTime-40)<1);
  await page.click('#videoBackBtn');
  st=await page.evaluate(async()=>({p:(await storeReq('meta','readonly',s=>s.get('lectureProgress'))).value.B01,badge:document.querySelector('.lecture-item[data-id="B01"] .lecture-badge').textContent,view:$('#videoView').classList.contains('hidden'),src:$('#lectureVideo').getAttribute('src')}));
  assert.ok(Math.abs(st.p.t-40)<1.5&&st.p.done===false,JSON.stringify(st.p));assert.equal(st.badge,'44%');assert.equal(st.view,true);assert.equal(st.src,null,'stops streaming when leaving');
  await page.reload({waitUntil:'domcontentloaded'});await page.waitForSelector('.lecture-item[data-id="B01"]');
  await page.click('.lecture-item[data-id="B01"]');
  await page.waitForFunction(()=>Math.abs($('#lectureVideo').currentTime-40)<1.5&&$('#lectureVideo').playbackRate===2,null,{timeout:10000});
  // 8) 끝 가까이 보면 '다 봄'
  await page.evaluate(()=>{const v=$('#lectureVideo');v.currentTime=v.duration-5});await page.waitForFunction(()=>$('#lectureVideo').currentTime>80);
  await page.click('#videoBackBtn');
  assert.equal(await page.locator('.lecture-item[data-id="B01"] .lecture-badge').textContent(),'다 봄');
  assert.match(await page.locator('.lecture-series summary').textContent(),/1편 봄/);
  assert.equal(await page.evaluate(()=>navigator.mediaSession?.metadata??null),null,'lock screen info cleared after leaving');
  assert.deepEqual(errors,[]);
  console.log('여백 강의 영상: 목록 없으면 숨김 · 시리즈·강의 목록 · 바로 보기(crossorigin 없음) · 배속 저장 · 10초 · 목차 · 자막(blob:) · 휴대폰 폭 · 이어 보기 · 다 봄 · 잠금 화면 정보 PASS');
 }finally{await browser?.close();server.close()}
})().catch(e=>{console.error(e);process.exit(1)});
