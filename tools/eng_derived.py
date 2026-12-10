#!/usr/bin/env python3
"""`english.html` 이 **eng2p/app 조각에서 그대로 나온 것인지** 본다 — 읽기만 한다.

README 와 exam 의 `docs/앱별-전수조사.md` 는 «eng2p 조각을 붙이는 코드도, 붙인
결과물도 이 저장소에 없다» 고 적고 있었다(2026-12-10 점검 english-6). 실제로는
`eng2p/scripts/derive_app.py` 가 `app/order.txt` 차례로 조각을 붙여 english.html 을
만들고, 다시 붙이면 **바이트까지 같다.** 그러니 english.html 은 손으로도, 뿌리의
고치는 자(input_labels · font_block · noindex · print_ink)로도 고치면 안 된다 —
고친 것이 다음 파생 때 말없이 되돌아간다.

eng2p 에도 `check_derived.py` 가 있지만 그것은 **다시 뽑아 쓰면서** 견준다(실패로
내면서 고쳐 놓는다). CI 에서 파일을 고치는 검사는 쓸 수 없어, 여기서는 메모리에서
붙여 견주기만 한다.

    python3 tools/eng_derived.py           # 같은가
    python3 tools/eng_derived.py --check   # 다르면 빨간불 (CI)

다르면: 조각(eng2p/app/…)을 고친 뒤 `python3 eng2p/scripts/derive_app.py` 를 돌린다.
english.html 을 직접 고쳤다면 그 고침을 조각으로 옮긴다.
"""
import importlib.util
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DERIVER = os.path.join(ROOT, 'eng2p', 'scripts', 'derive_app.py')
OUT = os.path.join(ROOT, 'english.html')


def assemble():
    """derive_app.py 와 같은 차례·같은 규칙으로 붙인 글(english.html, 판 묶음)."""
    spec = importlib.util.spec_from_file_location('derive_app', DERIVER)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)            # main() 은 안 부른다 — 파일을 안 쓴다
    slim, lazy = [], []
    for n, _ in mod.order():
        t = (mod.APP / n).read_text(encoding='utf-8')
        if t.endswith('\n'):
            t = t[:-1]
        (lazy if n.startswith(mod.LAZY) else slim).append(mod.strip_notes(t, n).rstrip('\n'))
    body = '\n'.join(slim) + '\n'
    plays = ('/* 판 화면 묶음. app/play/ 에서 나온다. 손으로 안 고친다. */\n'
             + '\n'.join(lazy) + '\n')
    return body, plays, str(mod.PLAYS)


def main():
    check = '--check' in sys.argv[1:]
    if not os.path.exists(DERIVER):
        print('eng2p/scripts/derive_app.py 가 없다 — 잴 것이 없다')
        return 0
    body, plays, plays_path = assemble()
    bad = []
    have = open(OUT, encoding='utf-8').read() if os.path.exists(OUT) else ''
    if have != body:
        bad.append('english.html 이 조각을 붙인 것과 다르다 (%d자 ↔ 붙이면 %d자)' % (len(have), len(body)))
    if os.path.exists(plays_path):
        if open(plays_path, encoding='utf-8').read() != plays:
            bad.append('eng2p/out/app/plays.js 가 조각을 붙인 것과 다르다')
    print('english.html %d자 · 조각에서 다시 붙인 것과 %s' % (len(have), '다르다' if bad else '같다'))
    if bad:
        for b in bad:
            print('  ' + b)
        print('\n조각(eng2p/app/…)을 고친 뒤 python3 eng2p/scripts/derive_app.py 를 돌린다.')
        print('english.html 을 직접 고쳤다면 그 고침을 조각으로 옮긴다.')
        return 1 if check else 0
    print('PASS')
    return 0


if __name__ == '__main__':
    sys.exit(main())
