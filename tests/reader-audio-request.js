'use strict';
// 여백 '내가 담은 책도 현수 오디오로': 리더가 글(문단 그대로)을 오디오 저장소 inbox/ 에 보내고(GitHub 키),
// 저장소의 GitHub Actions가 만들면 목록에 생긴 같은 본문의 책을 받아 그 책에 붙인다. 실패하면 카드에 보여 준다.
// GitHub API는 가짜로 대신한다(키·요청 내용·권한 오류를 본다). 키는 설정·백업에 들어가지 않는다.
const {chromium}=require('playwright');
const http=require('node:http'),fs=require('node:fs/promises'),fss=require('node:fs'),path=require('node:path'),os=require('node:os');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'..');
(async()=>{
 const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'yb-req-'));
 const E=await import(pathToFileURL(path.join(root,'reader/pc-tool/engine.mjs')).href);
 const P=await import(pathToFileURL(path.join(root,'reader/pc-tool/publish.mjs')).href);
 const site=path.join(tmp,'yeobaek-audio');P.writeShelf(site,{format:'yeobaek-audio-shelf',version:1,items:[]});
 const server=http.createServer(async(req,res)=>{
  const url=decodeURIComponent((req.url||'/').split('?')[0]);let filename;
  if(url.startsWith('/yeobaek-audio/'))filename=path.resolve(site,url.slice('/yeobaek-audio/'.length));
  else filename=path.resolve(root,url==='/'?'reader/index.html':'reader/'+url.replace(/^\//,''));
  try{const data=await fs.readFile(filename);res.setHeader('Content-Type',filename.endsWith('.js')?'text/javascript; charset=utf-8':filename.endsWith('.json')?'application/json':filename.endsWith('.mp3')?'audio/mpeg':'text/html; charset=utf-8');res.end(data)}catch(e){res.writeHead(404);res.end()}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port+'/';
 let browser;
 try{
  browser=await chromium.launch({headless:true});
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  // 가짜 GitHub: 키 확인 · inbox 파일 올리기 · 실패 표시(raw)
  const puts=[],deletes=[],inbox=new Map(),failed=new Map(),gitTrees=[],logPuts=[],logRefs=[];let keyOk=true,gitHead=1,buildStatus=null;
  await page.route('https://api.github.com/**',async route=>{
   const req=route.request(),u=new URL(req.url()),auth=req.headers()['authorization'];
   const json=(status,body)=>route.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(body)});
   if(auth!=='Bearer github_pat_good'||!keyOk)return json(401,{message:'Bad credentials'});
   if(u.pathname==='/repos/Chemistreal/yeobaek-audio')return json(200,{full_name:'Chemistreal/yeobaek-audio'});
   const m=u.pathname.match(/^\/repos\/Chemistreal\/yeobaek-audio\/contents\/inbox\/(b-[0-9a-f]{12}(?:-hq|-fix)?)\.json$/);
   if(!m){
    const g=u.pathname.replace('/repos/Chemistreal/yeobaek-audio','');
    if(req.method()==='GET'&&g==='/contents/status.json')return buildStatus?route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(buildStatus)}):json(404,{});   // 서버 진행률(build-status 가지)
    if(g.startsWith('/contents/logs/')){if(req.method()==='PUT'){logPuts.push({path:g,...JSON.parse(req.postData())});return json(201,{content:{sha:'log1'}})}return json(404,{})}   // 재생 기록 올리기
    if(req.method()==='POST'&&g==='/git/refs'){logRefs.push(JSON.parse(req.postData()));return json(201,{})}
    if(req.method()==='GET'&&g==='/contents/inbox')return json(200,[...inbox.keys()].map(id=>({name:id+'.json',sha:'sha-'+id+(failed.has(id)?'-failed':'')})));   // 폴더 목록(sha가 바뀐 요청만 받아 본다)
    if(req.method()==='GET'&&g==='/git/ref/heads/main')return json(200,{object:{sha:'c'+gitHead}});
    if(req.method()==='GET'&&g==='/git/commits/c'+gitHead)return json(200,{tree:{sha:'t'+gitHead}});
    if(req.method()==='GET'&&g==='/git/trees/t'+gitHead){const list=[];const walk=(d,pre)=>{for(const e of fss.readdirSync(d,{withFileTypes:true})){const p=pre+e.name;if(e.isDirectory())walk(path.join(d,e.name),p+'/');else list.push({path:p,type:'blob',sha:p==='index.json'?'idx':'x'})}};walk(site,'');return json(200,{tree:list})}
    if(req.method()==='GET'&&g==='/git/blobs/idx')return json(200,{content:fss.readFileSync(path.join(site,'index.json')).toString('base64').replace(/(.{60})/g,'$1\n'),encoding:'base64'});
    if(req.method()==='POST'&&g==='/git/trees'){const body=JSON.parse(req.postData());gitTrees.push(body);return json(201,{sha:'nt'+gitTrees.length})}
    if(req.method()==='POST'&&g==='/git/commits')return json(201,{sha:'nc'+gitTrees.length});
    if(req.method()==='PATCH'&&g==='/git/refs/heads/main'){   // 실제로 지운 것처럼 site 폴더에 반영
     const tree=gitTrees[gitTrees.length-1];for(const t of tree.tree){if(t.sha===null)fss.rmSync(path.join(site,t.path),{force:true});else if(t.path==='index.json')fss.writeFileSync(path.join(site,'index.json'),t.content)}gitHead++;return json(200,{})}
    return json(404,{});
   }
   if(req.method()==='GET')return inbox.has(m[1])?json(200,{sha:'sha-'+m[1]}):json(404,{message:'Not Found'});
   if(req.method()==='DELETE'){deletes.push({id:m[1],sha:JSON.parse(req.postData()).sha});inbox.delete(m[1]);return json(200,{})}
   const body=JSON.parse(req.postData());puts.push({id:m[1],sha:body.sha||null,message:body.message,data:JSON.parse(Buffer.from(body.content,'base64').toString('utf8'))});inbox.set(m[1],true);failed.delete(m[1]);   // 다시 보낸 요청 파일에는 실패 표시가 없다(남겨 두면 1분 확인이 옛 실패를 다시 읽어 흔들렸다)
   return json(201,{content:{sha:'sha-'+m[1]}});
  });
  await page.route('https://raw.githubusercontent.com/**',route=>{const id=(route.request().url().match(/inbox\/(b-[0-9a-f]{12}(?:-hq|-fix)?)\.json/)||[])[1];return failed.has(id)?route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({error:failed.get(id)})}):route.fulfill({status:404,body:''})});
  await page.goto(origin,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>typeof state!=='undefined'&&state.db);
  // 1) 키: 틀린 키는 거절, 맞는 키는 이 기기에만 저장(설정·백업에는 없음)
  await page.evaluate(()=>openLayer('#settingsDrawer'));
  await page.locator('#githubKeyInput').fill('github_pat_wrong');await page.locator('#githubKeySave').click();
  await page.waitForTimeout(400);assert.equal(await page.evaluate(()=>githubKey),'','a rejected key is not saved');
  await page.locator('#githubKeyInput').fill('github_pat_good');await page.locator('#githubKeySave').click();
  await page.waitForFunction(()=>githubKey==='github_pat_good');
  await page.waitForFunction(()=>/저장되어 있습니다/.test(document.querySelector('#githubKeyStatus').textContent));   // 키는 저장소에 적은 뒤 표시가 바뀐다
  assert.equal(await page.locator('#githubKeyInput').inputValue(),'','the key field is cleared after saving');
  const where=await page.evaluate(async()=>({meta:(await storeReq('meta','readonly',s=>s.get('githubAudioKey')))?.value,inSettings:JSON.stringify(state.settings).includes('github_pat'),inBackup:JSON.stringify(exportableSettings()).includes('github_pat')}));
  assert.deepEqual(where,{meta:'github_pat_good',inSettings:false,inBackup:false});
  await page.evaluate(()=>closeLayers());
  // 2) 책 관리 → 현수 오디오 만들기: 문단 그대로·같은 해시 이름으로 inbox에 올린다
  const blocks=[{kind:'heading',text:'요청 시험',level:1},{kind:'paragraph',text:'첫 문단입니다.'},{kind:'paragraph',text:'둘째 문단입니다.'}];
  const bookId=await page.evaluate(async blocks=>(await addBook('요청 시험','md',blocks)).id,blocks);
  await page.evaluate(()=>backToLibrary());
  await page.evaluate(id=>openBookActions(id),bookId);
  assert.equal(await page.locator('#requestAudioBtn').textContent(),'현수 오디오 만들기');
  // 아이폰 폭에서 책 관리 버튼들이 화면 밖으로 밀리지 않는다(예전: '현수 오디오 만들기'가 왼쪽으로 잘림)
  const fit=await page.evaluate(()=>[...document.querySelectorAll('#bookActionsModal .modal-actions button')].map(b=>{const r=b.getBoundingClientRect();return {t:b.textContent,left:Math.round(r.left),right:Math.round(r.right)}}));
  for(const b of fit)assert.ok(b.left>=0&&b.right<=390,'book action buttons fit the phone: '+JSON.stringify(fit));
  await page.locator('#requestAudioBtn').click();
  await page.waitForFunction(()=>Object.keys(audioRequests).length===1);
  const expected=E.bookFromBlocks('요청 시험',blocks);
  assert.equal(puts.length,1);const sent=puts[0];
  assert.equal(sent.id,P.bookId(expected.hash),'request is named by the same body hash the builder will compute');
  assert.equal(sent.data.format,'yeobaek-audio-request');assert.equal(sent.data.speed,1.5);assert.equal(sent.data.profile,'high','new Hyunsu audio is made in high quality');assert.deepEqual(sent.data.blocks.map(b=>[b.kind,b.text]),expected.blocks.map(b=>[b.kind,b.text]),'blocks are sent as stored');
  assert.equal(E.bookFromBlocks(sent.data.title,sent.data.blocks).hash,expected.hash,'the builder rebuilds the identical book');
  const badge=t=>page.locator('#bookGrid .book-card',{hasText:t}).locator('.book-audio');
  await page.waitForFunction(()=>[...document.querySelectorAll('#bookGrid .book-audio')].some(el=>!el.hidden&&/만드는 중/.test(el.textContent)));
  await page.evaluate(id=>openBookActions(id),bookId);
  assert.deepEqual(await page.evaluate(()=>({text:$('#requestAudioBtn').textContent,disabled:$('#requestAudioBtn').disabled})),{text:'완성됐는지 확인하고 받기',disabled:false});
  await page.evaluate(()=>closeLayers());
  // 3) Actions가 만들었다고 치고 목록에 올린다 → 확인하면 받아서 그 책에 붙는다(새 책을 만들지 않음)
  const mp3=path.join(tmp,'a.mp3'),bytes=Buffer.from(Array.from({length:2400},(_,i)=>(i*11+3)%251));fss.writeFileSync(mp3,bytes);
  const r={mp3,marks:expected.blocks.map((b,i)=>[i,i*2]),duration:6,bytes:bytes.length,speed:1.5,profile:'small'};
  E.writeSiteBundle(expected,r,path.join(site,'books',sent.id),{partBytes:1000});
  P.upsertShelf(site,{id:sent.id,title:expected.title,manifest:'books/'+sent.id+'/book.json',bytes:bytes.length,duration:6,source:'iphone'});
  P.upsertShelf(site,{id:'b-000000000000',title:'PC 추천 글',manifest:'books/b-000000000000/book.json',bytes:10,duration:1});   // PC가 올린 추천 글(지우면 안 됨)
  await page.evaluate(()=>checkAudioRequests());
  assert.match(await badge('요청 시험').textContent(),/^⬇ 현수 오디오 받기/,'finished audio waits for a tap on the card');
  assert.equal(await page.evaluate(id=>state.audioIds.has(id),bookId),false,'nothing downloads by itself');
  await badge('요청 시험').click();
  await page.waitForFunction(id=>state.audioIds.has(id),bookId,{timeout:10000});
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('yb-audio-wanted')||'[]').length),0,'a finished download leaves the to-download list');
  const attached=await page.evaluate(async id=>{const a=await readAudio(id);return {books:state.books.length,size:a.blob.size,timeline:a.timeline.length,pending:Object.keys(audioRequests).length}},bookId);
  assert.deepEqual(attached,{books:1,size:bytes.length,timeline:3,pending:0});
  // 받은 뒤: 아이폰 요청분은 서버에서 책 폴더 전체와 목록 항목을 기록 하나로 지운다. PC 추천 글은 남는다.
  await page.waitForFunction(()=>true);for(let i=0;i<50&&gitHead<2;i++)await new Promise(r=>setTimeout(r,100));   // 지우기 기록(PATCH)까지 끝난 뒤 본다
  assert.equal(gitTrees.length,1,'one commit removes the downloaded book from the server');
  const del=gitTrees[0].tree;
  assert.ok(del.filter(t=>t.sha===null).length>=4&&del.filter(t=>t.sha===null).every(t=>t.path.startsWith('books/'+sent.id+'/')),'every file of that book folder (parts, book.json, 원문) is removed: '+JSON.stringify(del.map(t=>t.path)));
  // 지운 책은 지난 책 목록(archive.json)에 '파일이 있던 기록'과 함께 남고, 그 기록은 태그로 붙든다(지난 오디오 책 모두 다시 받기)
  const arch=JSON.parse(del.find(t=>t.path==='archive.json')?.content||'null');
  assert.equal(arch?.format,'yeobaek-audio-archive');assert.equal(arch.items[0].id,sent.id);assert.equal(arch.items[0].commit,'c1');assert.equal(arch.items[0].manifest,'books/'+sent.id+'/book.json');
  assert.ok(logRefs.some(r=>r.ref==='refs/tags/archive-'+sent.id+'-c1'&&r.sha==='c1'),'the commit with the files is tagged: '+JSON.stringify(logRefs));
  const left=P.readShelf(site).items.map(x=>x.id);
  assert.ok(!left.includes(sent.id)&&left.includes('b-000000000000'),'the shelf entry is gone, the PC shelf book stays: '+left);
  assert.ok(!fss.existsSync(path.join(site,'books',sent.id,'audio.001.mp3')));
  assert.match(await badge('요청 시험').textContent(),/오디오 준비됨/);
  // 3-2) 큰 책 받기가 멈춰도(아이폰이 앱을 화면 밖으로 보내면 받던 것을 멈춤) 작은 책은 먼저 붙고, 멈춘 받기는 버렸다가 다음 확인 때 다시 받는다
  const mk=async(title,size)=>{const blocks=[{kind:'paragraph',text:title+' 본문입니다.'}];const id=await page.evaluate(async({title,blocks})=>{const b=await addBook(title,'md',blocks);const sid=await shelfIdFor(b);audioRequests[b.id]={id:sid,title,requested:Date.now()};await saveAudioRequests();return {bookId:b.id,sid}},{title,blocks});
   const book=E.bookFromBlocks(title,blocks);const f=path.join(tmp,title+'.mp3');fss.writeFileSync(f,Buffer.alloc(size,9));
   E.writeSiteBundle(book,{mp3:f,marks:[[0,0]],duration:3,bytes:size,speed:1.5,profile:'small'},path.join(site,'books',id.sid),{partBytes:1000});
   P.upsertShelf(site,{id:id.sid,title,manifest:'books/'+id.sid+'/book.json',bytes:size,duration:3});return id};
  const huge=await mk('아주 큰 합본',2600);
  await page.evaluate(()=>{window.__ybAutoAudioMaxBytes=2048;audioPolling=false;return checkAudioRequests()});
  assert.equal(await page.evaluate(id=>state.audioIds.has(id),huge.bookId),false,'big audio is not downloaded on its own');
  const hugeBadge=page.locator('#bookGrid .book-card',{hasText:'아주 큰 합본'}).locator('.book-audio');
  await page.waitForFunction(()=>[...document.querySelectorAll('#bookGrid .book-audio')].some(el=>/현수 오디오 받기/.test(el.textContent)));
  assert.match(await hugeBadge.textContent(),/⬇ 현수 오디오 받기 · 1MB/);
  await hugeBadge.click();   // 카드의 받기 버튼
  await page.waitForFunction(id=>state.audioIds.has(id),huge.bookId,{timeout:10000});
  await page.waitForFunction(()=>[...document.querySelectorAll('#bookGrid .book-card')].some(c=>/아주 큰 합본/.test(c.textContent)&&/오디오 준비됨/.test(c.querySelector('.book-audio')?.textContent||'')),null,{timeout:5000});   // 카드 표시는 받기가 끝난 직후(finally)에 바뀐다
  await page.evaluate(()=>{delete window.__ybAutoAudioMaxBytes});
  assert.equal(await page.evaluate(()=>autoAudioMaxBytes()),0,'by default finished audio waits for a tap (card or get-all) so the percent can be watched');
  const big=await mk('큰 묶음 책',5000),small=await mk('작은 강의',1200);
  const hang=new RegExp('/yeobaek-audio/books/'+big.sid+'/audio\\.\\d+\\.mp3');
  const hangMatch=u=>hang.test(u.pathname);
  await page.route(hangMatch,()=>{});   // 큰 책 조각은 끝없이 기다리게(멈춘 받기)
  await page.evaluate(()=>{window.__ybAudioPartTimeoutMs=1500;audioPolling=false;return checkAudioRequests()});assert.match(await page.locator('#audioGetAllBtn').textContent(),/^⬇ 다 된 오디오 모두 받기 · 2권/);await page.locator('#audioGetAllBtn').click();await page.waitForFunction(()=>!audioPolling,null,{timeout:15000});   // 서재의 '모두 받기'
  const afterStall=await page.evaluate(({big,small})=>({small:state.audioIds.has(small.bookId),big:state.audioIds.has(big.bookId),bigPending:!!audioRequests[big.bookId],polling:audioPolling,badge:bookAudioBadge(big.bookId)?.text}),{big,small});
  assert.deepEqual(afterStall,{small:true,big:false,bigPending:true,polling:false,badge:'받기 차례 기다림 · 1MB'},'small book attaches first, the stalled big one is dropped and kept for later: '+JSON.stringify(afterStall));
  await page.unroute(hangMatch);
  await page.evaluate(id=>openBookActions(id),big.bookId);
  assert.deepEqual(await page.evaluate(()=>({text:$('#requestAudioBtn').textContent,disabled:$('#requestAudioBtn').disabled})),{text:'현수 오디오 받기',disabled:false});
  await page.locator('#requestAudioBtn').click();   // 책 관리에서 바로 받기
  await page.waitForFunction(id=>state.audioIds.has(id),big.bookId,{timeout:10000});
  await page.evaluate(()=>{delete window.__ybAudioPartTimeoutMs});
  // 4) 실패하면 카드에 '실패'를 보여 주고, 책 관리 버튼은 '다시 보내기'(같은 이름 파일을 sha와 함께 덮어씀)
  const failId=await page.evaluate(async()=>(await addBook('실패 시험','md',[{kind:'paragraph',text:'실패할 글입니다.'}])).id);
  await page.evaluate(async id=>{await requestHyunsuAudio(state.books.find(b=>b.id===id))},failId);
  const failName=puts[puts.length-1].id;failed.set(failName,'오디오를 만들지 못했습니다: 시험');
  await page.evaluate(()=>checkAudioRequests());
  await page.waitForFunction(()=>[...document.querySelectorAll('#bookGrid .book-audio')].some(el=>!el.hidden&&/실패/.test(el.textContent)));
  await page.evaluate(id=>openBookActions(id),failId);
  assert.equal(await page.locator('#requestAudioBtn').textContent(),'현수 오디오 다시 보내기');
  const resendFrom=puts.length;await page.locator('#requestAudioBtn').click();
  await page.waitForFunction(()=>Object.values(audioRequests).some(r=>r.title==='실패 시험'&&!r.error));
  assert.equal(puts.length,resendFrom+1);assert.equal(puts[puts.length-1].sha,'sha-'+failName,'resending updates the existing request file');
  // 5) 여러 권 선택 → 현수 오디오: 오디오 없는 책만 보낸다
  await page.evaluate(async()=>{for(const t of ['묶음 하나','묶음 둘'])await addBook(t,'md',[{kind:'paragraph',text:t+' 본문입니다.'}])});
  const before=puts.length;
  await page.locator('#selectModeBtn').click();await page.locator('#selectAll').check();
  await page.locator('#selectAudioBtn').click();
  await page.waitForFunction(n=>Object.keys(audioRequests).length>=3,null,{timeout:10000});
  await page.waitForFunction(()=>Object.values(audioRequests).filter(r=>/^묶음/.test(r.title)).length===2,null,{timeout:10000});
  assert.equal(puts.length-before,2,'only the two new books are sent: the one with audio and the one already being made are skipped');
  // 6) 자동 만들기를 켜면 새로 담는 책을 알아서 보낸다
  await page.evaluate(()=>openLayer('#settingsDrawer'));await page.locator('#autoAudioToggle').check();await page.evaluate(()=>closeLayers());
  const n0=puts.length;
  await page.evaluate(async()=>{await addBook('자동 시험','md',[{kind:'paragraph',text:'자동으로 보낼 글입니다.'}])});
  await page.waitForFunction(()=>Object.values(audioRequests).some(r=>r.title==='자동 시험'),null,{timeout:10000});
  assert.equal(puts.length,n0+1);
  // 7) 키가 만료되면 알려 준다
  keyOk=false;const res=await page.evaluate(async()=>{const b=await addBook('만료 시험','md',[{kind:'paragraph',text:'만료된 키.'}]);return requestHyunsuAudio(b)});
  assert.equal(res,false);
  // 8) 현수 오디오는 모두 원음 그대로: 리더를 열면 예전에 줄여 만든 현수 오디오만 -hq 이름으로 알아서 다시 보내고, 완성되면 같은 책에 조용히 바꿔 끼운다
  keyOk=true;
  const hqFrom=puts.length;
  await page.reload({waitUntil:'domcontentloaded'});await page.waitForFunction(()=>typeof state!=='undefined'&&state.db&&state.books.length);
  await page.waitForFunction(()=>Object.values(audioRequests).filter(r=>r.upgrade).length===4,null,{timeout:10000});
  const hqPuts=puts.slice(hqFrom);
  assert.equal(hqPuts.length,4,'only the four Hyunsu audio books are sent again');
  assert.ok(hqPuts.every(x=>/^b-[0-9a-f]{12}-hq$/.test(x.id)&&x.data.profile==='high'),'upgrade requests use their own -hq name and ask for the original quality: '+JSON.stringify(hqPuts.map(x=>[x.id,x.data.profile])));
  assert.equal(await page.locator('#upgradeAudioBtn').count(),0,'no upgrade button: it happens by itself');
  // 이 기기의 요청 기록이 사라져도(앱 다시 열기) 서버 inbox에 남은 -hq 요청을 보고 다시 잇는다(다시 보내지 않는다)
  await page.evaluate(async()=>{audioRequests={};await saveAudioRequests()});
  const adoptFrom=puts.length;
  await page.reload({waitUntil:'domcontentloaded'});await page.waitForFunction(()=>typeof state!=='undefined'&&state.db&&state.books.length);
  await page.waitForFunction(()=>Object.values(audioRequests).filter(r=>r.upgrade&&/-hq$/.test(r.id)).length===4,null,{timeout:10000});
  await page.waitForTimeout(500);assert.equal(puts.length,adoptFrom,'adopted requests are not sent again');
  // 지금 오디오는 그대로 두고(새 것이 오기 전까지 계속 듣는다), 카드에는 음질 이야기를 하지 않는다
  assert.equal(await page.evaluate(id=>state.audioIds.has(id),bookId),true);
  assert.equal(await badge('요청 시험').textContent(),'오디오 준비됨 · 바로 듣기');
  const hqId=sent.id+'-hq',hqBytes=Buffer.from(Array.from({length:3600},(_,i)=>(i*7+5)%251)),hqMp3=path.join(tmp,'hq.mp3');fss.writeFileSync(hqMp3,hqBytes);
  E.writeSiteBundle(expected,{mp3:hqMp3,marks:expected.blocks.map((b,i)=>[i,i*2]),duration:6,bytes:hqBytes.length,speed:1.5,profile:'high'},path.join(site,'books',hqId),{partBytes:1000});
  P.upsertShelf(site,{id:hqId,title:expected.title,manifest:'books/'+hqId+'/book.json',bytes:hqBytes.length,duration:6,speed:1.5,profile:'high',source:'iphone'});
  const trees0=gitTrees.length;
  // 서버에 다 만들어졌는데 아직 못 받았으면 카드가 받기 버튼으로 바뀐다(눌러서 바로 받는다)
  await page.evaluate(([id,n])=>{Object.assign(audioRequests[id],{ready:true,bytes:n});updateBookBadges()},[bookId,hqBytes.length]);
  assert.match(await badge('요청 시험').textContent(),/^⬇ 현수 오디오 받기 · 1MB$/);
  assert.equal(await badge('요청 시험').getAttribute('role'),'button');
  await page.evaluate(()=>{window.__ybAutoAudioMaxBytes=100});   // 크기와 상관없이 받는다
  await badge('요청 시험').click();
  await page.waitForFunction(id=>!audioRequests[id],bookId,{timeout:10000});
  const swapped=await page.evaluate(async id=>{const a=await readAudio(id);const parts=(await storeReq('meta','readonly',s=>s.getAllKeys())).filter(k=>String(k).startsWith('audio-part:'));return {books:state.books.length,size:a.blob.size,profile:a.profile,voice:a.aiVoice,left:Object.values(audioRequests).filter(r=>r.upgrade).length,parts:parts.length+(await orphanAudioGens()).length}},bookId);
  assert.deepEqual(swapped,{books:await page.evaluate(()=>state.books.length),size:hqBytes.length,profile:'high',voice:'Hyunsu',left:3,parts:0},'the original-quality audio (4 parts joined on the device) replaces the old one on the same book, staged parts are cleaned up');
  await page.evaluate(()=>{delete window.__ybAutoAudioMaxBytes});
  for(let i=0;i<50&&gitTrees.length===trees0;i++)await new Promise(r=>setTimeout(r,100));
  assert.ok(gitTrees.length>trees0&&gitTrees[gitTrees.length-1].tree.filter(t=>t.sha===null).every(t=>t.path.startsWith('books/'+hqId+'/')),'the downloaded -hq copy is removed from the server');
  assert.equal(await badge('요청 시험').textContent(),'오디오 준비됨 · 바로 듣기');
  await page.evaluate(()=>{window.__ybAutoAudioMaxBytes=1e9});   // 9)는 '받기를 누른 책'과 같은 받기 흐름을 알아서 받기로 켜서 본다
  // 9) 잠금 화면에서 책 오디오를 듣는 동안에는 화면이 꺼져도 확인하고 받는다(듣는 동안은 아이폰이 앱을 재우지 않는다).
  //    듣지 않으면 화면이 꺼진 동안 쉬고, 지금 듣는 책의 새 오디오는 듣는 중에 바꾸지 않는다(멈춘 뒤 받는다).
  await page.evaluate(async()=>{state.settings.autoAudio=false;await saveSettings()});
  const hide=on=>page.evaluate(on=>{if(on){Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'hidden'})}else{delete document.hidden;delete document.visibilityState}document.dispatchEvent(new Event('visibilitychange'))},on);
  const lBlocks=[{kind:'paragraph',text:'듣고 있는 책입니다.'}],lBook=E.bookFromBlocks('듣는 책',lBlocks);
  const listen=await page.evaluate(async blocks=>{   // 짧은 무음 WAV를 붙인 책(원음 아님) + 서버에 원음 다시 받기 요청
   const b=await addBook('듣는 책','md',blocks),rate=8000,n=rate*2,buf=new ArrayBuffer(44+n),v=new DataView(buf),w=(o,t)=>{for(let i=0;i<t.length;i++)v.setUint8(o+i,t.charCodeAt(i))};
   w(0,'RIFF');v.setUint32(4,36+n,true);w(8,'WAVE');w(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,rate,true);v.setUint32(28,rate,true);v.setUint16(32,1,true);v.setUint16(34,8,true);w(36,'data');v.setUint32(40,n,true);new Uint8Array(buf,44).fill(128);
   await storeReq('audio','readwrite',s=>s.put({id:b.id,blob:new Blob([buf],{type:'audio/wav'}),name:'듣는.wav',aiVoice:'Hyunsu',profile:'small'}));state.audioIds.add(b.id);
   const sid=await shelfIdFor(b);audioRequests[b.id]={id:sid+'-hq',title:'듣는 책',requested:Date.now(),upgrade:true};await saveAudioRequests();return {bookId:b.id,sid}},lBlocks);
  const lHq=listen.sid+'-hq',lMp3=path.join(tmp,'listen-hq.mp3'),lBytes=Buffer.from(Array.from({length:1500},(_,i)=>(i*13+1)%251));fss.writeFileSync(lMp3,lBytes);
  E.writeSiteBundle(lBook,{mp3:lMp3,marks:[[0,0]],duration:2,bytes:lBytes.length,speed:1.5,profile:'high'},path.join(site,'books',lHq),{partBytes:1000});
  P.upsertShelf(site,{id:lHq,title:'듣는 책',manifest:'books/'+lHq+'/book.json',bytes:lBytes.length,duration:2,speed:1.5,profile:'high',source:'iphone'});
  await page.evaluate(id=>openBook(id),listen.bookId);
  await page.waitForFunction(id=>hasAttachedAudio()&&state.audioBookId===id,listen.bookId,{timeout:10000});
  await page.evaluate(()=>{state.playing=true;audioPolling=false;window.__ybAudioPollMs=200});   // 재생 중(잠금 화면에서 듣는 중)
  await hide(true);
  const fresh=await mk('잠금 중 새 책',1200);   // 화면이 꺼진 뒤 완성된 책
  await page.evaluate(()=>scheduleAudioPoll());
  await page.waitForFunction(id=>state.audioIds.has(id),fresh.bookId,{timeout:10000});
  const heard=await page.evaluate(async id=>({pending:!!audioRequests[id],profile:(await storeReq('audio','readonly',s=>s.get(id))).profile,log:audioLogText()}),listen.bookId);
  assert.equal(heard.pending,true,'the book being heard keeps its request: it is not swapped while it plays');
  assert.equal(heard.profile,'small','the audio being heard is untouched');
  assert.match(heard.log,/화면 꺼진 채 오디오 받기: 「잠금 중 새 책」/,'background downloads are written to the playback log');
  await page.evaluate(()=>{state.playing=false});   // 화면이 꺼진 채 듣기를 멈춤 → 아이폰은 앱을 재우므로 쉰다
  const later=await mk('화면 꺼진 뒤 새 책',1100);
  await page.waitForTimeout(1200);
  assert.equal(await page.evaluate(id=>state.audioIds.has(id),later.bookId),false,'with the screen off and nothing playing, the reader does not download');
  await hide(false);   // 화면으로 돌아오면 바로 확인: 멈춘 책의 원음과 기다리던 새 책을 받는다
  await page.waitForFunction(({a,b})=>!audioRequests[a]&&state.audioIds.has(b),{a:listen.bookId,b:later.bookId},{timeout:10000});
  assert.equal(await page.evaluate(async id=>(await storeReq('audio','readonly',s=>s.get(id))).profile,listen.bookId),'high','after playback stops, the original-quality audio replaces the old one');
  // 받는 도중 화면이 꺼져도 듣는 중이면 멈추지 않고, 다시 켜도 처음부터 다시 받지 않는다
  for(let i=0;i<100&&P.readShelf(site).items.some(x=>x.id===lHq);i++)await new Promise(r=>setTimeout(r,100));   // 받은 -hq 사본 지우기가 끝난 뒤(가짜 서버는 목록을 통째로 덮어쓴다)
  await page.evaluate(()=>{delete window.__ybAudioPollMs;clearTimeout(audioPollTimer)});await page.waitForFunction(()=>!audioPolling);   // 빠른 확인을 멈춘다(늦추기 전에 먼저 받아 가지 않게)
  const slow=await mk('천천히 받는 책',4000);let slowHits=0;
  const slowMatch=u=>new RegExp('/yeobaek-audio/books/'+slow.sid+'/audio\\.\\d+\\.mp3').test(u.pathname);
  await page.route(slowMatch,async route=>{slowHits++;await new Promise(r=>setTimeout(r,700));await route.continue()});
  await page.evaluate(()=>{state.playing=true;audioPolling=false});
  // 목록(index.json)은 잠깐 옛것이 올 수 있다 → 받기가 시작될 때까지 확인을 다시 부른다(실제로는 1분마다 다시 확인)
  await page.waitForFunction(id=>{if(Number.isFinite(audioRequests[id]?.progress))return true;if(!audioPolling)checkAudioRequests();return false},slow.bookId,{timeout:15000,polling:300});
  await hide(true);
  assert.equal(await page.evaluate(()=>!!audioDownloadCtl&&!audioDownloadCtl.signal.aborted),true,'screen off while listening: the download goes on');
  await hide(false);
  assert.equal(await page.evaluate(()=>!!audioDownloadCtl&&!audioDownloadCtl.signal.aborted),true,'screen back on: the running download is not restarted');
  await page.waitForFunction(id=>state.audioIds.has(id),slow.bookId,{timeout:15000});
  assert.equal(slowHits,4,'each of the 4 parts is fetched once');
  await page.unroute(slowMatch);
  await page.evaluate(()=>{state.playing=false});
  await page.evaluate(()=>{delete window.__ybAutoAudioMaxBytes});
  // 11) 너무 긴 책(서버 한도)은 「제목 (1/n)」…「제목 (n/n)」 책으로 나눠 각각 보낸다: 강의 제목 앞에서 자르고, 원래 책은 휴지통, 예전 실패 요청은 서버에서 지우고, 읽던 자리는 그 자리가 든 조각으로 연다
  await page.evaluate(()=>{state.settings.autoAudio=false;window.__ybAudioMaxChars=1000});
  const lec=[];for(let k=0;k<6;k++){lec.push({kind:'heading',level:2,text:k+'강. 긴 강의'});for(let j=0;j<3;j++)lec.push({kind:'paragraph',text:(k+'강 '+j+'번째 문단입니다. ').repeat(8)})}
  const longBook=await page.evaluate(async blocks=>{const b=await addBook('아주 긴 합본','md',blocks);b.index=14;await dbPut(b);const sid=await shelfIdFor(b);audioRequests[b.id]={id:sid,title:b.title,requested:Date.now(),error:'글이 너무 깁니다'};await saveAudioRequests();return {id:b.id,sid,chars:bookCharacters(b)}},lec);
  inbox.set(longBook.sid,true);   // 예전에 보냈다가 실패한 요청 파일
  const p0=puts.length;
  await page.evaluate(async id=>{openBook(id);await requestHyunsuAudio(state.books.find(b=>b.id===id))},longBook.id);
  const split=await page.evaluate(id=>({orig:state.books.some(b=>b.id===id),open:state.book?.title,req:!!audioRequests[id],parts:state.books.filter(b=>/^아주 긴 합본 \(/.test(b.title)).sort((a,b)=>a.title.localeCompare(b.title)).map(b=>({title:b.title,chars:bookCharacters(b),first:b.blocks[0].kind,index:b.index,n:b.blocks.length}))}),longBook.id);
  assert.deepEqual(split.parts.map(p=>[p.title,p.first,p.n,p.index]),[['아주 긴 합본 (1/3)','heading',8,7],['아주 긴 합본 (2/3)','heading',8,6],['아주 긴 합본 (3/3)','heading',8,0]],'split before lecture headings, reading position moves to the part that holds it: '+JSON.stringify(split));
  assert.ok(split.parts.every(p=>p.chars<=1000));assert.equal(split.parts.reduce((s,p)=>s+p.chars,0),longBook.chars,'no text lost');
  assert.equal(split.orig,false);assert.equal(split.req,false);assert.equal(split.open,'아주 긴 합본 (2/3)','the open book is replaced by the part being read');
  assert.ok(await page.evaluate(async id=>!!(await storeReq('trash','readonly',s=>s.get(id))),longBook.id),'the original goes to the trash (can be restored)');
  const sentParts=puts.slice(p0);assert.deepEqual(sentParts.map(p=>p.data.title),['아주 긴 합본 (1/3)','아주 긴 합본 (2/3)','아주 긴 합본 (3/3)'],'each part is sent as its own request');
  for(const p of sentParts)assert.equal(p.id,P.bookId(E.bookFromBlocks(p.data.title,p.data.blocks).hash));
  await page.waitForFunction(()=>Object.values(audioRequests).filter(r=>/^아주 긴 합본 \(\d\/3\)$/.test(r.title)&&!r.error).length===3);
  for(let i=0;i<50&&!deletes.length;i++)await new Promise(r=>setTimeout(r,100));
  assert.deepEqual(deletes,[{id:longBook.sid,sha:'sha-'+longBook.sid}],'the old failed request file is removed from the server');
  await page.evaluate(()=>{delete window.__ybAudioMaxChars;backToLibrary()});
  // 12) 서버 진행률: build-status 가지의 status.json 을 읽어 카드에 '서버에서 만드는 중 37% · 약 2시간 10분 남음'. 기다리는 책은 '차례 기다림', 20분 넘게 안 바뀐 기록(끊긴 작업)은 믿지 않는다
  const prog=await page.evaluate(async()=>{const b=await addBook('진행률 시험','md',[{kind:'paragraph',text:'진행률을 볼 글입니다.'}]);const sid=await shelfIdFor(b);audioRequests[b.id]={id:sid,title:b.title,requested:Date.now()};await saveAudioRequests();return {bookId:b.id,sid}});
  const progBadge=()=>page.evaluate(id=>bookAudioBadge(id)?.text,prog.bookId),check=()=>page.evaluate(()=>{audioPolling=false;return checkAudioRequests()});
  buildStatus={format:'yeobaek-build-status',version:1,updated:Date.now(),current:{id:prog.sid,title:'진행률 시험',stage:'synth',done:37,total:100,etaSec:7800},queue:[]};
  await check();assert.equal(await progBadge(),'서버에서 만드는 중 37% · 약 2시간 10분 남음');
  await page.waitForFunction(()=>[...document.querySelectorAll('#bookGrid .book-audio')].some(el=>/서버에서 만드는 중 37%/.test(el.textContent)));
  buildStatus={...buildStatus,current:{id:prog.sid,stage:'join',done:100,total:100}};await check();assert.equal(await progBadge(),'서버에서 마무리 중');
  buildStatus={...buildStatus,current:null,queue:[{id:prog.sid,title:'진행률 시험',wait:'space'}]};
  await check();assert.equal(await progBadge(),'현수 오디오 차례 기다림 · 앞 책을 받으면 시작');
  buildStatus={...buildStatus,queue:[{id:prog.sid,title:'진행률 시험',wait:'space',ready:true}]};
  await check();assert.equal(await progBadge(),'현수 오디오 다 만들어 둠 · 앞 책을 받으면 바로 올라옴','a book built ahead while the server is full waits only for space');
  buildStatus={...buildStatus,updated:Date.now()-3600000,current:{id:prog.sid,stage:'synth',done:50,total:100},queue:[]};
  await check();assert.match(await progBadge(),/^현수 오디오 (만드는 중 · (약 \d+분 남음|곧 완성)|차례 기다림 · 약 \d+분 뒤 완성)\(어림\)$/,'a stale record (stopped run) is not trusted: the time left is guessed from the length');
  // 기다리는 책: 지금 책의 남은 시간 + 앞 책들을 서버가 낸 속도로 만든 시간 → '약 17분 뒤 완성'
  const now=Date.now();buildStatus={...buildStatus,updated:now,current:{id:'b-0123456789ab',title:'앞 책',chars:100000,stage:'synth',done:50,total:100,etaSec:600,started:now-3000000},queue:[{id:prog.sid,title:'진행률 시험',chars:35000,wait:'queue'}]};
  await page.evaluate(id=>{const b=state.books.find(x=>x.id===id);b.blocks=[{kind:'paragraph',text:'가'.repeat(35000)}]},prog.bookId);
  await check();assert.equal(await progBadge(),'현수 오디오 차례 기다림 · 약 17분 뒤 완성','speed comes from the server ETA: 50,000 chars in 600 s, then 35,000 chars');
  // 엉터리 남은 시간(이어 만들 때 예전 서버 코드가 미리 만든 문단까지 세서 1초에 300자 넘게 나옴)은 버리고 어림 속도로
  buildStatus={...buildStatus,updated:Date.now(),current:{...buildStatus.current,etaSec:60}};await check();assert.equal(await progBadge(),'현수 오디오 차례 기다림 · 약 24분 뒤 완성(어림)');
  // 음성 서버가 막아 실행이 멈춘 책: 실행이 끝난 뒤의 기록(current 없음)은 오래돼도 믿는다
  buildStatus={format:'yeobaek-build-status',version:1,updated:Date.now()-3*3600000,current:null,queue:[{id:prog.sid,title:'진행률 시험',chars:35000,wait:'retry'}]};
  await check();assert.equal(await progBadge(),'음성 서버가 잠시 막아 쉬는 중 · 만든 부분은 남아 있고 2시간 안에 이어 만듦');
  assert.equal(await page.evaluate(()=>{const n=Date.UTC(2026,10,24,14,30),t=nextBuildRun(n);return new Date(t).toISOString()}),'2026-11-24T16:23:00.000Z','next scheduled run: even UTC hour, minute 23');
  buildStatus=null;await page.evaluate(id=>{delete audioRequests[id];return saveAudioRequests()},prog.bookId);
  // 13) 설정 → '모든 책 발음 고친 곳만 바꾸기': 현수 오디오가 있는 책(다시 만드는 중인 것은 빼고)을 -fix로 보낸다(폰 오디오의 문단 시간표·받은 때 함께).
  //     서버가 끼워 넣을 수 없다고 하면({kind:'fix', full:true}) 통째로 다시 만들기(-hq)로 바뀌고, 다 되면 같은 책에 바꿔 끼운다. 읽던 문단은 그대로.
  //     (조각을 실제로 끼워 넣는 것은 reader-audio-fix.js)
  const rbExpect=await page.evaluate(async()=>{const recs=(await storeReq('audio','readonly',s=>s.getAll())).filter(a=>a.aiVoice==='Hyunsu');return recs.map(a=>state.books.find(x=>x.id===a.id)).filter(x=>x&&!(audioRequests[x.id]&&!audioRequests[x.id].error)).map(x=>x.id)});
  assert.ok(rbExpect.includes(bookId),'the book with Hyunsu audio is a target');
  await page.evaluate(async id=>{const x=state.books.find(y=>y.id===id);x.index=1;await dbPut(x)},bookId);   // 둘째 문단까지 읽음
  const rbFrom=puts.length;
  await page.evaluate(()=>{openLayer('#settingsDrawer');$('#audioBookSetting').scrollIntoView()});
  await page.locator('#rebuildAllAudioBtn').click();
  await page.waitForFunction(n=>Object.values(audioRequests).filter(r=>r.rebuild).length>=n,rbExpect.length,{timeout:10000});
  await page.evaluate(()=>closeLayers());
  const rbPuts=puts.slice(rbFrom);
  assert.equal(rbPuts.length,rbExpect.length,'every Hyunsu book that is not already being remade is sent');
  assert.ok(rbPuts.every(x=>/^b-[0-9a-f]{12}-fix$/.test(x.id)),'pronunciation fixes use the -fix name: '+rbPuts.map(x=>x.id));
  const fixPut=rbPuts.find(x=>x.id===sent.id+'-fix');assert.ok(fixPut);
  assert.equal(fixPut.data.fix,true);assert.ok(Array.isArray(fixPut.data.timeline)&&fixPut.data.timeline.every(Number.isInteger),'the phone sends its paragraph timeline');assert.ok(fixPut.data.audioAt>0,'and when it got the audio');
  await page.evaluate(()=>checkAudioRequests());
  assert.equal(await badge('요청 시험').textContent(),'오디오 준비됨 · 바로 듣기 · 새 발음 고치는 중','the card keeps the current audio and says it is being fixed');
  // 서버: 끼워 넣을 수 없음 → 통째로 다시 만들기로 바뀐다(서버가 -hq 요청을 넣었다)
  P.upsertShelf(site,{id:sent.id+'-fix',kind:'fix',full:true,reason:'시험',title:expected.title,source:'iphone',bytes:0});
  await page.evaluate(()=>{audioPolling=false;return checkAudioRequests()});
  assert.equal(await page.evaluate(id=>audioRequests[id].id,bookId),sent.id+'-hq','a fix the server cannot splice becomes a full remake');
  await page.evaluate(()=>checkAudioRequests());
  assert.match(await badge('요청 시험').textContent(),/^오디오 준비됨 · 바로 듣기 · 새 발음 /,'the card keeps the current audio and says it is being remade');
  // 받는 동안 어느 화면에서나 위쪽 띠에 책 이름·%·MB, 설정에는 다시 만들기 현황
  const dlBar=await page.evaluate(id=>{const r=audioRequests[id];r.progress=40;r.bytes=10*1048576;updateBookBadges();const t=$('#audioDlBar').hidden?'':$('#audioDlBar').textContent;delete r.progress;delete r.bytes;updateBookBadges();return {t,after:$('#audioDlBar').hidden,status:$('#rebuildAllStatus').textContent}},bookId);
  assert.match(dlBar.t,/^⬇ 새 발음 받는 중 · 「요청 시험」 40% · 4\/10MB · \d+\/\d+권 바꿈$/,'the download strip shows the book, percent and MB: '+dlBar.t);
  assert.equal(dlBar.after,true,'the strip hides when nothing is downloading');
  assert.match(dlBar.status,/^새 발음 다시 만들기 0\/\d+권 바꿈/,'settings show how many books were swapped: '+dlBar.status);
  const nbBytes=Buffer.from(Array.from({length:4200},(_,i)=>(i*13+1)%251)),nbMp3=path.join(tmp,'newpron.mp3');fss.writeFileSync(nbMp3,nbBytes);
  E.writeSiteBundle(expected,{mp3:nbMp3,marks:expected.blocks.map((x,i)=>[i,i*2]),duration:6,bytes:nbBytes.length,speed:1.5,profile:'high'},path.join(site,'books',sent.id+'-hq'),{partBytes:1000});
  P.upsertShelf(site,{id:sent.id+'-hq',title:expected.title,manifest:'books/'+sent.id+'-hq/book.json',bytes:nbBytes.length,duration:6,speed:1.5,profile:'high',source:'iphone'});
  const head13=gitHead;await page.evaluate(()=>{window.__ybAutoAudioMaxBytes=100;audioPolling=false;return checkAudioRequests({first:null})});
  await page.waitForFunction(async id=>audioSize(await storeReq('audio','readonly',s=>s.get(id)))===4200,bookId,{timeout:15000});
  await page.waitForFunction(id=>!audioRequests[id],bookId,{timeout:15000}).catch(()=>{});   // 붙인 뒤 예전 덩어리 정리까지 끝나야 요청이 지워진다
  for(let i=0;i<80&&gitHead===head13;i++)await new Promise(r=>setTimeout(r,100));   // 받은 -hq를 서버에서 지우는 기록까지 끝난 뒤
  const kept=await page.evaluate(id=>({index:state.books.find(x=>x.id===id).index,pending:!!audioRequests[id]}),bookId);
  assert.deepEqual(kept,{index:1,pending:false},'the new audio replaces the old one and the reading position stays');
  assert.match(await page.locator('#toast').textContent(),/새 발음으로 바꿨습니다/,'a toast says the book was swapped');
  await page.evaluate(()=>{delete window.__ybAutoAudioMaxBytes});
  // 10) 재생 기록은 GitHub 키가 있으면 오디오 저장소의 device-logs 가지(새로 만든 빈 가지)에 자동으로 올라간다(바뀐 것이 있을 때만)
  await page.evaluate(async()=>{window.__ybLogUpload=true;audioLog('기록 올리기 시험');await uploadAudioLog();await uploadAudioLog()});
  assert.equal(logPuts.length,1,'uploaded once (the second call has nothing new)');
  assert.match(logPuts[0].path,/^\/contents\/logs\/[a-z0-9]+\.txt$/);assert.equal(logPuts[0].branch,'device-logs');
  assert.match(Buffer.from(logPuts[0].content,'base64').toString('utf8'),/기록 올리기 시험/);
  assert.ok(logRefs.some(r=>r.ref==='refs/heads/device-logs'),'the log branch is created');
  assert.deepEqual(gitTrees[gitTrees.length-1].base_tree,undefined,'the log branch starts empty (no copy of the audio books)');
  assert.deepEqual(errors,[]);
  console.log('여백 현수 오디오 요청: 키 저장(설정·백업 제외) · 책 관리에서 요청 · 같은 해시 · 만드는 중 표시 · 완성되면 자동으로 붙음 · 받은 뒤 서버에서 지움(추천 글은 남김) · 큰 것은 카드 받기 버튼 · 작은 것부터·멈춘 받기 다시·책 관리에서 바로 받기 · 실패 표시와 다시 보내기 · 너무 긴 책은 (1/n)…으로 나눠 보내기 · 서버 진행률(%·남은 시간·기다리는 책의 완성 예상·기록 없을 때 어림·차례 기다림) · 모든 책 새 발음으로 다시 만들기(읽던 자리 그대로) · 여러 권 · 자동 만들기 · 만료된 키 · 원음으로 알아서 다시 받기(-hq 요청·다시 잇기·조각 이어 붙이기·바꿔 끼우기·서버에서 지움) · 잠금 화면에서 듣는 동안 받기(듣지 않으면 쉼·듣는 책은 멈춘 뒤 바꿈·받던 것 이어 감) PASS');
 }finally{if(browser)await browser.close();server.close();await fs.rm(tmp,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exit(1)});
