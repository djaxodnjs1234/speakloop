"""리포트 작성용: 수업 스크립트를 읽기 쉬운 텍스트로 출력 (report.py · /analyze-lesson 이 사용).

  uv run pipeline/dump.py 2026-11-02            # 전체 스크립트 + 발음 요약
  uv run pipeline/dump.py 2026-11-02 --pron     # 발음 표시만
줄 형식:  <줄번호> <T|ME> <mm:ss> <문장>   (ME 줄에서 [단어*] 는 발음 확정, [단어?] 는 후보)
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import LESSONS, clean_word, read_json  # noqa: E402
import index  # noqa: E402
import patterns  # noqa: E402

WARN_TEXT = {
    "me_quiet": "내 마이크 소리가 거의 녹음되지 않음 → 듣기용 수업. 교정은 녹음된 부분에서만 몇 개, 선생님 표현·섀도잉 위주",
    "me_soft": "내 목소리가 작게 녹음됨 → 내 말 전사가 엉뚱할 수 있음. 말이 되는 줄만 교정, 깨진 줄은 발음 오류로 단정하지 말 것",
}


def render(lid: str, pron_only: bool = False) -> str:
    out: list[str] = []
    print = out.append  # noqa: A001 — 이 함수 안에서만: 출력 대신 문자열로 모은다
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
    for w in tr.get("warn") or []:
        print(f"# ⚠️ 녹음 상태 {w}: {WARN_TEXT.get(w, '')}")
    if not pron_only:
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
    # 자주 틀린 순: 확정 횟수(짧은 기능어 제외) — index.priority() · 앱의 '내 발음 약점'과 같은 기준
    prio = index.priority(pr)
    print("\n# 발음 패턴 — 자주 틀린 순 (확정 = 발음 모델이 확실하다고 본 것. the·that·of 같은 짧은 기능어는 "
          "빠른 말에서 원어민도 약하게 내므로 순위에서 뺌. 원어민 낭독 오탐 ≈0~2%, ER 만 약 6%)")
    rows = []
    for k, v in pr.get("patterns", {}).items():
        if not (v["high"] + v["mid"]):
            continue
        q = prio.get(k, {"hi": 0, "fn": 0})
        ws: dict[str, int] = {}
        for f in pr.get("flags", []):
            if f["p"] == k and clean_word(f.get("w", "")) not in patterns.FUNCTION_WORDS:
                ws[clean_word(f["w"])] = ws.get(clean_word(f["w"]), 0) + 1
        top = ", ".join(f"{w}×{c}" for w, c in sorted(ws.items(), key=lambda x: -x[1])[:8])
        rows.append((q["hi"], v["rate"], k, f"- {k}: 확정 {q['hi']}" + (f" (+짧은 단어 {q['fn']}개 제외)" if q["fn"] else "") +
                     f" · 후보 {v['mid']} / 검사 {v['n']} (오류율 {v['rate']:.0%}) — {top or '(짧은 단어뿐)'}"))
    for *_, line in sorted(rows, key=lambda r: (-r[0], -r[1])):
        print(line)
    return "\n".join(out)


def main():
    lid = sys.argv[1]
    print(f"# (리포트 파일: {LESSONS / lid / 'analysis.json'})")
    print(render(lid, "--pron" in sys.argv))


if __name__ == "__main__":
    main()
