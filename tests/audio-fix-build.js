'use strict';
// '발음 고친 곳만 바꾸기'(서버 쪽): inbox/<id>-fix.json → 바뀐 문단만 만들어 books/<id>-fix/ 에 올린다(inbox-build.mjs --fix, fix-build.mjs, edge_patch.py).
// 음성 서버 대신 가짜 소리(YEOBAEK_FAKE_TTS=1), 원격 대신 로컬 git 저장소, 발음 규칙 기록 대신 가짜 기록(YEOBAEK_RULES_REPO)으로 본다.
// - 폰 오디오에 문단 지문이 없으면: 오디오가 올라간 때 쓰이던 규칙과 지금 규칙으로 계산해 달라진 문단만 만든다.
// - 지문이 있으면 그것과 비교한다(같으면 조각 0개).
// - 폰 문단 시간표가 지금 글과 다르면 전체 다시 만들기 요청(-hq)으로 바꾼다.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const {pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'..');
const PY=process.env.YEOBAEK_PYTHON||(process.platform==='win32'?'D:/yeobaek-studio/tts-env/Scripts/python.exe':'python3');
const git=(cwd,args,env={})=>execFileSync('git',args,{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe'],env:{...process.env,...env}}).trim();
const who=['-c','user.name=test','-c','user.email=test@example.com'];
const at=ms=>{const d=new Date(ms).toISOString();return {GIT_AUTHOR_DATE:d,GIT_COMMITTER_DATE:d}};
(async()=>{
 const E=await import(pathToFileURL(path.join(root,'reader/pc-tool/engine.mjs')).href);
 const P=await import(pathToFileURL(path.join(root,'reader/pc-tool/publish.mjs')).href);
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'yb-fix-'));
 try{
  const H=3600e3,T0=Date.UTC(2026,10,1),T1=T0+24*H,T2=T1+24*H;
  // 발음 규칙 기록: T0에는 사전에 '첫인상'이 없었고, T2에 지금 사전(첫인상 = 처딘상)이 되었다. 지금 규칙은 엔진 폴더의 것이다.
  const rules=path.join(tmp,'rules');fs.mkdirSync(path.join(rules,'reader/pc-tool'),{recursive:true});git(rules,['init','-q','-b','main']);
  fs.copyFileSync(path.join(root,'reader/pc-tool/pronounce.py'),path.join(rules,'reader/pc-tool/pronounce.py'));
  const dict=fs.readFileSync(path.join(root,'reader/pc-tool/pronounce.txt'),'utf8');assert.match(dict,/^첫인상 = 처딘상/m);
  fs.writeFileSync(path.join(rules,'reader/pc-tool/pronounce.txt'),dict.split('\n').filter(l=>!l.includes('첫인상')).join('\n'));git(rules,['add','-A']);git(rules,[...who,'commit','-q','-m','v1'],at(T0));
  fs.writeFileSync(path.join(rules,'reader/pc-tool/pronounce.txt'),dict);git(rules,['add','-A']);git(rules,[...who,'commit','-q','-m','v2'],at(T2));
  // 책: 6문단 중 '첫인상'이 든 2문단(1, 4)만 바뀐다
  const blocks=['제목','첫인상이 좋았습니다.','둘째 문장입니다.','셋째 문장입니다.','넷째도 첫인상 이야기.','마지막 문장입니다.'].map((text,i)=>({kind:i?'paragraph':'heading',text,...(i?{}:{level:1})}));
  const book=E.bookFromBlocks('고칠 책',blocks),sid=P.bookId(book.hash);
  // 오디오 저장소: T1에 책 오디오(-hq)를 올렸다
  const remote=path.join(tmp,'remote.git');fs.mkdirSync(remote);git(remote,['init','-q','--bare','-b','main']);
  const seed=path.join(tmp,'seed');git(tmp,['clone','-q',remote,seed]);
  fs.mkdirSync(path.join(seed,'books',sid+'-hq'),{recursive:true});fs.writeFileSync(path.join(seed,'books',sid+'-hq','book.json'),'{}');fs.writeFileSync(path.join(seed,'index.json'),JSON.stringify({format:'yeobaek-audio-shelf',version:1,items:[]}));
  git(seed,['add','-A']);git(seed,[...who,'commit','-q','-m','audio'],at(T1));git(seed,['push','-q','origin','HEAD:main']);
  const request=extra=>{fs.mkdirSync(path.join(seed,'inbox'),{recursive:true});fs.writeFileSync(path.join(seed,'inbox',sid+'-fix.json'),JSON.stringify({format:'yeobaek-audio-request',version:1,id:sid+'-fix',fix:true,title:book.title,type:'md',blocks,requested:Date.now(),speed:1.5,profile:'high',audioAt:T1+H,timeline:[0,1,2,3,4,5],...extra}));
   git(seed,['add','-A']);git(seed,[...who,'commit','-q','-m','fix request']);git(seed,['push','-q','origin','HEAD:main'])};
  const run=()=>{const site=path.join(tmp,'site-'+Math.random().toString(36).slice(2));git(tmp,['clone','-q',remote,site]);git(site,['config','user.name','bot']);git(site,['config','user.email','bot@example.com']);
   return execFileSync(process.execPath,[path.join(root,'reader/pc-tool/inbox-build.mjs'),'--site',site,'--fix','--jobs','4'],{encoding:'utf8',env:{...process.env,YEOBAEK_FAKE_TTS:'1',YEOBAEK_PYTHON:PY,YEOBAEK_RULES_REPO:rules,RUNNER_TEMP:path.join(tmp,'runner'),YEOBAEK_STUDIO_DIR:path.join(tmp,'studio'),GITHUB_TOKEN:''}})};
  const view=()=>{git(seed,['pull','-q','--rebase','origin','main']);return seed};
  // 1) 지문 없는 예전 오디오 → 올린 때(T1) 규칙(v1)과 지금(v2) 비교 → 문단 1·4만
  request({});let log=run();
  let v=view(),fix=JSON.parse(fs.readFileSync(path.join(v,'books',sid+'-fix','fix.json'),'utf8'));
  assert.equal(fix.format,'yeobaek-audio-fix');assert.equal(fix.changed,2,log);
  assert.deepEqual(fix.patches.map(p=>p.blocks),[[1],[4]]);
  for(const p of fix.patches){const b=fs.readFileSync(path.join(v,'books',sid+'-fix',p.file));assert.equal(b.length%144,0,'CBR 24kHz/48kbps frames');assert.equal(b[0],0xff);assert.equal(p.marks[0][1],0.03)}
  assert.equal(fix.spoken.length,6);assert.deepEqual([fix.rate,fix.kbps,fix.frame,fix.delay],[24000,48,576,1105]);
  let item=P.readShelf(v).items.find(x=>x.id===sid+'-fix');assert.equal(item.kind,'fix');assert.equal(item.source,'iphone');assert.equal(item.manifest,'books/'+sid+'-fix/fix.json');assert.equal(item.changed,2);
  assert.ok(!fs.existsSync(path.join(v,'inbox',sid+'-fix.json')),'finished fix request leaves the inbox');
  // 2) 폰 지문이 지금과 같으면 바꿀 문단이 없다
  request({spoken:fix.spoken});run();v=view();fix=JSON.parse(fs.readFileSync(path.join(v,'books',sid+'-fix','fix.json'),'utf8'));
  assert.equal(fix.changed,0);assert.deepEqual(fix.patches,[]);
  // 3) 폰 시간표가 지금 글과 다르면 전체 다시 만들기 요청으로 바꾼다
  request({timeline:[0,1,2,3,4]});run();v=view();
  item=P.readShelf(v).items.find(x=>x.id===sid+'-fix');assert.equal(item.full,true);
  const hq=JSON.parse(fs.readFileSync(path.join(v,'inbox',sid+'-hq.json'),'utf8'));assert.equal(hq.id,sid+'-hq');assert.equal(hq.fix,undefined);assert.equal(hq.blocks.length,6);
  assert.ok(!fs.existsSync(path.join(v,'inbox',sid+'-fix.json')));
  // 4) 보통 실행(--fix 없음)은 -fix 요청을 건너뛴다
  const B=fs.readFileSync(path.join(root,'reader/pc-tool/inbox-build.mjs'),'utf8');assert.match(B,/-fix\\\.json\$\/\.test\(f\)!==fixMode/);
  console.log('발음 고친 곳만 바꾸기(서버): 올린 때 규칙과 비교해 바뀐 문단만 · 폰 지문 비교 · 시간표 다르면 전체 다시 만들기 · CBR 조각 PASS');
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
})().catch(e=>{console.error(e?.stdout||'',e);process.exit(1)});
