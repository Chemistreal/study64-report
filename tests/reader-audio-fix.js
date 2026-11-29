'use strict';
// '발음 고친 곳만 바꾸기'(폰 쪽): 서버가 바뀐 문단만 만든 조각(fix.json + p001.mp3 …)을 받아 이 기기 오디오의 그 자리에 끼워 넣는다(applyAudioFix).
// 가짜 소리(문단 글마다 다른 높이의 삐 소리)로 '예전 발음' 책 오디오와 조각을 만들고(helpers/make_fix_fixture.py → edge_patch.py),
// 끼워 넣은 오디오를 브라우저에서 디코딩해 본다: 바뀐 문단은 새 소리, 나머지는 그대로, 문단 시간표가 소리와 맞고, 이은 자리(문단 사이 쉼)에 잡음이 없다.
// 읽던 문단은 그대로, 문단 지문(spoken)은 새 것으로, 받은 조각은 서버에서 지운다(키가 있을 때).
const {chromium}=require('playwright');
const http=require('node:http'),fs=require('node:fs/promises'),fss=require('node:fs'),path=require('node:path'),os=require('node:os');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'..');
const PY=process.env.YEOBAEK_PYTHON||(process.platform==='win32'?'D:/yeobaek-studio/tts-env/Scripts/python.exe':'python3');
(async()=>{
 const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'yb-fixr-'));
 const E=await import(pathToFileURL(path.join(root,'reader/pc-tool/engine.mjs')).href);
 const P=await import(pathToFileURL(path.join(root,'reader/pc-tool/publish.mjs')).href);
 // 문단 5개: 1번, 3·4번(끝까지 붙어 있음)이 바뀐다. 길이도 달라져(삐 소리 길이 = 글자 수/40초) 뒤 문단 시간이 옮겨져야 한다.
 const rep=(c,n)=>c.repeat(n);
 const old=[rep('가',40),rep('나',40),rep('다',60),rep('라',80),rep('마',50)];
 const now=[old[0],rep('바',90),old[2],rep('사',24),rep('아',70)];
 const site=path.join(tmp,'yeobaek-audio');P.writeShelf(site,{format:'yeobaek-audio-shelf',version:1,items:[]});
 const blocks=now.map(text=>({kind:'paragraph',text})),sid=P.bookId(E.bookFromBlocks('고친 책',blocks).hash);
 fss.writeFileSync(path.join(tmp,'old.json'),JSON.stringify(old));fss.writeFileSync(path.join(tmp,'new.json'),JSON.stringify(now));
 execFileSync(PY,['-X','utf8',path.join(__dirname,'helpers','make_fix_fixture.py'),path.join(root,'reader/pc-tool'),tmp,path.join(site,'books',sid+'-fix'),path.join(tmp,'old.json'),path.join(tmp,'new.json')],{encoding:'utf8'});
 const meta=JSON.parse(fss.readFileSync(path.join(tmp,'meta.json'),'utf8')),fix=JSON.parse(fss.readFileSync(path.join(site,'books',sid+'-fix','fix.json'),'utf8'));
 assert.deepEqual(fix.patches.map(p=>p.blocks),[[1],[3,4]],'runs of changed paragraphs');
 for(const i of [1,3,4])assert.ok(Math.abs(meta.old[i][0]-meta.new[i][0])>30,'test tones must differ');
 P.upsertShelf(site,{id:sid+'-fix',kind:'fix',title:'고친 책',manifest:'books/'+sid+'-fix/fix.json',changed:fix.changed,bytes:fix.patches.reduce((n,p)=>n+p.bytes,0),source:'iphone',published:Date.now()});
 const main=fss.readFileSync(path.join(tmp,'main.mp3')).toString('base64');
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
  const page=await browser.newPage();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  await page.goto(origin,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>typeof state!=='undefined'&&state.db);
  const bookId=await page.evaluate(async({main,blocks,meta,sid})=>{
   const book=await addBook('고친 책','md',blocks);book.index=2;await dbPut(book);
   if(await shelfIdFor(book)!==sid)throw Error('hash mismatch');
   const blob=new Blob([Uint8Array.from(atob(main),c=>c.charCodeAt(0))],{type:'audio/mpeg'});
   await storeReq('audio','readwrite',s=>s.put({id:book.id,blob,name:'고친 책.mp3',aiVoice:'Hyunsu',profile:'high',generatedAt:Date.now()-1000,timeline:meta.marks,timelineDuration:meta.duration}));
   state.audioIds.add(book.id);
   audioRequests[book.id]={id:sid+'-fix',title:book.title,requested:Date.now(),upgrade:true,rebuild:true,fix:true};await saveAudioRequests();
   return book.id
  },{main,blocks,meta,sid});
  assert.equal(await page.evaluate(id=>bookAudioBadge(id).text,bookId),'오디오 준비됨 · 바로 듣기 · 새 발음 고치는 중');
  await page.evaluate(()=>{audioPolling=false;return checkAudioRequests()});
  await page.waitForFunction(id=>!audioRequests[id],bookId,{timeout:15000});
  assert.match(await page.locator('#toast').textContent(),/발음 고친 3곳을 바꿨습니다/,'toast says how many paragraphs changed');
  const got=await page.evaluate(async id=>{
   const rec=await storeReq('audio','readonly',s=>s.get(id)),book=state.books.find(b=>b.id===id);
   const ctx=new OfflineAudioContext(1,24000,24000),buf=await ctx.decodeAudioData(await rec.blob.arrayBuffer()),x=buf.getChannelData(0);
   const power=(a,b,f)=>{let re=0,im=0,n=0;for(let i=Math.max(0,Math.round(a*24000));i<Math.min(x.length,Math.round(b*24000));i++,n++){const w=2*Math.PI*f*i/24000;re+=x[i]*Math.cos(w);im+=x[i]*Math.sin(w)}return n?Math.hypot(re,im)/n:0};
   const peak=(a,b)=>{let m=0;for(let i=Math.max(0,Math.round(a*24000));i<Math.min(x.length,Math.round(b*24000));i++)m=Math.max(m,Math.abs(x[i]));return m};
   return {timeline:rec.timeline,duration:rec.timelineDuration,size:rec.blob.size,decoded:buf.duration,spoken:rec.spoken,index:book.index,audioTime:book.audioTime,
    measure:(window.__m=(tl,tones)=>tl.map(([b,t],i)=>{const D=1105/24000,start=t+2*D,[f,sec]=tones[i];return {b,want:power(start+.06,start+sec-.06,f),gap:i+1<tl.length?peak(start+sec+.03,tl[i+1][1]+2*D-.02):0}}),null)}
  },bookId);
  assert.equal(got.timeline.length,5);assert.deepEqual(got.timeline.map(m=>m[0]),[0,1,2,3,4]);
  assert.equal(got.index,2,'the reading position stays');assert.equal(got.audioTime,0);
  assert.deepEqual(got.spoken,fix.spoken,'paragraph fingerprints are replaced');
  assert.equal(got.size%144,0,'still whole CBR frames');
  // 소리 확인: 각 문단 자리에 그 문단의 새 소리가 있고(예전 소리는 없음), 문단 사이 쉼은 조용하다
  const check=await page.evaluate(({tl,newT,oldT})=>{const m=window.__m(tl,newT),o=window.__m(tl,oldT);return m.map((r,i)=>({...r,old:o[i].want}))},{tl:got.timeline,newT:meta.new,oldT:meta.old});
  for(const [i,r] of check.entries()){
   assert.ok(r.want>0.05,'paragraph '+i+' has its (new) tone at the timeline position: '+JSON.stringify(r));
   if([1,3,4].includes(i))assert.ok(r.old<r.want/4,'paragraph '+i+' no longer has the old tone: '+JSON.stringify(r));
   assert.ok(r.gap<0.02,'the pause after paragraph '+i+' is silent (no click at the splice): '+JSON.stringify(r));
  }
  // 뒤 문단 시간이 바뀐 길이만큼 옮겨졌다(1번이 1초 길어지고, 3·4번이 바뀜) · 전체 길이
  assert.ok(got.timeline[2][1]-meta.marks[2][1]>0.9,'paragraph 2 moved later by about the extra second: '+JSON.stringify([got.timeline,meta.marks]));
  assert.ok(Math.abs(got.decoded-got.duration)<0.2,'timeline duration matches the decoded audio: '+got.decoded+' vs '+got.duration);
  assert.deepEqual(errors,[]);
  console.log('발음 고친 곳만 바꾸기(폰): 바뀐 문단 자리에 조각 끼워 넣기 · 새 소리·예전 소리 없음 · 이은 자리 조용함 · 시간표 옮김 · 읽던 자리 그대로 PASS');
 }finally{await browser?.close();server.close();await fs.rm(tmp,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exit(1)});
