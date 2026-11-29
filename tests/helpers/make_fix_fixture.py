"""reader-audio-fix.js 도우미: 가짜 소리(문단 글마다 다른 높이의 삐 소리)로 '예전 발음' 책 오디오(main.mp3)를 만들고,
edge_patch.py로 '지금 발음'에서 바뀐 문단 조각(fix.json + p001.mp3 …)을 만든다. 시험이 리더에서 끼워 넣은 뒤 소리를 디코딩해 확인한다.

  python make_fix_fixture.py <pc-tool 폴더> <출력 폴더> <조각 폴더> <old.json> <new.json>
"""
import asyncio, json, os, subprocess, sys
pc, out, fixdir, old_path, new_path = sys.argv[1:6]
sys.path.insert(0, pc)
os.environ['YEOBAEK_FAKE_TTS'] = '1'
import edge_book, edge_patch
from edge_book import clean, spoken_hash
from pronounce import speakable
edge_book.synth_one = edge_patch.fake_synth()
old, new = json.load(open(old_path, encoding='utf-8')), json.load(open(new_path, encoding='utf-8'))
class A: voice = 'x'; rate = '+50%'; concurrency = 4; sample_rate = 24000; kbps = 48; gap = 0.12; out = os.path.join(out, 'main.mp3')
segs = [{'block': i, 'text': t, 'clean': clean(speakable(t))} for i, t in enumerate(old)]
seg_dir = os.path.join(out, 'main-seg'); os.makedirs(seg_dir, exist_ok=True)
asyncio.run(edge_book.fetch_all(segs, A, seg_dir))
marks, duration = edge_book.assemble(segs, A, seg_dir)
json.dump([[s['block'], spoken_hash(s['clean'])] for s in segs], open(os.path.join(out, 'spoken.json'), 'w'))
json.dump([{'block': i, 'text': t} for i, t in enumerate(new)], open(os.path.join(out, 'segments.json'), 'w', encoding='utf-8'), ensure_ascii=False)
json.dump([b for b, _ in marks], open(os.path.join(out, 'timeline.json'), 'w'))
r = subprocess.run([sys.executable, '-X', 'utf8', os.path.join(pc, 'edge_patch.py'), '--segments', os.path.join(out, 'segments.json'), '--workdir', os.path.join(out, 'w'),
                    '--out-dir', fixdir, '--old-spoken', os.path.join(out, 'spoken.json'), '--timeline', os.path.join(out, 'timeline.json'),
                    '--sample-rate', '24000', '--kbps', '48'], capture_output=True, text=True, env={**os.environ, 'PYTHONUTF8': '1'})
if r.returncode: sys.exit(r.stdout + r.stderr)
tone = lambda t: (200 + int(spoken_hash(clean(speakable(t))), 16) % 600, max(0.4, min(3.0, len(clean(speakable(t))) / 40)))
json.dump({'marks': marks, 'duration': duration, 'old': [tone(t) for t in old], 'new': [tone(t) for t in new]}, open(os.path.join(out, 'meta.json'), 'w'))
print(r.stdout.strip().splitlines()[-1])
