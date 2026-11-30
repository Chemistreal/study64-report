// 여백 · 지난 오디오 책 목록(archive.json) 만들기.
//
//   node archive-list.mjs --site <오디오 저장소 git 사본(기록 전체)> [--push]
//
// 폰에서 요청해 만든 오디오는 폰이 받은 뒤 서버(사이트)에서 지운다. 파일은 git 기록에 남아 있으므로,
// 목록(index.json) 기록에 한 번이라도 있었고 지금은 없는 책마다 '파일이 마지막으로 있던 기록(commit)'을 찾아 archive.json에 적는다.
// 리더의 '지난 오디오 책 모두 다시 받기'가 raw.githubusercontent.com/<저장소>/<commit>/books/<id>/… 에서 바로 받는다(사이트 1GB 한도와 무관).
// PC 작업실 올리기는 기록을 새로 덮어쓰므로(squash), 그 기록이 지워지지 않게 책마다 태그(archive-<id>-<commit 7자>)를 단다.
// 앞으로 폰이 지우는 책은 리더(deleteServerBook)가 같은 방식으로 archive.json과 태그를 남긴다. 이 도구는 그 전 기록을 채운다.
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';

const args=process.argv.slice(2),opt=k=>{const i=args.indexOf(k);return i>=0?args[i+1]:null};
const site=opt('--site'),push=args.includes('--push');
if(!site){console.error('사용법: node archive-list.mjs --site <오디오 저장소 git 사본> [--push]');process.exit(2)}
const git=(...a)=>execFileSync('git',['-C',site,...a],{encoding:'utf8',maxBuffer:256*1024*1024}).trim();
const tryGit=(...a)=>{try{return git(...a)}catch(e){return ''}};

export function collect(){
 const current=new Set((()=>{try{return JSON.parse(fs.readFileSync(path.join(site,'index.json'),'utf8')).items.map(x=>x.id)}catch(e){return []}})());
 const seen=new Map();
 for(const c of git('log','--format=%H','--','index.json').split('\n').filter(Boolean)){
  let shelf;try{shelf=JSON.parse(git('show',c+':index.json'))}catch(e){continue}
  for(const it of shelf.items||[])if(it?.id&&!seen.has(it.id))seen.set(it.id,it);   // 가장 최근 모습
 }
 const out=[];
 for(const [id,it] of seen){
  if(current.has(id)||!/^b-[0-9a-f]{12}(-hq|-fix)?$/.test(id)||typeof it.manifest!=='string')continue;
  const commit=tryGit('log','-1','--format=%H','--diff-filter=AM','--',it.manifest);
  if(!commit)continue;
  let files;try{const m=JSON.parse(git('show',commit+':'+it.manifest));files=it.kind==='fix'?(m.patches||[]).map(p=>p.file):(m.items||[]).flatMap(x=>x?.audio?.parts||[])}catch(e){continue}
  const dir=path.posix.dirname(it.manifest),have=new Set(tryGit('ls-tree','--name-only',commit,dir+'/').split('\n'));
  if(!files.every(f=>have.has(dir+'/'+f))){console.warn('파일이 다 있지 않아 뺌',id,commit.slice(0,7));continue}
  out.push({...it,commit});
 }
 return out.sort((a,b)=>(b.published||0)-(a.published||0));
}

const items=collect();
const file=path.join(site,'archive.json');
let archive={format:'yeobaek-audio-archive',version:1,items:[]};
try{const j=JSON.parse(fs.readFileSync(file,'utf8'));if(Array.isArray(j.items))archive=j}catch(e){}
const key=x=>x.id+'@'+x.commit;
const have=new Set(archive.items.map(key));
for(const it of items)if(!have.has(key(it)))archive.items.push(it);
archive.items.sort((a,b)=>(b.published||0)-(a.published||0));archive.updated=Date.now();
for(const it of items)console.log(it.id.padEnd(20),it.commit.slice(0,7),String(Math.round((it.bytes||0)/1048576)).padStart(5)+'MB',it.title);
console.log('지난 책',items.length,'개 ·',(items.filter(x=>x.kind!=='fix').reduce((n,x)=>n+(x.bytes||0),0)/1073741824).toFixed(2)+'GB(고친 조각 제외)');
if(push){
 fs.writeFileSync(file,JSON.stringify(archive,null,1));
 for(const it of archive.items){const tag='archive-'+it.id+'-'+it.commit.slice(0,7);if(!tryGit('rev-parse','-q','--verify','refs/tags/'+tag))git('tag',tag,it.commit)}
 git('add','archive.json');
 if(tryGit('diff','--cached','--name-only'))git('-c','user.name=yeobaek-studio','-c','user.email=yeobaek-studio@users.noreply.github.com','commit','-q','-m','지난 오디오 책 목록(archive.json)');
 git('push','-q','origin','HEAD:main');git('push','-q','origin','--tags');
 console.log('올림: archive.json · 태그',archive.items.length,'개');
}
