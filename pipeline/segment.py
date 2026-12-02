"""전사 단어 + 화자 구간 → 화자별 문장(줄) 목록."""
from __future__ import annotations

import bisect

SENT_END = (".", "?", "!")


def _overlap(a0, a1, b0, b1):
    return max(0.0, min(a1, b1) - max(a0, b0))


def assign_speakers(words: list[dict], dsegs: list[dict]) -> list[dict]:
    """각 단어에 겹치는 시간이 가장 긴 화자를 붙임. 말소리 구간과 전혀 안 겹치고 2초 넘게 떨어진 단어는
    (침묵 중 Whisper 환각일 가능성이 높아) 버림."""
    starts = [d["s"] for d in dsegs]
    out = []
    for w in words:
        i = bisect.bisect_left(starts, w["s"])
        best, best_ov = None, 0.0
        for j in range(max(0, i - 4), min(len(dsegs), i + 4)):
            d = dsegs[j]
            ov = _overlap(w["s"], w["e"], d["s"], d["e"])
            if ov > best_ov:
                best, best_ov = d["spk"], ov
        if best is None:
            near, dist = None, 1e9
            for j in range(max(0, i - 3), min(len(dsegs), i + 3)):
                d = dsegs[j]
                dd = min(abs(w["s"] - d["e"]), abs(w["e"] - d["s"]))
                if dd < dist:
                    near, dist = d["spk"], dd
            if dist > 2.0:
                continue
            best = near
        out.append({**w, "spk": best})
    return out


def smooth(words: list[dict]) -> None:
    """양쪽이 같은 화자인데 가운데 한 단어만 다른 화자면(0.4초 미만) 앞뒤 화자로 맞춤."""
    for i in range(1, len(words) - 1):
        a, b, c = words[i - 1], words[i], words[i + 1]
        if a["spk"] == c["spk"] != b["spk"] and b["e"] - b["s"] < 0.4 and c["s"] - a["e"] < 1.0:
            b["spk"] = a["spk"]


def build_lines(words: list[dict], me_spk: int, max_gap: float = 1.2, max_words: int = 32) -> list[dict]:
    lines, cur = [], []

    def flush():
        if not cur:
            return
        text = "".join(w["w"] for w in cur).strip()
        lines.append({
            "sp": "me" if cur[0]["spk"] == me_spk else "t",
            "s": cur[0]["s"], "e": cur[-1]["e"], "text": text,
            "w": [[w["w"].strip(), w["s"], w["e"], w["p"]] for w in cur],
        })
        cur.clear()

    for w in words:
        if cur:
            prev = cur[-1]
            ends = prev["w"].strip().endswith(SENT_END)
            if (w["spk"] != prev["spk"] or w["s"] - prev["e"] > max_gap
                    or (ends and len(cur) >= 3)
                    or (len(cur) >= max_words and prev["w"].strip().endswith(",")) or len(cur) >= max_words + 12):
                flush()
        cur.append(w)
    flush()
    lines = merge_fragments(lines)
    for i, ln in enumerate(lines):
        ln["i"] = i
    return lines


def _join(a: dict, b: dict, sp: str) -> dict:
    return {"sp": sp, "s": a["s"], "e": b["e"], "text": (a["text"] + " " + b["text"]).strip(), "w": a["w"] + b["w"]}


def merge_fragments(lines: list[dict]) -> list[dict]:
    """화자 경계에서 문장이 쪼개진 경우(예: 'Have' / 'you been to…?') 짧은 조각을 긴 쪽 화자로 합침.
    조건: 앞 줄이 문장부호 없이 끝나고, 뒷줄이 소문자로 시작하고, 둘 사이 틈이 0.3초 미만, 짧은 쪽이 3단어 이하."""
    out: list[dict] = []
    for ln in lines:
        if out:
            a = out[-1]
            cont = (a["sp"] != ln["sp"] and ln["s"] - a["e"] < 0.3
                    and not a["text"].rstrip().endswith((".", "?", "!", ","))
                    and ln["text"][:1].islower())
            short = min(len(a["w"]), len(ln["w"])) <= 3
            if cont and short:
                sp = a["sp"] if len(a["w"]) > len(ln["w"]) else ln["sp"]
                out[-1] = _join(a, ln, sp)
                continue
        out.append(ln)
    # 같은 화자 줄이 바로 이어지고 앞 줄이 문장 중간에서 끊겼으면 합침
    merged: list[dict] = []
    for ln in out:
        if merged:
            a = merged[-1]
            if (a["sp"] == ln["sp"] and ln["s"] - a["e"] < 0.6 and len(a["w"]) + len(ln["w"]) <= 40
                    and not a["text"].rstrip().endswith((".", "?", "!"))):
                merged[-1] = _join(a, ln, a["sp"])
                continue
        merged.append(ln)
    return merged
