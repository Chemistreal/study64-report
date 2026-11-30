'use strict';
// '책·읽던 자리만 남기고 초기화': 책 글·읽던 문단·책갈피·설정·GitHub 키만 따로 두고(Cache Storage yb-keep) 기기 저장소를 통째로 지운 뒤,
// 다시 열 때 되살리고 현수 오디오가 있던 책만 지금 발음으로 처음부터 다시 만들도록 inbox/<id>.json 을 보낸다(발음 조각 끼워 넣기 아님). 완성되면 받도록 audioWanted에 넣는다.
const {chromium}=require('playwright');
const http=require('node:http'),fs=require('node:fs/promises'),path=require('node:path');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
(async()=>{
 const server=http.createServer(async(req,res)=>{
  const url=decodeURIComponent((req.url||'/').split('?')[0]);
  if(url.startsWith('/yeobaek-audio/')){res.writeHead(404);res.end();return}
  const filename=path.resolve(root,url==='/'?'reader/index.html':'reader/'+url.replace(/^\//,''));
  try{const data=await fs.readFile(filename);res.setHeader('Content-Type',filename.endsWith('.js')?'text/javascript; charset=utf-8':filename.endsWith('.json')?'application/json':'text/html; charset=utf-8');res.end(data)}catch(e){res.writeHead(404);res.end()}
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port+'/';
 let browser;
 try{
  browser=await chromium.launch({headless:true});
  const page=await browser.newPage();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));const asked=[];page.on('dialog',d=>{asked.push(d.message());d.accept()});
  const puts=[];
  await page.route('https://api.github.com/**',async route=>{
   const req=route.request(),u=new URL(req.url());
   const json=(status,body)=>route.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(body)});
   if(req.headers()['authorization']!=='Bearer github_pat_good')return json(401,{});
   const m=u.pathname.match(/\/contents\/inbox\/([\w-]+)\.json$/);
   if(m&&req.method()==='PUT'){puts.push({id:m[1],body:JSON.parse(Buffer.from(JSON.parse(req.postData()).content,'base64').toString('utf8'))});return json(201,{content:{sha:'s'}})}
   return json(404,{});
  });
  await page.goto(origin,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>typeof state!=='undefined'&&state.db);
  const before=await page.evaluate(async()=>{
   const a=await addBook('오디오 있던 책','md',[{kind:'paragraph',text:'첫 문단'},{kind:'paragraph',text:'둘째 문단'},{kind:'paragraph',text:'셋째 문단'}]);
   a.index=2;a.audioTime=123;a.bookmarks=[{index:1,label:'표시'}];await dbPut(a);
   const b=await addBook('글만 있던 책','md',[{kind:'paragraph',text:'글 하나'},{kind:'paragraph',text:'글 둘'}]);b.index=1;await dbPut(b);
   const t=await addBook('휴지통 갈 책','md',[{kind:'paragraph',text:'지울 글'}]);await moveToTrash([t]);
   await storeReq('audio','readwrite',s=>s.put({id:a.id,blob:new Blob([new Uint8Array(5000)],{type:'audio/mpeg'}),name:'a.mp3',aiVoice:'Hyunsu',profile:'high'}));state.audioIds.add(a.id);
   await storeReq('audioPositions','readwrite',s=>s.put({id:a.id,time:123}));
   const w=new AudioChunkWriter();await w.putBlob(new Blob([new Uint8Array(3000)]));await w.finish();w.release();   // 주인 없는 덩어리
   await storeReq('meta','readwrite',s=>s.put({key:GITHUB_KEY_META,value:'github_pat_good'}));githubKey='github_pat_good';
   state.settings.font=23;await saveSettings();
   return {a:a.id,b:b.id}});
  await Promise.all([page.waitForEvent('load',{timeout:20000}),page.evaluate(()=>resetKeepLibrary())]);
  assert.equal(asked.length,2,JSON.stringify(asked));assert.match(asked[0],/책 2권의 글과 읽던 자리.+현수 오디오가 있던 1권은 지금 발음으로 처음부터 다시 만들어/s);
  await page.waitForFunction(()=>typeof state!=='undefined'&&state.db&&state.books.length===2);
  await page.waitForFunction(()=>!localStorage.getItem('yb-regen')&&Object.keys(audioRequests).length===1,null,{timeout:15000});
  const after=await page.evaluate(async()=>({
   books:state.books.map(b=>({id:b.id,title:b.title,index:b.index,audioTime:b.audioTime||0,marks:(b.bookmarks||[]).length})).sort((x,y)=>x.title.localeCompare(y.title)),
   audio:await storeReq('audio','readonly',s=>s.count()),positions:await storeReq('audioPositions','readonly',s=>s.count()),chunks:await storeReq('audioChunks','readonly',s=>s.count()),
   trash:await storeReq('trash','readonly',s=>s.count()),font:state.settings.font,key:githubKey,keep:await caches.has('yb-keep'),
   wanted:JSON.parse(localStorage.getItem('yb-audio-wanted')||'[]'),requests:Object.values(audioRequests)}));
  assert.deepEqual(after.books,[{id:before.b,title:'글만 있던 책',index:1,audioTime:0,marks:0},{id:before.a,title:'오디오 있던 책',index:2,audioTime:0,marks:1}],'same books, same paragraph, bookmarks kept, old seconds dropped');
  assert.deepEqual([after.audio,after.positions,after.chunks,after.trash],[0,0,0,0],'audio, positions, chunks and trash are gone');
  assert.equal(after.font,23,'settings kept');assert.equal(after.key,'github_pat_good','GitHub key kept');assert.equal(after.keep,false,'the kept copy is removed after restoring');
  assert.equal(puts.length,1,JSON.stringify(puts.map(p=>p.id)));assert.match(puts[0].id,/^b-[0-9a-f]{12}$/,'a full rebuild request (not -fix)');assert.equal(puts[0].body.fix,undefined);assert.equal(puts[0].body.title,'오디오 있던 책');
  assert.deepEqual(after.wanted,[before.a],'downloads as soon as it is ready');
  assert.deepEqual(errors,[]);
  console.log('책·읽던 자리만 남기고 초기화: 책·문단·책갈피·설정·키 되살림 · 오디오·위치·덩어리·휴지통 지움 · 오디오 있던 책만 처음부터 다시 만들기 요청 · 완성되면 받기 PASS');
 }finally{await browser?.close();server.close()}
})().catch(e=>{console.error(e);process.exit(1)});
