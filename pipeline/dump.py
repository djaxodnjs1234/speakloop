"""리포트 작성용: 수업 스크립트를 읽기 쉬운 텍스트로 출력 (Claude Code 의 /analyze-lesson 이 사용).

  uv run pipeline/dump.py 2026-11-02            # 전체 스크립트 + 발음 요약
  uv run pipeline/dump.py 2026-11-02 --pron     # 발음 표시만
줄 형식:  <줄번호> <T|ME> <mm:ss> <문장>   (ME 줄에서 [단어*] 는 발음 확정, [단어?] 는 후보)
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import LESSONS, read_json  # noqa: E402


def main():
    lid = sys.argv[1]
    tr = read_json(LESSONS / lid / "transcript.json")
    pr = read_json(LESSONS / lid / "pron.json") or {}
    flags = {}
    for f in pr.get("flags", []):
        k = (f["l"], f["wi"])
        if k not in flags or f["c"] == "high":
            flags[k] = f
    st = tr["stats"]
    print(f"# 수업 {lid} · {tr['duration'] / 60:.0f}분 · 줄 {len(tr['lines'])}개 · 내 발화 {st['me_ratio']:.0%} · "
          f"내 WPM {st['me']['wpm']} / 선생님 {st['t']['wpm']} · 필러 {st['me']['fillers']}개 · 긴 멈춤 {st['me']['pauses']}번")
    if "--pron" not in sys.argv:
        for ln in tr["lines"]:
            if ln["sp"] == "me":
                ws = []
                for k, w in enumerate(ln["w"]):
                    f = flags.get((ln["i"], k))
                    ws.append(f"[{w[0]}{'*' if f['c'] == 'high' else '?'}]" if f else w[0])
                text = " ".join(ws)
            else:
                text = ln["text"]
            m, s = divmod(int(ln["s"]), 60)
            print(f"{ln['i']:4d} {'ME' if ln['sp'] == 'me' else 'T '} {m:02d}:{s:02d} {text}")
    print("\n# 발음 패턴 (오류/검사 위치, 원어민 오탐 ≈0~2%)")
    for k, v in sorted(pr.get("patterns", {}).items(), key=lambda kv: -kv[1]["rate"]):
        if v["high"] + v["mid"]:
            ws = ", ".join(f"{w}×{c}" for w, c in v["words"][:8])
            print(f"- {k}: {v['rate']:.0%} ({v['high']} 확정 + {v['mid']} 후보 / {v['n']}) — {ws}")


if __name__ == "__main__":
    main()
