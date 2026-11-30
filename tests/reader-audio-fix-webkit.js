'use strict';
// '발음 고친 곳만 바꾸기'를 아이폰과 같은 엔진(WebKit)에서: 끼워 넣은 오디오가 디스크에서 제 크기로 저장되는지 본다.
// WebKit은 기기 저장소에서 꺼낸 오디오를 잘라(slice) 이은 Blob을 다시 저장하면 자른 조각마다 원래 파일 전체를 복사해 둔다(크기 값은 맞게 보임).
// 그래서 끼워 넣기를 거듭하면 한 파일이 곱절로 불어 아이폰 크롬에서 78GB·148GB MP3가 되었다(2026-11-30). 리더는 freshAudioBlob으로 새 덩어리를 만들어 저장한다.
// 통째로 이어 저장하면 반대로 원래 파일을 가리키기만 해서, 원래 기록을 지우면 오디오를 읽을 수 없게 된다(NotFoundError). 그래서 리더는 덩어리(audioChunks)로 나눠 저장한다.
// 큰 오디오(앞에 무음 프레임 약 40MB — 16MB 덩어리 여러 개)를 넣고 끼워 넣은 뒤, 끝까지 읽히는지와 브라우저 프로필 폴더의 실제 용량이 늘지 않았는지(남은 조각도 없는지) 잰다.
// 이어서 설정의 기기 저장소 정리: 사용량 표시, '남은 오디오 조각 정리', '오디오만 모두 지우기', '기기 저장소 완전 초기화'.
const {webkit}=require('playwright');
const http=require('node:http'),fs=require('node:fs/promises'),fss=require('node:fs'),path=require('node:path'),os=require('node:os');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'..');
const PY=process.env.YEOBAEK_PYTHON||(process.platform==='win32'?'D:/yeobaek-studio/tts-env/Scripts/python.exe':'python3');
const du=dir=>{let n=0;const walk=p=>{for(const e of fss.readdirSync(p,{withFileTypes:true})){const f=path.join(p,e.name);if(e.isDirectory())walk(f);else try{n+=fss.statSync(f).size}catch(x){}}};walk(dir);return n};
const MB=x=>(x/1048576).toFixed(1)+'MB';
(async()=>{
 const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'yb-fixw-'));
 const E=await import(pathToFileURL(path.join(root,'reader/pc-tool/engine.mjs')).href);
 const P=await import(pathToFileURL(path.join(root,'reader/pc-tool/publish.mjs')).href);
 const rep=(c,n)=>c.repeat(n);
 const old=[rep('가',40),rep('나',40),rep('다',60),rep('라',80),rep('마',50)];
 const now=[old[0],rep('바',90),old[2],rep('사',24),rep('아',70)];
 const site=path.join(tmp,'yeobaek-audio');P.writeShelf(site,{format:'yeobaek-audio-shelf',version:1,items:[]});
 const blocks=now.map(text=>({kind:'paragraph',text})),sid=P.bookId(E.bookFromBlocks('고친 책',blocks).hash);
 fss.writeFileSync(path.join(tmp,'old.json'),JSON.stringify(old));fss.writeFileSync(path.join(tmp,'new.json'),JSON.stringify(now));
 execFileSync(PY,['-X','utf8',path.join(__dirname,'helpers','make_fix_fixture.py'),path.join(root,'reader/pc-tool'),tmp,path.join(site,'books',sid+'-fix'),path.join(tmp,'old.json'),path.join(tmp,'new.json')],{encoding:'utf8'});
 const meta=JSON.parse(fss.readFileSync(path.join(tmp,'meta.json'),'utf8')),fix=JSON.parse(fss.readFileSync(path.join(site,'books',sid+'-fix','fix.json'),'utf8'));
 P.upsertShelf(site,{id:sid+'-fix',kind:'fix',title:'고친 책',manifest:'books/'+sid+'-fix/fix.json',changed:fix.changed,bytes:fix.patches.reduce((n,p)=>n+p.bytes,0),source:'iphone',published:Date.now()});
 // 책 오디오 앞에 첫 프레임(무음)을 약 8MB 붙여 크게 만든다 → 문단 시간표도 그만큼 뒤로
 const main=fss.readFileSync(path.join(tmp,'main.mp3'));assert.equal(main.length%144,0);
 const PAD=290000,big=Buffer.concat([Buffer.concat(Array(PAD).fill(main.subarray(0,144))),main]),padSec=PAD*576/24000;
 const marks=meta.marks.map(([b,t])=>[b,Math.round((t+padSec)*1000)/1000]),duration=meta.duration+padSec;
 const server=http.createServer(async(req,res)=>{
  const url=decodeURIComponent((req.url||'/').split('?')[0]);let filename;
  if(url==='/big.mp3'){res.setHeader('Content-Type','audio/mpeg');res.end(big);return}
  if(url.startsWith('/yeobaek-audio/'))filename=path.resolve(site,url.slice('/yeobaek-audio/'.length));
  else filename=path.resolve(root,url==='/'?'reader/index.html':'reader/'+url.replace(/^\//,''));
  try{const data=await fs.readFile(filename);res.setHeader('Content-Type',filename.endsWith('.js')?'text/javascript; charset=utf-8':filename.endsWith('.json')?'application/json':filename.endsWith('.mp3')?'audio/mpeg':'text/html; charset=utf-8');res.end(data)}catch(e){res.writeHead(404);res.end()}
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port+'/';
 const profile=path.join(tmp,'profile');let ctx;
 try{
  ctx=await webkit.launchPersistentContext(profile,{headless:true});
  const page=ctx.pages()[0]||await ctx.newPage();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  await page.goto(origin,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>typeof state!=='undefined'&&state.db);
  const bookId=await page.evaluate(async({blocks,marks,duration,sid})=>{
   const book=await addBook('고친 책','md',blocks);book.index=2;await dbPut(book);
   if(await shelfIdFor(book)!==sid)throw Error('hash mismatch');
   const blob=await (await fetch('/big.mp3')).blob();
   await storeReq('audio','readwrite',s=>s.put({id:book.id,blob,name:'고친 책.mp3',aiVoice:'Hyunsu',profile:'high',generatedAt:Date.now()-1000,timeline:marks,timelineDuration:duration}));
   state.audioIds.add(book.id);
   return book.id
  },{blocks,marks,duration,sid});
  // 저장된 오디오를 한 번 읽어 들인다(폰에서 듣던 책처럼 기기 저장소에서 꺼낸 Blob을 자르게)
  await page.evaluate(async id=>{const r=await storeReq('audio','readonly',s=>s.get(id));return r.blob.size},bookId);
  await page.waitForTimeout(500);
  const before=du(profile);
  for(let round=1;round<=2;round++){
   await page.evaluate(({id,sid})=>{audioRequests[id]={id:sid+'-fix',title:'고친 책',requested:Date.now(),upgrade:true,rebuild:true,fix:true};audioPolling=false;return checkAudioRequests()},{id:bookId,sid});
   await page.waitForFunction(id=>!audioRequests[id],bookId,{timeout:30000});
  }
  const got=await page.evaluate(async id=>{const r=await readAudio(id);const keys=(await storeReq('meta','readonly',s=>s.getAllKeys())).filter(k=>/^audio-(part|stage):/.test(String(k)));return {size:r.blob.size,read:(await r.blob.arrayBuffer()).byteLength,chunks:r.chunks?.count||0,keys:keys.length+(await orphanAudioGens()).length,timeline:r.timeline}},bookId);
  await page.waitForTimeout(800);
  const after=du(profile);
  console.log('WebKit 끼워 넣기 두 번: 오디오',MB(got.size),'· 프로필 폴더',MB(before),'→',MB(after));
  assert.ok(Math.abs(got.size-big.length)<200000,'audio stays about the same size: '+got.size);
  assert.equal(got.read,got.size,'the spliced audio reads back to the end (not a dangling reference)');assert.ok(got.chunks>=3,'stored as several fresh chunks: '+got.chunks);
  assert.equal(got.keys,0,'no staged parts or orphan chunks left');
  assert.ok(after<before+big.length*0.5,'the stored audio must not grow on disk (WebKit slice copy): '+MB(before)+' → '+MB(after));
  // ── 설정의 기기 저장소 정리 ──
  await page.evaluate(async()=>{await storeReq('meta','readwrite',s=>{s.put({key:'audio-part:x:0:0',value:new Blob([new Uint8Array(3e6)])});s.put({key:'audio-stage:y:0',value:new Blob([new Uint8Array(2e6)])})});
   await storeReq('aiParts','readwrite',s=>s.put({id:'p1',blob:new Blob([new Uint8Array(1e6)])}));
   await storeReq('audio','readwrite',s=>s.put({id:'lost-book',blob:new Blob([new Uint8Array(2e6)],{type:'audio/mpeg'}),name:'x.mp3'}));
   const broken=await addBook('깨진 책','md',[{kind:'paragraph',text:'파일이 없는 오디오'}]);await storeReq('audio','readwrite',s=>s.put({id:broken.id,chunks:{gen:'gone',count:2,size:100,type:'audio/mpeg'},name:'b.mp3'}));state.audioIds.add(broken.id)});
  await page.evaluate(()=>updateStorageStatus());
  const shown=await page.evaluate(()=>({usage:$('#storageUsage').textContent,detail:$('#storageDetail').textContent}));
  assert.match(shown.usage,/(GB|MB|KB) 사용 중/,'usage shown big: '+shown.usage);
  assert.match(shown.detail,/책 2 · 오디오 3 · 설정·기록 \d+ · 기기 AI 조각 1 · 원본 파일 \d+ · 휴지통 0 · 오디오 총 [\d.]+ MB · 남은 오디오 조각 2개/,shown.detail);
  await page.evaluate(()=>cleanAudioLeftovers());
  const cleaned=await page.evaluate(async id=>({detail:$('#storageDetail').textContent,status:$('#storageActionStatus').textContent,audio:await storeReq('audio','readonly',s=>s.getAllKeys()),parts:await storeReq('aiParts','readonly',s=>s.count())}),bookId);
  assert.deepEqual(cleaned.audio,[bookId],'the orphan and the unreadable audio are removed');assert.equal(cleaned.parts,0);
  assert.match(cleaned.status,/남은 오디오 조각 2개, 기기 AI 조각 1개, 책 없는 오디오 1개, 읽을 수 없는 오디오 1개를 지웠습니다\. 지운 현수 오디오는 .+ 사용량 .+ → .+\./,cleaned.status);
  assert.doesNotMatch(cleaned.detail,/남은 오디오 조각/);
  await page.evaluate(()=>clearAllAudio());
  const cleared=await page.evaluate(async()=>({audio:await storeReq('audio','readonly',s=>s.count()),pos:await storeReq('audioPositions','readonly',s=>s.count()),books:await storeReq('books','readonly',s=>s.count()),status:$('#storageActionStatus').textContent,ids:state.audioIds.size}));
  assert.deepEqual([cleared.audio,cleared.pos,cleared.books,cleared.ids],[0,0,2,0],'audio gone, the books stay');
  assert.equal(await page.evaluate(()=>storeReq('audioChunks','readonly',s=>s.count())),0,'chunks gone too');
  assert.match(cleared.status,/오디오 1개를 지웠습니다\. 사용량/);
  // 완전 초기화: 첫 확인(글 백업 권함)은 취소 → 두 번 확인 → 데이터베이스·캐시·yb- 키를 지우고 새로고침
  page.removeAllListeners('dialog');const asked=[];page.on('dialog',d=>{asked.push(d.message());asked.length===1?d.dismiss():d.accept()});
  await page.evaluate(()=>{localStorage.setItem('yb-audio-wanted','["x"]');localStorage.setItem('other-site-key','1');return caches.open('test-cache').then(c=>c.put('/x',new Response('x')))});
  await Promise.all([page.waitForEvent('load',{timeout:20000}),page.evaluate(()=>resetDeviceStorage())]);
  assert.equal(asked.length,3,'backup suggestion + two confirmations: '+JSON.stringify(asked));assert.match(asked[0],/글 백업/);
  await page.waitForFunction(()=>typeof state!=='undefined'&&state.db);
  const reset=await page.evaluate(async()=>({books:state.books.length,audio:await storeReq('audio','readonly',s=>s.count()),wanted:localStorage.getItem('yb-audio-wanted'),other:localStorage.getItem('other-site-key'),cache:await caches.has('test-cache')}));
  assert.deepEqual(reset,{books:0,audio:0,wanted:null,other:'1',cache:false});
  assert.deepEqual(errors,[]);
  // 저장소를 아예 못 열면(아이폰 저장 공간이 꽉 참 등) 그 자리에 초기화 화면이 뜨고, 거기서 지우면 다시 열린다
  await page.evaluate(()=>addBook('남은 책','md',[{kind:'paragraph',text:'지워질 글'}]));
  await page.addInitScript(()=>{if(localStorage.getItem('yb-test-db')!=='broken'&&localStorage.getItem('yb-test-db')!=='slow')return;const real=indexedDB.open.bind(indexedDB),mode=localStorage.getItem('yb-test-db');window.__ybDbOpenWaitMs=1500;
   indexedDB.open=(name,v)=>{if(name!=='yeobaek-reader-v1')return real(name,v);const req={};if(mode==='broken')setTimeout(()=>{req.error=new DOMException('The quota has been exceeded.','QuotaExceededError');req.onerror?.({target:req})},50);return req}});
  for(const mode of ['broken','slow']){
   await page.evaluate(m=>localStorage.setItem('yb-test-db',m),mode);
   page.removeAllListeners('dialog');const seen=[];page.on('dialog',d=>{seen.push(d.message());d.accept()});
   await page.reload({waitUntil:'domcontentloaded'});
   await page.waitForSelector('#storageRescue',{timeout:10000});
   const text=await page.locator('#storageRescue').textContent();
   assert.match(text,mode==='broken'?/이유: The quota has been exceeded/:/15초 넘게/,text);assert.match(text,/인터넷 사용 기록 삭제/);
   await Promise.all([page.waitForEvent('load',{timeout:20000}),page.click('#rescueResetBtn')]);
   assert.equal(seen.length,2,'two confirmations: '+JSON.stringify(seen));
   await page.waitForFunction(()=>typeof state!=='undefined'&&state.db);
   const after=await page.evaluate(()=>({books:state.books.length,rescue:!!document.getElementById('storageRescue'),flag:localStorage.getItem('yb-test-db')}));
   assert.deepEqual(after,{books:0,rescue:false,flag:null},mode);
   await page.evaluate(()=>addBook('남은 책','md',[{kind:'paragraph',text:'지워질 글'}]));
  }
  console.log('WebKit 끼워 넣기 디스크 크기 그대로 · 기기 저장소 표시·조각 정리·오디오만 지우기·완전 초기화 · 저장소를 못 열 때 초기화 화면(실패·오래 걸림) PASS');
 }finally{await ctx?.close();server.close();await fs.rm(tmp,{recursive:true,force:true}).catch(()=>{})}
})().catch(e=>{console.error(e);process.exit(1)});
