#!/usr/bin/env python3
"""이 브라우저에 **무엇을 남기는지** 적어 두고, 늘어나면 한 번 묻게 한다.

왜 이 자가 있나
---------------
통합 셸(exam/hub.html)에는 저장 자리를 다섯 칸으로 적어 두고 그 목록을
검사가 지킨다. 새 칸이 생기면 빨간불이 켜지고, 사람이 **"이건 앱 자료가
아니라 이 브라우저의 취향인가"** 를 한 번 묻게 된다. 실제로 그 물음 덕에
넛지 기록에서 학생 이름을 빼고 해시만 남기기로 정했다.

이 저장소에는 그 목록이 없었다. 지금 재어 보니 일곱 칸이고, 일곱 다
**지워도 남의 기록이 안 깨지는 것들**이다. 그 사실을 적어 둔다 — 적어 두지
않으면 여섯 달 뒤에 여덟 번째 칸이 조용히 생긴다.

    dt_admtok        선생님 로그인 표. 지우면 다시 로그인하면 된다
    dt_admgate       관리 화면 첫 문고리. 위와 같다
    dt_stucode       학생이 마지막에 넣은 코드. 다시 치면 된다
    dt_hw_round      숙제 채점판에서 보던 회차. 화면의 기억일 뿐이다
    dt_absov         미응시 표시를 손으로 덮어 둔 것. **선생님 판단이 담긴다**
    dt_pending_hide_v1  할 일 목록에서 접어 둔 줄. 취향이다
    chemistreal_session_v1  마지막에 보던 학생·회차. 취향이다
    chemistreal_grader_v1 · chemistreal_itemstats_v1  채점판 작업 중 상태

⚠ 성적·명단 같은 **남의 기록은 시트에 있고 여기 안 남는다.** 그 성질이
  이 앱이 "브라우저를 비워도 아무것도 안 잃는" 까닭이다. 그것만은 지킨다.

    python3 tools/store_ledger.py           # 지금 쓰는 칸
    python3 tools/store_ledger.py --check   # 적어 둔 것 말고 새 칸이 생기면 빨간불
"""
import collections
import glob
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# 적어 둔 칸. **늘어날 수는 있지만 늘 때마다 여기를 고치게 한다.**
KNOWN = {
    # ⚠ 이 앱은 DT·exam 과 성질이 다르다. PRISM 은 **검사를 이 브라우저에서
    #   보고 리포트도 여기서 만든다.** 시트는 응답을 모으는 쪽이고, 선생님이
    #   보는 기록은 이 브라우저에 쌓인다. 그러니 아래 두 칸은 지우면 **선생님이
    #   그동안 본 학생 기록이 사라진다** — 취향이 아니다. 그 사실을 적어 둔다.
    'prism_records_v1':   '⚠ 이 브라우저에 쌓인 검사 기록. **지우면 잃는다.** '
                          '관리자 화면에 내보내기·복원이 있으니 옮길 때는 그것을 쓴다',
    'prism_labels_v1':    '⚠ 기록에 붙인 딱지(트랙·실제 결과 등). 위와 같이 잃는다',
    'prism_records_v1.bak.': '위 기록의 날마다 사본 일곱 벌(2026-12-10 · english-8). '
                             '**본 기록이 깨지면 여기서 되살린다.** 영어 과정 앱의 eng2p.v1.bak. 과 같은 방식',
    'prism_schema_version': '기록의 판. 판이 바뀌면 옛 기록을 옮겨 준다',
    'studyPatternAnswers': '검사를 보다 만 답. 다시 열면 이어서 볼 수 있다. '
                           '시트가 받았다고 답하면 지운다(2026-12-10 · 공용 기기)',
    'studyPatternMeta':   '그 답을 누가 언제 시작했나(이름·시작 시각). 다시 열 때 «이어서 / 새로 시작» '
                          '을 묻는 데 쓴다. 답과 함께 지운다',
    'study64_admin_submitted_': '관리자가 이미 보낸 것으로 표시한 줄. 화면의 기억이다',
    'study64_progress_panel_collapsed': '진행 칸을 접어 두었나. 취향이다',
    # 2026-12-10 (점검 prism-2). 예전에는 못 닿은 제출을 아무 데도 안 남겼다.
    'study64_submit_pending_v1': '⚠ 선생님 시트에 **아직 닿지 않은 제출**(이름·답·점수). '
                                 '다음에 이 화면을 열 때 세 번까지 다시 보낸다. 지우면 그 제출을 잃는다',
    'study64_submit_stucktold_v1': '세 번 보내도 안 닿은 건수를 대문에 몇 건까지 알렸나. 화면의 기억이다',
    # english.html 은 학원 화면이 아니라 성인 학습자 2인 전용 영어 과정 콘솔이다(점검 english-1).
    'eng2p.v1':           '영어 과정(성인 2인 전용 · 학원 화면 아님)의 학습 기록. **지우면 잃는다** — 취향이 아니다',
}

# 여기 있으면 안 되는 것 — 남의 기록. 시트에 있어야 한다.
FORBIDDEN = re.compile(r'roster|명단|score|성적|answers?_|응답', re.I)

# 그런데 저장소마다 사정이 다르다. DT 는 "브라우저를 비워도 아무것도 안 잃는다"
# 를 지킬 수 있다 — 성적·명단이 시트에만 있기 때문이다. exam 은 **채점을 하는
# 앱**이라 창구가 죽어도 그 자리에서 채점이 끝나야 하고, 그러려면 방금 채점한
# 것을 손에 들고 있어야 한다.
#
# 그래서 "여기 둬도 되는 것" 을 **까닭과 함께** 적을 자리를 둔다. 비워 두면
# 이 검사는 그 저장소에서 늘 빨간불이고, 늘 빨간불이면 아무도 안 본다.
# 새 칸이 여기 없이 생기면 그때는 걸린다 — 그게 이 자의 일이다.
FORBIDDEN_OK = {
    'studyPatternAnswers':
        '검사를 보다 만 **본인의** 답이다. 남의 기록이 아니라 지금 이 사람의 '
        '것이고, 다시 열면 이어서 볼 수 있게 두는 자리다.',
}

SET = re.compile(r'localStorage\.setItem\(\s*([A-Za-z_$][\w$]*|[\'"][^\'"]+[\'"])')
CONST = re.compile(r'\b(?:const|var|let)\s+(\w+)\s*=\s*([\'"][^\'"]+[\'"])')
# ⚠ **자가 거짓말한 자리.** 래퍼(`Store.set(KEY,…)`)를 풀 때 파일 안의 모든
#   `.set(…)` 호출을 훑어 이름을 맞춰 봤다. 그랬더니 배지 이름을 담은 지역
#   변수까지 저장 칸이 됐다 — exam/index.html 의
#
#       const map=[['전 문항','check'],['상위','starb'],…]
#       …  const key = 'starb';  …  x.set(key)
#
#   저장 칸 이름은 이 저장소들에서 **대문자 상수**로 둔다(KEY·ROSTER_PREFIX·
#   PAL_KEY·DHLOG…). 래퍼를 풀 때는 그것만 본다. 네 저장소로 견줘 보니
#   이 규칙으로 빠지는 것은 starb 하나뿐이고 나머지는 그대로 남는다.
#   소문자 상수에 저장 칸을 담으면 여기서 안 잡힌다 — 그때는 대문자로 옮긴다.
WRAP_NAME = re.compile(r'^[A-Z][A-Z0-9_]*$')


def keys_in(s):
    """글 한 덩이가 쓰는 저장 칸 이름들.

    파일에서 떼어 둔 까닭은 `tools/lie_check.py` 가 참·거짓 예시를 먹여
    보기 위해서다. 자를 넓히거나 좁히면 그쪽에서 걸린다."""
    names = {k: v.strip('\'"') for k, v in CONST.findall(s)}
    out = set()
    for raw in SET.findall(s):
        if raw[0] in '\'"':
            out.add(raw.strip('\'"'))
        elif raw in names:
            out.add(names[raw])
        else:
            # 래퍼를 거치는 것 — 부르는 자리에서 이름을 찾는다
            for call in re.findall(r'\w+\.(?:set|get|del)\(\s*(\w+)\s*[,)]', s):
                if call in names and WRAP_NAME.match(call):
                    out.add(names[call])
    return out


def keys():
    """화면마다 쓰는 저장 칸. 변수로 쓴 것은 그 파일 안에서 값을 찾아 푼다."""
    got = collections.defaultdict(set)
    for p in sorted(glob.glob(os.path.join(ROOT, '*.html'))):
        for k in keys_in(open(p, encoding='utf-8', errors='ignore').read()):
            got[k].add(os.path.basename(p))
    return got


def main():
    check = '--check' in sys.argv
    got = keys()
    print('이 브라우저에 남기는 칸 %d개\n' % len(got))
    for k in sorted(got):
        mark = '  ' if k in KNOWN else '⚠ '
        print('%s%-26s %-34s %s' % (mark, k, KNOWN.get(k, '**적어 두지 않은 칸**'),
                                    ' '.join(sorted(got[k]))[:40]))
    fresh = sorted(k for k in got if k not in KNOWN)
    gone = sorted(k for k in KNOWN if k not in got)
    bad = sorted(k for k in got if FORBIDDEN.search(k) and k not in FORBIDDEN_OK)
    okd = sorted(k for k in got if FORBIDDEN.search(k) and k in FORBIDDEN_OK)

    if fresh:
        print('\n적어 두지 않은 칸 %d개' % len(fresh))
        print('  늘어나는 것 자체는 괜찮다. 다만 **여기에 한 줄 적고** 지나가라 —')
        print('  "이건 앱 자료가 아니라 이 브라우저의 취향인가" 를 한 번 묻는 것이 이 자의 일이다.')
    if gone:
        print('\n적어 뒀는데 이제 안 쓰는 칸 %d개: %s' % (len(gone), ' '.join(gone)))
        print('  지워도 되지만, 옛 브라우저에 남아 있을 수 있으니 지우는 코드가 있는지 보고 빼라.')
    if okd:
        print('\n남의 기록이지만 **까닭을 적고 두기로 한 것** %d개' % len(okd))
        for k in okd:
            print('  %-26s %s' % (k, FORBIDDEN_OK[k]))
    if bad:
        print('\n⚠ 남의 기록으로 보이는 이름 %d개: %s' % (len(bad), ' '.join(bad)))
        print('  성적·명단은 시트에 있어야 한다. 브라우저를 비워도 아무것도 안 잃는 성질을 지킨다.')
        print('  여기 둬야 할 까닭이 있으면 FORBIDDEN_OK 에 **그 까닭과 함께** 적는다.')

    if check:
        # 없어진 칸은 빨간불이 아니다(줄이는 것은 좋은 일이다).
        print('\n' + ('FAIL' if (fresh or bad) else 'PASS'))
        return 1 if (fresh or bad) else 0
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except BrokenPipeError:
        os._exit(0)
