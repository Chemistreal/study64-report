#!/usr/bin/env python3
"""여백 · 발음 사전을 고친 뒤 '바뀐 문단만' 현수 소리로 다시 만들어, 폰에 있는 오디오에 끼워 넣을 조각을 만든다.

  python edge_patch.py --segments segments.json --workdir 작업폴더 --out-dir 조각폴더
                       [--old-spoken spoken.json | --old-rules 폴더 ...] [--timeline 폰문단.json]
                       [--rate +50%] [--sample-rate 24000] [--kbps 48] [--concurrency 4]

- 바뀐 문단 찾기: 폰 오디오에 문단 지문(spoken, edge_book.py가 남김)이 있으면 그것과 비교한다.
  없으면(예전 오디오) 그 오디오를 만들 때 쓰였을 수 있는 발음 규칙들(--old-rules: pronounce.py·pronounce.txt가 든 폴더)로
  문단마다 '현수에게 보냈던 글'을 다시 계산해, 지금 규칙과 하나라도 다르면 바뀐 문단으로 본다.
- 바뀐 문단만 Edge 음성으로 받아, 붙어 있는 문단끼리 묶어 MP3 조각(p001.mp3 …)으로 만든다.
  조각은 책 오디오와 같은 표본율·비트레이트(CBR)라 폰이 프레임 단위로 잘라 끼운다(리더 applyAudioFix).
  조각 = 앞 쉼(LEAD) + 문단 + 쉼(GAP) + 문단 … + 뒤 쉼(TAIL).
- 문단 수나 순서가 달라지면(소리 없는 문단이 생기는 등) 끼워 넣을 수 없다 → {"full": true}: 책 전체를 다시 만든다.
- 결과: 조각폴더/fix.json (리더가 읽는 목록) + 표준 출력 JSON 한 줄씩(progress / done / error).
"""
import argparse, asyncio, importlib.util, json, os, subprocess, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import edge_book
from edge_book import say, clean, letters, spoken_hash, ffmpeg_exe, decode, fetch_all
from pronounce import speakable

LEAD, TAIL, GAP = 0.03, 0.06, 0.12
DELAY = 1105              # libmp3lame 인코더 지연(표본): 576 + 529. 책 오디오와 조각이 같아서 서로 지워진다(리더가 자를 자리를 셀 때만 쓴다).
CUT_BEFORE, CUT_AFTER = 0.03, 0.01   # 폰이 자르는 자리: 바뀐 문단 시작 30ms 앞, 끝난 뒤 10ms(문단 사이 쉼 0.12초 안)


def load_rules(folder, n):
    """폴더의 pronounce.py(+ 같은 폴더의 pronounce.txt)를 따로 불러 그 판의 speakable을 돌려준다."""
    spec = importlib.util.spec_from_file_location(f'pronounce_old_{n}', os.path.join(folder, 'pronounce.py'))
    mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
    return mod.speakable


def spoken_list(segs, fn):
    out = []
    for s in segs:
        c = clean(fn(s['text']))
        if letters(c): out.append((s['block'], spoken_hash(c), c))
    return out


def fake_synth():
    """시험용(YEOBAEK_FAKE_TTS=1): 글 길이만큼의 짧은 소리를 ffmpeg로 만든다(음성 서버 없이)."""
    ff = ffmpeg_exe()
    async def synth_one(text, voice, rate):
        sec = max(0.4, min(3.0, len(text) / 40))
        freq = 200 + (int(spoken_hash(text), 16) % 600)
        r = subprocess.run([ff, '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', f'sine=frequency={freq}:duration={sec}:sample_rate=24000',
                            '-c:a', 'libmp3lame', '-b:a', '48k', '-f', 'mp3', '-'], capture_output=True)
        return r.stdout, text
    return synth_one


def encode(pcm, out, rate, kbps):
    ff = ffmpeg_exe()
    r = subprocess.run([ff, '-hide_banner', '-loglevel', 'error', '-y', '-f', 's16le', '-ar', str(rate), '-ac', '1', '-i', 'pipe:0',
                        '-c:a', 'libmp3lame', '-b:a', f'{kbps}k', '-ar', str(rate), '-ac', '1', '-write_xing', '0', '-id3v2_version', '0', '-f', 'mp3', out],
                       input=pcm, capture_output=True)
    if r.returncode != 0: raise RuntimeError('조각을 MP3로 만들지 못했습니다: ' + r.stderr.decode('utf-8', 'replace')[-200:])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--segments', required=True); ap.add_argument('--workdir', required=True); ap.add_argument('--out-dir', required=True)
    ap.add_argument('--old-spoken'); ap.add_argument('--old-rules', nargs='*', default=[]); ap.add_argument('--timeline')
    ap.add_argument('--voice', default='ko-KR-HyunsuMultilingualNeural'); ap.add_argument('--rate', default='+50%')
    ap.add_argument('--sample-rate', type=int, default=24000); ap.add_argument('--kbps', type=int, default=48)
    ap.add_argument('--concurrency', type=int, default=4)
    args = ap.parse_args()
    if os.environ.get('YEOBAEK_FAKE_TTS') == '1': edge_book.synth_one = fake_synth()
    segs = json.load(open(args.segments, encoding='utf-8'))
    now = spoken_list(segs, speakable)
    if not now: raise SystemExit(say(type='error', message='읽을 글이 없습니다.'))
    blocks = [b for b, _, _ in now]
    # 예전 지문: 폰이 가진 것(정확) 또는 예전 규칙들로 다시 계산한 것(그 가운데 하나라도 다르면 바뀐 문단)
    olds = []
    if args.old_spoken:
        olds.append([tuple(x) for x in json.load(open(args.old_spoken, encoding='utf-8'))])
    for n, folder in enumerate(args.old_rules):
        olds.append([(b, h) for b, h, _ in spoken_list(segs, load_rules(folder, n))])
    full = None
    if args.timeline and json.load(open(args.timeline, encoding='utf-8')) != blocks: full = '폰 오디오의 문단 시간표가 지금 글과 맞지 않습니다.'
    if not olds: full = full or '예전 발음 규칙을 알 수 없습니다.'
    for old in olds:
        if [b for b, _ in old] != blocks: full = full or '소리 나는 문단이 달라져 끼워 넣을 수 없습니다.'
    if full: say(type='done', full=True, reason=full); return
    changed = [i for i, (b, h, _) in enumerate(now) if any(old[i][1] != h for old in olds)]
    os.makedirs(args.out_dir, exist_ok=True)
    fix = {'format': 'yeobaek-audio-fix', 'version': 1, 'created': int(time.time() * 1000), 'rate': args.sample_rate, 'kbps': args.kbps,
           'frame': 576, 'delay': DELAY, 'cutBefore': CUT_BEFORE, 'cutAfter': CUT_AFTER, 'gap': GAP,
           'spoken': [[b, h] for b, h, _ in now], 'changed': len(changed), 'patches': []}
    if changed:
        todo = [{'block': now[i][0], 'text': '', 'clean': now[i][2]} for i in changed]
        seg_dir = os.path.join(args.workdir, 'fix-seg'); os.makedirs(seg_dir, exist_ok=True)
        try:
            asyncio.run(fetch_all(todo, args, seg_dir))
        except Exception as e:
            say(type='error', message=str(e)); sys.exit(1)
        ff, rate = ffmpeg_exe(), args.sample_rate
        pcm = {changed[k]: decode(ff, os.path.join(seg_dir, f'{k:05d}.mp3'), rate) for k in range(len(changed))}
        runs, cur = [], [changed[0]]
        for i in changed[1:]:
            if i == cur[-1] + 1: cur.append(i)
            else: runs.append(cur); cur = [i]
        runs.append(cur)
        silence = lambda sec: b'\0\0' * int(rate * sec)
        for n, run in enumerate(runs, 1):
            data, marks, samples = bytearray(silence(LEAD)), [], int(rate * LEAD)
            for k, i in enumerate(run):
                if k: data += silence(GAP); samples += int(rate * GAP)
                marks.append([now[i][0], round(samples / rate, 4)])
                data += pcm[i]; samples += len(pcm[i]) // 2
            data += silence(TAIL)
            name = f'p{n:03d}.mp3'; path = os.path.join(args.out_dir, name)
            encode(bytes(data), path, rate, args.kbps)
            fix['patches'].append({'file': name, 'blocks': [now[i][0] for i in run], 'marks': marks, 'bytes': os.path.getsize(path)})
    with open(os.path.join(args.out_dir, 'fix.json'), 'w', encoding='utf-8') as f: json.dump(fix, f, ensure_ascii=False)
    say(type='done', full=False, changed=len(changed), total=len(now), bytes=sum(p['bytes'] for p in fix['patches']), patches=len(fix['patches']))


if __name__ == '__main__':
    main()
