#!/usr/bin/env python3
"""**문이 없는 화면**을 찾는다 — 아무 데서도 이름이 불리지 않는 장.

이 저장소의 화면은 학부모가 **문자로 받은 주소**로 연다. 그러니 "주소를
아는 사람만 열 수 있다" 는 것이 여기서는 결함이 아니라 설계다 — 개인
리포트가 그렇게 열린다.

그래도 이 자가 필요한 까닭은 반대쪽이다. 리포트가 아닌 **도구 화면**이
아무 데서도 안 걸리면, 그건 만들어 놓고 잊은 장이다. 파일은 남아 있고
검사도 지나가니 아무도 모른다. 지금은 0장이고, 0장인 채로 둔다.

⚠ 이 자는 **지우라고 하지 않는다.** 문이 없다는 것만 말한다.

    python3 tools/page_doors.py           # 화면마다 문이 어디 있나
    python3 tools/page_doors.py --check   # 문 없는 장이 있으면 빨간불
"""
import glob
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# 문이 없어도 되는 장과 그 까닭. 비워 두면 이 자는 아무것도 못 막는다.
NO_DOOR_OK = {
    'index.html': '이 장이 곧 문이다 — GitHub Pages 가 여기로 연다',
    # 2026-12-10 (점검 english-11 · prism-10). 예전에는 README.md 에 이름이 적힌 것도 «문» 으로
    # 셌다. 그래서 거는 화면이 0장인 english.html · v2.html 이 «다른 화면이 건다» 로 통과했다.
    # 이제 .md 는 안 세고, 문 없이 두는 장은 여기에 까닭을 적는다.
    'english.html': '주소로만 여는 개인 콘솔 — 성인 학습자 2인 전용 영어 과정이고 학원 화면이 아니다',
    'report.html': '옛 주소 안내 — KMChC 리포트의 옛 사본이던 자리. 이미 나간 링크를 KMChC 로 넘긴다',
    'answers.html': '옛 주소 안내 — KMChC 응답 기록의 옛 사본이던 자리. 이미 나간 링크를 KMChC 로 넘긴다',
    '관리자.html': '옛 주소 안내 — KMChC 관리자의 옛 사본이던 자리(저장 안 함). 즐겨찾기를 KMChC 로 넘긴다',
    'v2.html': '옛 주소 안내 — 쓰지 않는 시안. PRISM 대문(index.html)으로 넘긴다',
}


def mentions():
    """파일마다 그 안에서 불리는 화면 이름. **한 번만 읽는다.**

    [한 번 느렸던 곳] 처음에는 화면마다 저장소를 통째로 다시 읽었다(자기
    자신을 빼고 세려고). 화면이 258장인 저장소에서 258 × 260 번 파일을 읽어
    2분이 넘게 걸렸고, 검사가 느리면 사람이 안 돌린다. 한 번 읽어 두고
    '나 말고 누가 부르나' 는 그 표에서 뺀다."""
    out = {}
    # ⚠ *.md 는 안 센다. 설명서에 이름이 적혔다고 그 화면을 «거는» 것은 아니다(english-11).
    pats = (os.path.join(ROOT, '*.html'), os.path.join(ROOT, '*.gs'),
            os.path.join(ROOT, '*.json'))
    for pat in pats:
        for p in glob.glob(pat):
            s = open(p, encoding='utf-8', errors='ignore').read()
            out[os.path.basename(p)] = set(re.findall(r'[A-Za-z0-9_가-힣-]+\.html', s))
    return out


def callers(seen):
    """화면 이름 → 그 이름을 부르는 파일들(자기 자신은 뺀다)."""
    who = {}
    for src, names in seen.items():
        for n in names:
            if n != src:
                who.setdefault(n, set()).add(src)
    return who


def doors():
    """(화면, 문이 있나, 어디에 있나)."""
    pages = sorted(os.path.basename(p) for p in glob.glob(os.path.join(ROOT, '*.html')))
    mat = os.path.join(ROOT, 'materials.json')
    listed = set()
    if os.path.exists(mat):
        listed = set(re.findall(r'[A-Za-z0-9_가-힣-]+\.html',
                                open(mat, encoding='utf-8').read()))
    who = callers(mentions())
    out = []
    for n in pages:
        if n in listed:
            out.append((n, True, '자료 목록'))
        elif n in NO_DOOR_OK:
            out.append((n, True, '적어 둠 · ' + NO_DOOR_OK[n]))
        elif who.get(n):
            out.append((n, True, '다른 화면이 건다'))
        else:
            out.append((n, False, ''))
    return out


def main():
    check = '--check' in sys.argv
    rows = doors()
    bad = [n for n, ok, _ in rows if not ok]
    kinds = {}
    for n, ok, why in rows:
        kinds[why if ok else '문이 없다'] = kinds.get(why if ok else '문이 없다', 0) + 1
    for k, v in sorted(kinds.items(), key=lambda x: -x[1]):
        print('  %-40s %3d장' % (k, v))
    print('\n화면 %d장 · 문이 없는 장 %d장' % (len(rows), len(bad)))

    if bad:
        print('\n주소를 아는 사람만 열 수 있는 장:')
        for n in bad:
            kb = os.path.getsize(os.path.join(ROOT, n)) / 1024
            print('  %-34s %6.0fKB' % (n, kb))
        print('\n살릴 것이면 어디선가 걸고, 버릴 것이면 지운다. 문이 없어도 되는')
        print('장이면 tools/page_doors.py 의 NO_DOOR_OK 에 **까닭과 함께** 적는다.')
        return 1 if check else 0

    print('모든 화면에 문이 있다.')
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except BrokenPipeError:
        os._exit(0)
