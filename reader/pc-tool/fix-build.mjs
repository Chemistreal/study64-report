// 여백 · '발음 고친 곳만 바꾸기' 요청(inbox/<id>-fix.json)을 오디오 저장소 Actions(fix.yml)에서 만든다. inbox-build.mjs --fix 가 부른다.
//
// 요청 = 보통 요청(문단 그대로) + {fix:true, spoken?:[[문단,지문]…], audioAt?:폰이 오디오를 받은 때(ms), timeline?:[문단 번호…], profile, speed}
// 1) 바뀐 문단 찾기: 폰 오디오에 문단 지문(spoken)이 있으면 그것과 비교. 없으면(예전 오디오) 그 오디오가 저장소에 올라간 때를
//    오디오 저장소 기록(books/<id>[-hq]/book.json)에서 찾고, 그 무렵 쓰였을 수 있는 발음 규칙 판들(study64-report 기록의 pronounce.py·pronounce.txt)로 계산한다.
// 2) edge_patch.py가 바뀐 문단만 현수 소리로 받아 조각(p001.mp3 …)과 fix.json을 만든다.
// 3) books/<id>-fix/ 에 올리고 목록(index.json)에 {kind:'fix'} 항목을 넣는다 → 폰이 받아 제 오디오에 끼워 넣고 서버에서 지운다.
//    끼워 넣을 수 없으면(문단이 달라짐 등) 같은 글로 전체 다시 만들기 요청(inbox/<id>-hq.json)을 넣고 목록에 {kind:'fix', full:true}를 남긴다.
import fs from 'node:fs';
import path from 'node:path';
import {spawn,execFileSync} from 'node:child_process';
import * as E from './engine.mjs';
import * as P from './publish.mjs';

const RULE_FILES=['reader/pc-tool/pronounce.py','reader/pc-tool/pronounce.txt'];
const RUN_WINDOW_MS=6*3600*1000;   // 한 번 실행이 길게는 몇 시간 — 그 사이에 바뀐 규칙도 후보로 둔다
const git=(cwd,args)=>{try{return execFileSync('git',['-C',cwd,...args],{encoding:'utf8',stdio:['ignore','pipe','ignore'],maxBuffer:64*1024*1024}).trim()}catch(e){return ''}};

// 발음 규칙 판들: [{sha, time}] 오래된 것부터 (study64-report 기록)
export function ruleVersions(repo=path.resolve(E.HERE,'..','..')){
 return git(repo,['log','--format=%H %ct','--',...RULE_FILES]).split('\n').filter(Boolean).map(l=>{const [sha,t]=l.split(' ');return {sha,time:Number(t)*1000}}).reverse();
}
// 그 오디오가 저장소에 올라간 때(ms). 못 찾으면 null.
export function uploadedAt(site,sid,before){
 const t=git(site,['log','-1','--format=%ct','--diff-filter=AM',...(before?['--before=@'+Math.floor(before/1000)]:[]),'--','books/'+sid+'/book.json','books/'+sid+'-hq/book.json']);
 return t?Number(t)*1000:null;
}
// 그 무렵 쓰였을 수 있는 판: 올라가기 RUN_WINDOW_MS 전에 쓰이던 판 + 그 사이에 바뀐 판. 올라간 때를 모르면 폰이 받은 때까지의 모든 판.
// 발음 사전이 생기기 전(첫 판보다 앞)이면 '바꾸지 않음'({sha:null})도 후보.
export function candidateVersions(versions,{uploaded,audioAt}){
 if(!versions.length)return [];
 const NONE={sha:null,time:0};
 if(uploaded){const from=uploaded-RUN_WINDOW_MS;const before=versions.filter(v=>v.time<=from),inside=versions.filter(v=>v.time>from&&v.time<=uploaded);return [before.length?before.at(-1):NONE,...inside]}
 return [NONE,...versions.filter(v=>!audioAt||v.time<=audioAt)];
}
function writeRules(repo,sha,dir){
 fs.mkdirSync(dir,{recursive:true});
 if(!sha){fs.writeFileSync(path.join(dir,'pronounce.py'),'def speakable(text):\n    return text\n');return dir}
 for(const f of RULE_FILES){const text=git(repo,['show',sha+':'+f]);fs.writeFileSync(path.join(dir,path.basename(f)),text+'\n')}
 return dir;
}

function runPatch(args,{onProgress=()=>{}}={}){
 return new Promise((resolve,reject)=>{
  const p=spawn(E.PYTHON,['-X','utf8',path.join(E.HERE,'edge_patch.py'),...args],{windowsHide:true,env:{...process.env,PYTHONUTF8:'1'}});
  let buf='',done=null,error=null,errText='';
  p.stdout.on('data',d=>{buf+=d;let i;while((i=buf.indexOf('\n'))>=0){const line=buf.slice(0,i).trim();buf=buf.slice(i+1);if(!line)continue;let m;try{m=JSON.parse(line)}catch(e){continue}
   if(m.type==='progress')onProgress(m);else if(m.type==='done')done=m;else if(m.type==='error')error=m.message}});
  p.stderr.on('data',d=>{errText=(errText+d).slice(-2000)});
  p.on('error',e=>reject(Error('음성 프로그램을 실행하지 못했습니다: '+e.message)));
  p.on('close',()=>done?resolve(done):reject(Error(error||('발음 고치기가 중간에 멈췄습니다. '+errText.trim().split('\n').slice(-2).join(' ')))));
 });
}

// t = {id:'b-…-fix', file, req}. push(message, mutate) = 원격 최신 위에 올리기. 끝나면 'done' | 'full' | 'failed'
export async function buildFix(t,{site,work,push,log=console.log,deployNow=async()=>{},jobs=6,repo}){
 const sid=t.id.replace(/-fix$/,''),req=t.req||{};
 const fail=async msg=>{log('실패',t.id,msg);await push('발음 고치기 실패: '+t.id,dir=>{const f=path.join(dir,'inbox',t.file);if(!fs.existsSync(f))return;let r={};try{r=JSON.parse(fs.readFileSync(f,'utf8'))}catch(e){}r.error=String(msg).slice(0,300);r.failed=Date.now();fs.writeFileSync(f,JSON.stringify(r))});return 'failed'};
 if(t.bad)return fail('요청 파일을 읽지 못했습니다.');
 let book;try{book=E.bookFromBlocks(req.title,req.blocks,req.type)}catch(e){return fail(e.message)}
 if(P.bookId(book.hash)!==sid)return fail('요청 이름과 글 내용이 맞지 않습니다.');
 const speed=Number(req.speed)>=.8&&Number(req.speed)<=2?Number(req.speed):E.DEFAULTS.speed;
 const profile=E.PROFILES[req.profile]?req.profile:E.DEFAULTS.profile,prof=E.PROFILES[profile];
 const dir=path.join(work,t.id);fs.rmSync(dir,{recursive:true,force:true});fs.mkdirSync(dir,{recursive:true});
 const segments=book.blocks.map((b,i)=>({block:i,text:b.text})).filter(s=>s.text.trim());
 fs.writeFileSync(path.join(dir,'segments.json'),JSON.stringify(segments));
 const args=['--segments',path.join(dir,'segments.json'),'--workdir',dir,'--out-dir',path.join(dir,'out'),'--rate',(p=>(p>=0?'+':'')+p+'%')(Math.round((speed-1)*100)),'--sample-rate',String(prof.rate),'--kbps',String(prof.kbps),'--concurrency',String(jobs)];
 if(Array.isArray(req.timeline)&&req.timeline.every(Number.isInteger)){fs.writeFileSync(path.join(dir,'timeline.json'),JSON.stringify(req.timeline));args.push('--timeline',path.join(dir,'timeline.json'))}
 if(Array.isArray(req.spoken)&&req.spoken.length){fs.writeFileSync(path.join(dir,'spoken.json'),JSON.stringify(req.spoken));args.push('--old-spoken',path.join(dir,'spoken.json'));log('발음 고치기',t.id,book.title,'· 폰 오디오의 문단 지문과 비교')}
 else{
  repo=repo||process.env.YEOBAEK_RULES_REPO||path.resolve(E.HERE,'..','..');   // 시험은 YEOBAEK_RULES_REPO로 가짜 규칙 기록을 쓴다
  const versions=ruleVersions(repo),uploaded=uploadedAt(site,sid,Number(req.audioAt)||null),cands=candidateVersions(versions,{uploaded,audioAt:Number(req.audioAt)||null});
  log('발음 고치기',t.id,book.title,'· 오디오 올린 때',uploaded?new Date(uploaded).toISOString():'모름','· 비교할 규칙',cands.map(v=>v.sha?v.sha.slice(0,7):'사전 없음').join(',')||'없음');
  if(cands.length)args.push('--old-rules',...cands.map((v,k)=>writeRules(repo,v.sha,path.join(dir,'rules',String(k)))));
 }
 let r;try{r=await runPatch(args,{onProgress:m=>log(' ',m.stage,m.done+'/'+m.total)})}catch(e){return fail('발음을 고치지 못했습니다: '+e.message)}
 const entry={id:t.id,kind:'fix',title:book.title,source:'iphone',published:Date.now()};
 if(r.full){
  log('끼워 넣을 수 없어 전체 다시 만들기로 바꿈',t.id,r.reason);
  const {fix,spoken,audioAt,timeline,...rest}=req;
  await push('발음 고치기 → 전체 다시 만들기: '+t.id,d=>{fs.mkdirSync(path.join(d,'inbox'),{recursive:true});fs.writeFileSync(path.join(d,'inbox',sid+'-hq.json'),JSON.stringify({...rest,id:sid+'-hq',requested:Date.now()}));fs.rmSync(path.join(d,'inbox',t.file),{force:true});P.upsertShelf(d,{...entry,full:true,reason:String(r.reason||'').slice(0,200),bytes:0})});
  await deployNow(t.id);fs.rmSync(dir,{recursive:true,force:true});return 'full';
 }
 const out=path.join(dir,'out');
 await push('발음 고치기: '+book.title.slice(0,60)+' · '+r.changed+'곳',d=>{P.mirrorDir(out,path.join(d,'books',t.id));P.upsertShelf(d,{...entry,manifest:'books/'+t.id+'/fix.json',changed:r.changed,bytes:r.bytes||0});fs.rmSync(path.join(d,'inbox',t.file),{force:true})});
 log('완료',t.id,'바뀐 문단',r.changed+'/'+r.total,'· 조각',r.patches,'개',((r.bytes||0)/1024).toFixed(0)+'KB');
 await deployNow(t.id);fs.rmSync(dir,{recursive:true,force:true});return 'done';
}
