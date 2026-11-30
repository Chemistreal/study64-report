'use strict';
// '지난 오디오 책 모두 다시 받기': 기기 저장소를 초기화한 뒤, 서버(사이트)에서는 지웠지만 git 기록에 남은 책들을 archive.json으로 찾아
// 책마다 가장 최근 오디오 + 그 뒤에 만든 발음 고치기 조각을 raw.githubusercontent.com/<저장소>/<commit>/… 에서 받아 서재에 다시 붙인다.
// - 같은 책의 더 오래된 판은 받지 않는다 · 아직 사이트에 있는(지우지 않은) 폰 책도 함께 · 이미 오디오가 있는 책은 건너뜀
// - 중간에 끊기면 다시 열 때 남은 책을 이어 받는다(yb-restore)
// - 기기 저장소가 실제 책·오디오보다 크게 불면 알린다(checkStorageBloat)
// - 이미 있는 지난 책 오디오를 지우고 깨끗하게 다시 받을 수 있다(저장 공간 정리)
// - 지난 책 고르기 창: 빈 기기에서 글은 고른 것을 바로 담고, 오디오는 고른 책만 받는다
const {chromium}=require('playwright');
const http=require('node:http'),fs=require('node:fs/promises'),fss=require('node:fs'),path=require('node:path'),os=require('node:os');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'..');
const PY=process.env.YEOBAEK_PYTHON||(process.platform==='win32'?'D:/yeobaek-studio/tts-env/Scripts/python.exe':'python3');
(async()=>{
 const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'yb-restore-'));
 const E=await import(pathToFileURL(path.join(root,'reader/pc-tool/engine.mjs')).href);
 const P=await import(pathToFileURL(path.join(root,'reader/pc-tool/publish.mjs')).href);
 // 책 A: 예전 발음 오디오(-hq) + 그 뒤 발음 고치기 조각(make_fix_fixture)
 const rep=(c,n)=>c.repeat(n);
 const old=[rep('가',40),rep('나',40),rep('다',60),rep('라',80),rep('마',50)],now=[old[0],rep('바',90),old[2],rep('사',24),rep('아',70)];
 const site=path.join(tmp,'yeobaek-audio'),hist=path.join(tmp,'hist');P.writeShelf(site,{format:'yeobaek-audio-shelf',version:1,items:[]});
 const mk=(title,texts)=>{const blocks=texts.map(text=>({kind:'paragraph',text}));const b=E.bookFromBlocks(title,blocks);return {title,blocks,hash:b.hash,sid:P.bookId(b.hash)}};
 const A=mk('지난 책 A',now),B=mk('지난 책 B',['비 첫 문단','비 둘째 문단']),C=mk('사이트에 남은 책 C',['씨 하나','씨 둘']),D=mk('이미 있는 책 D',['디 하나']);
 const fixDir=path.join(tmp,'fix');
 fss.writeFileSync(path.join(tmp,'old.json'),JSON.stringify(old));fss.writeFileSync(path.join(tmp,'new.json'),JSON.stringify(now));
 execFileSync(PY,['-X','utf8',path.join(__dirname,'helpers','make_fix_fixture.py'),path.join(root,'reader/pc-tool'),tmp,fixDir,path.join(tmp,'old.json'),path.join(tmp,'new.json')],{encoding:'utf8'});
 const meta=JSON.parse(fss.readFileSync(path.join(tmp,'meta.json'),'utf8')),fix=JSON.parse(fss.readFileSync(path.join(fixDir,'fix.json'),'utf8')),main=fss.readFileSync(path.join(tmp,'main.mp3'));
 const T=Date.UTC(2026,10,20),day=86400e3,sha=n=>String(n).repeat(40).slice(0,40);
 // 기록(commit)마다 그때의 books/<id>/ 를 hist/<commit>/books/<id>/ 에 둔다
 const bundle=(dir,book,audio,{timeline,duration,parts=2}={})=>{fss.mkdirSync(dir,{recursive:true});const step=Math.ceil(audio.length/parts/144)*144,names=[];for(let i=0,k=1;i<audio.length;i+=step,k++){const n='audio.00'+k+'.mp3';fss.writeFileSync(path.join(dir,n),audio.subarray(i,i+step));names.push(n)}
  fss.writeFileSync(path.join(dir,'book.json'),JSON.stringify({format:'yeobaek-ai-audio',version:1,items:[{title:book.title,type:'md',hash:book.hash,blocks:book.blocks,aiVoice:'Hyunsu',profile:'high',timeline:timeline||book.blocks.map((b,i)=>[i,i*0.5+0.03]),timelineDuration:duration||book.blocks.length*0.5,audio:{parts:names,bytes:audio.length,type:'audio/mpeg'}}]}))};
 const at=(c,id)=>path.join(hist,c,'books',id);
 bundle(at(sha(1),A.sid),A,main.subarray(0,144*40));                                            // A의 더 오래된 판(받으면 안 됨)
 bundle(at(sha(2),A.sid+'-hq'),A,main,{timeline:meta.marks,duration:meta.duration});              // A 최근 오디오
 fss.mkdirSync(at(sha(3),A.sid+'-fix'),{recursive:true});for(const f of fss.readdirSync(fixDir))fss.copyFileSync(path.join(fixDir,f),path.join(at(sha(3),A.sid+'-fix'),f));
 bundle(at(sha(4),B.sid),B,main,{parts:3});
 bundle(at(sha(5),D.sid),D,main);
 const item=(b,id,c,published,extra={})=>({id,title:b.title,manifest:'books/'+id+'/'+(extra.kind==='fix'?'fix.json':'book.json'),bytes:main.length,source:'iphone',published,commit:c,...extra});
 fss.writeFileSync(path.join(site,'archive.json'),JSON.stringify({format:'yeobaek-audio-archive',version:1,items:[
  item(A,A.sid,sha(1),T),item(A,A.sid+'-hq',sha(2),T+day),item(A,A.sid+'-fix',sha(3),T+2*day,{kind:'fix',changed:fix.changed}),
  item(B,B.sid,sha(4),T),item(D,D.sid,sha(5),T),{id:'b-000000000000-fix',kind:'fix',full:true,title:'끼워 넣을 수 없던 것',published:T,commit:sha(6),manifest:'books/b-000000000000-fix/fix.json'}]}));
 // C는 아직 사이트에 있다(받기 전에 초기화함)
 bundle(path.join(site,'books',C.sid+'-hq'),C,main);P.upsertShelf(site,{id:C.sid+'-hq',title:C.title,manifest:'books/'+C.sid+'-hq/book.json',bytes:main.length,source:'iphone',published:T+3*day});
 const raws=[];
 const server=http.createServer(async(req,res)=>{
  const url=decodeURIComponent((req.url||'/').split('?')[0]);let filename;
  if(url.startsWith('/yeobaek-audio/'))filename=path.resolve(site,url.slice('/yeobaek-audio/'.length));
  else filename=path.resolve(root,url==='/'?'reader/index.html':'reader/'+url.replace(/^\//,''));
  try{const data=await fs.readFile(filename);res.setHeader('Content-Type',filename.endsWith('.js')?'text/javascript; charset=utf-8':filename.endsWith('.json')?'application/json':filename.endsWith('.mp3')?'audio/mpeg':'text/html; charset=utf-8');res.end(data)}catch(e){res.writeHead(404);res.end()}
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port+'/';
 let browser;
 try{
  browser=await chromium.launch({headless:true});
  const context=await browser.newContext();
  let stall=false;
  const rawRoute=async route=>{
   const u=new URL(route.request().url()),m=u.pathname.match(/^\/Chemistreal\/yeobaek-audio\/([0-9a-f]{40})\/(books\/.+)$/);raws.push(u.pathname);
   if(!m)return route.fulfill({status:404,body:''});
   if(stall&&m[2].includes(B.sid))return route.abort('internetdisconnected');
   try{const data=fss.readFileSync(path.join(hist,m[1],m[2]));return route.fulfill({status:200,headers:{'access-control-allow-origin':'*','content-type':'application/octet-stream'},body:data})}catch(e){return route.fulfill({status:404,body:''})}
  };
  await context.route('https://raw.githubusercontent.com/**',rawRoute);
  const page=await context.newPage();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));const asked=[];let wipeAnswer=false;page.on('dialog',d=>{asked.push(d.message());/먼저 지우고/.test(d.message())&&!wipeAnswer?d.dismiss():d.accept()});
  await page.goto(origin,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>typeof state!=='undefined'&&state.db);
  // D는 이미 오디오가 있다
  await page.evaluate(async D=>{const book=await addBook(D.title,'md',D.blocks);await storeReq('audio','readwrite',s=>s.put({id:book.id,blob:new Blob([new Uint8Array(2000).fill(1)],{type:'audio/mpeg'}),name:'d.mp3'}));state.audioIds.add(book.id)},D);
  // 1) 계획: A(최근 -hq + 고친 조각), B, C(사이트) — D·오래된 A·끼워 넣을 수 없던 것은 빠짐
  const plan=await page.evaluate(async()=>(await archivePlan()).map(p=>({base:p.base,book:p.book.id,commit:p.book.commit,fixes:p.fixes.map(f=>f.id)})));
  const byBase=Object.fromEntries(plan.map(p=>[p.base,p]));
  assert.deepEqual(Object.keys(byBase).sort(),[A.sid,B.sid,C.sid].sort(),JSON.stringify(plan));
  assert.deepEqual(byBase[A.sid],{base:A.sid,book:A.sid+'-hq',commit:sha(2),fixes:[A.sid+'-fix']});
  assert.equal(byBase[C.sid].commit,null,'a book still on the site comes from the site');
  // 2) B는 받다 끊긴다 → 나머지는 받고 B는 남는다
  stall=true;
  await page.evaluate(()=>{window.__ybAudioPartTimeoutMs=3000;return restoreArchive()});
  assert.match(asked[0],/이미 있는 지난 책 오디오 1개.+먼저 지우고/s,'asks whether to wipe D first');assert.match(asked[1],/지난 오디오 책 3권/);
  await page.waitForFunction(()=>!restoreRunning&&restoreQueue.length<=1,null,{timeout:60000});
  let st=await page.evaluate(async()=>({queue:[...restoreQueue],saved:JSON.parse(localStorage.getItem('yb-restore')||'[]'),status:$('#restoreArchiveStatus').textContent}));
  assert.deepEqual(st.queue,[B.sid],JSON.stringify(st));assert.deepEqual(st.saved,[B.sid]);assert.match(st.status,/남은 지난 책 1권/);
  // A: 받은 오디오에 고친 조각이 끼워졌다(문단 지문이 고친 것과 같고 시간표가 옮겨짐)
  const a=await page.evaluate(async sid=>{let book;for(const b of state.books)if(await shelfIdFor(b)===sid)book=b;const r=await readAudio(book.id);return {spoken:r.spoken,timeline:r.timeline,size:r.blob.size,title:book.title}},A.sid);
  assert.equal(a.title,A.title);assert.deepEqual(a.spoken,fix.spoken,'the pronunciation fix was spliced in');
  assert.ok(a.timeline[2][1]-meta.marks[2][1]>0.9,'later paragraphs moved: '+JSON.stringify(a.timeline));
  assert.ok(!raws.some(p=>p.includes(sha(1))),'the older version of A is not downloaded');
  // 3) 다시 열면 남은 B를 이어 받는다
  stall=false;
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>typeof state!=='undefined'&&state.db&&!localStorage.getItem('yb-restore')&&!restoreRunning,null,{timeout:60000});
  const all=await page.evaluate(async()=>{const out={};for(const b of state.books){const r=await storeReq('audio','readonly',s=>s.get(b.id));out[b.title]=r?audioSize(r):0}return out});
  assert.deepEqual(Object.keys(all).sort(),[A.title,B.title,C.title,D.title].sort());
  assert.equal(all[B.title],main.length,'B joined from 3 parts');assert.equal(all[C.title],main.length);assert.equal(all[D.title],2000,'D kept its own audio');
  // 4) 다시 누르면 받을 것이 없다
  await page.evaluate(()=>restoreArchive());
  assert.match(await page.locator('#restoreArchiveStatus').textContent(),/다시 받을 지난 오디오 책이 없습니다/);
  // 5) 기기 저장소가 실제보다 훨씬 크면 알린다
  const bloat=await page.evaluate(async()=>{const real=navigator.storage.estimate.bind(navigator.storage);navigator.storage.estimate=async()=>({...(await real()),usage:9e9});localStorage.removeItem('yb-bloat-warned');const r=await checkStorageBloat();return {r,toast:$('#toast').textContent}});
  assert.equal(bloat.r.bloated,true);assert.match(bloat.toast,/기기 저장소가 실제 책·오디오\(.+\)보다 훨씬 큰 9\.00 GB/);
  // 6) 이미 있는 오디오를 지우고 깨끗하게 다시 받기 → D도 서버 기록의 오디오로 바뀌고, 남는 덩어리가 없다
  wipeAnswer=true;asked.length=0;
  await page.evaluate(()=>restoreArchive());
  assert.match(asked[0],/이미 있는 지난 책 오디오 4개/);assert.match(asked[1],/지난 오디오 책 4권/);
  await page.waitForFunction(()=>!restoreRunning&&!restoreQueue.length&&!localStorage.getItem('yb-restore'),null,{timeout:60000});
  const again=await page.evaluate(async()=>{const out={};for(const b of state.books){const r=await readAudio(b.id);out[b.title]=r?(await r.blob.arrayBuffer()).byteLength:0}return {out,orphans:(await orphanAudioGens()).length,books:state.books.length}});
  assert.equal(again.books,4,'no duplicate books');assert.equal(again.orphans,0,'no leftover chunks');
  assert.equal(again.out[D.title],main.length,'D was wiped and downloaded again');assert.equal(again.out[B.title],main.length);
  // 7) 새 기기(빈 저장소)에서 지난 책 고르기: 글은 모두 담고, 오디오는 B만 받는다
  const ctx2=await browser.newContext();await ctx2.route('https://raw.githubusercontent.com/**',rawRoute);const p2=await ctx2.newPage();p2.on('pageerror',e=>errors.push(e.message));p2.on('dialog',d=>d.accept());
  await p2.goto(origin,{waitUntil:'domcontentloaded'});await p2.waitForFunction(()=>typeof state!=='undefined'&&state.db);
  await p2.evaluate(()=>openRestorePicker());await p2.waitForSelector('#restoreList .restore-row');
  const rows=await p2.evaluate(()=>[...document.querySelectorAll('#restoreList .restore-row')].map(r=>({base:r.dataset.base,text:r.querySelector('.pick-text').checked,audio:r.querySelector('.pick-audio').checked})));
  await p2.setViewportSize({width:360,height:760});const fit=await p2.evaluate(()=>{const m=$('#restoreModal');const r=m.getBoundingClientRect();return {over:m.scrollWidth-m.clientWidth,out:Math.max(0,Math.round(r.right-innerWidth))}});assert.deepEqual(fit,{over:0,out:0},'the picker fits a 360px phone');
  if(process.env.YB_SHOT)await p2.screenshot({path:process.env.YB_SHOT});
  assert.equal(rows.length,4,JSON.stringify(rows));assert.ok(rows.every(r=>r.text&&!r.audio),'text picked, audio not picked by default');
  await p2.locator('#restoreList .restore-row[data-base="'+B.sid+'"] .pick-audio').check();
  assert.match(await p2.locator('#restoreSummary').textContent(),/글 4권 · 오디오 1권/);
  await p2.click('#restoreImportBtn');
  await p2.waitForFunction(()=>$('#restoreModal').classList.contains('hidden')&&state.books.length===4&&!restoreRunning&&!restoreQueue.length&&!localStorage.getItem('yb-restore'),null,{timeout:60000}).catch(async e=>{console.log('summary:',await p2.locator('#restoreSummary').textContent());throw e});
  const picked=await p2.evaluate(async()=>{const out={};for(const b of state.books){const r=await storeReq('audio','readonly',s=>s.get(b.id));out[b.title]=r?audioSize(r):0}return {out,open:!$('#restoreModal').classList.contains('hidden')}});
  assert.deepEqual(Object.keys(picked.out).sort(),[A.title,B.title,C.title,D.title].sort(),'all four texts are in the library');
  assert.deepEqual([picked.out[A.title],picked.out[B.title],picked.out[C.title],picked.out[D.title]],[0,main.length,0,0],'only B got audio');assert.equal(picked.open,false);
  // 다시 열면 글 있음(고를 수 없음) · B는 오디오 있음
  await p2.evaluate(()=>openRestorePicker());await p2.waitForSelector('#restoreList .restore-row');
  const again2=await p2.evaluate(()=>[...document.querySelectorAll('#restoreList .restore-row')].map(r=>({base:r.dataset.base,textOff:r.querySelector('.pick-text').disabled,detail:r.querySelector('.shelf-detail').textContent})));
  assert.ok(again2.every(r=>r.textOff),'texts are already there');assert.match(again2.find(r=>r.base===B.sid).detail,/오디오 있음/);
  await ctx2.close();
  assert.deepEqual(errors,[]);
  console.log('지난 오디오 책 모두 다시 받기: 책마다 최근 오디오 + 고친 발음 조각 · 오래된 판·이미 있는 책 건너뜀 · 사이트에 남은 책도 · 끊기면 다시 열 때 이어 받기 · 저장소 불어남 알림 · 지우고 깨끗하게 다시 받기 · 고르기 창(글 먼저·오디오는 고른 책만) PASS');
 }finally{await browser?.close();server.close();await fs.rm(tmp,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exit(1)});
