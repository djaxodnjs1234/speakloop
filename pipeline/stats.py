"""수업 지표: 발화 비율, 말 속도, 필러, 긴 멈춤."""
from __future__ import annotations

from common import clean_word

FILLERS = {"um", "uh", "umm", "uhm", "er", "erm", "ah", "hmm", "mm", "eh"}


def lesson_stats(lines: list[dict]) -> dict:
    out = {}
    for sp in ("me", "t"):
        ls = [l for l in lines if l["sp"] == sp]
        talk = sum(l["e"] - l["s"] for l in ls)
        words = [clean_word(w[0]) for l in ls for w in l["w"]]
        words = [w for w in words if w]
        fillers = sum(1 for w in words if w in FILLERS)
        out[sp] = {"lines": len(ls), "talk": round(talk, 1), "words": len(words),
                   "wpm": round(len(words) / (talk / 60), 1) if talk > 0 else 0,
                   "fillers": fillers,
                   "fpm": round(fillers / (talk / 60), 2) if talk > 0 else 0}
    # 내 차례 안에서 1.5초 넘게 멈춘 횟수 (중간에 선생님 말이 없을 때)
    pauses, prev_end = 0, None
    for l in lines:
        if l["sp"] != "me":
            prev_end = None
            continue
        ws = l["w"]
        if prev_end is not None and ws and ws[0][1] - prev_end > 1.5:
            pauses += 1
        for a, b in zip(ws, ws[1:]):
            if b[1] - a[2] > 1.5:
                pauses += 1
        prev_end = ws[-1][2] if ws else prev_end
    out["me"]["pauses"] = pauses
    tot = out["me"]["talk"] + out["t"]["talk"]
    out["me_ratio"] = round(out["me"]["talk"] / tot, 3) if tot else 0
    return out
