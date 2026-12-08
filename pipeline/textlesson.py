"""대화 파일(글) → 수업 스크립트(transcript.json).

녹음 대신 이미 받아 적은 대화를 올렸을 때 쓴다. 음성이 없으니 재생 · 발음 분석은 없고 리포트만 쓴다.
읽는 형식 (줄마다 말한 사람 이름이 있으면 된다):
  · 자막 WebVTT(.vtt) · SubRip(.srt): `<v 이름>말` 또는 `이름: 말`  (Zoom · Teams · Meet 녹취)
  · 글(.txt):
      - `이름: 말`  /  `[이름] 말`
      - `이름 00:12` 다음 줄부터 말 (클로바노트 · Otter · Zoom 녹취 글)
      - 카카오톡 대화 내보내기 (`2026년 12월 8일 오후 3:01, 이름 : 말` / `[이름] [오후 3:01] 말`)

  uv run pipeline/textlesson.py 대화.txt            # 찾은 사람과 줄 수 보기 (시험용)
"""
from __future__ import annotations

import re
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from stats import FILLERS  # noqa: E402
from common import clean_word  # noqa: E402

MAX_CHARS = 400_000         # 대화 파일 글자 수 상한 (아주 긴 파일은 리포트가 감당 못 함)
LINE_WORDS = 30             # 한 줄(말풍선)이 이보다 길면 문장 단위로 나눔

_TIME = r"(\d{1,2}:\d{2}(?::\d{2})?)"
_CUE = re.compile(r"^(\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3}\s*-->\s*(\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3}")
_KAKAO_M = re.compile(r"^\d{4}년 \d{1,2}월 \d{1,2}일 (?:오전|오후) \d{1,2}:\d{2}, (?P<n>[^:]{1,30}?) : (?P<t>.*)$")
_KAKAO_PC = re.compile(r"^\[(?P<n>[^\]]{1,30})\] \[(?:오전|오후) \d{1,2}:\d{2}\] (?P<t>.*)$")
_HEAD = re.compile(r"^(?P<n>[^\d\s:：][^:：]{0,29}?)\s+\(?" + _TIME + r"\)?\s*$")
_BRACKET = re.compile(r"^\[(?P<n>[^\]]{1,30})\]\s*(?P<t>.+)$")
_COLON = re.compile(r"^(?P<n>[^\d\s:：\[(][^:：]{0,29}?)\s*[:：]\s*(?P<t>.*)$")
_VTAG = re.compile(r"^<v(?:\.[^ >]*)?\s+(?P<n>[^>]{1,40})>(?P<t>.*?)(?:</v>)?$")
_TAGS = re.compile(r"</?[a-z][^>]*>", re.I)

ME_NAMES = {"me", "i", "나", "저", "student", "learner", "학생", "학습자"}
OTHER_NAMES = {"teacher", "tutor", "선생님", "강사", "쌤", "coach", "instructor"}


def _secs(t: str) -> float:
    p = [float(x.replace(",", ".")) for x in t.split(":")]
    return p[0] * 60 + p[1] if len(p) == 2 else p[0] * 3600 + p[1] * 60 + p[2]


def _name_ok(n: str) -> bool:
    n = n.strip()
    return 0 < len(n) <= 30 and len(n.split()) <= 4 and not re.search(r"https?|www\.|[.!?]$", n)


def _subtitles(text: str) -> list[dict]:
    turns: list[dict] = []
    for block in re.split(r"\n\s*\n", text):
        ls = [l.strip() for l in block.strip().splitlines() if l.strip()]
        k = next((i for i, l in enumerate(ls) if _CUE.match(l)), None)
        if k is None:
            continue
        s = _secs(re.split(r"\s*-->\s*", ls[k])[0])
        for l in ls[k + 1:]:
            m = _VTAG.match(l)
            weak = not m
            m = m or _COLON.match(_TAGS.sub("", l))
            if m and _name_ok(m.group("n")):
                turns.append({"who": m.group("n").strip(), "text": _TAGS.sub("", m.group("t")).strip(), "s": s,
                              "raw": _TAGS.sub("", l) if weak else None})
            elif turns:
                turns[-1]["text"] += " " + _TAGS.sub("", l)
            else:
                turns.append({"who": "", "text": _TAGS.sub("", l), "s": s})
    return turns


def _plain(text: str) -> list[dict]:
    turns: list[dict] = []
    for raw in text.splitlines():
        l = raw.strip()
        if not l:
            continue
        m = _KAKAO_M.match(l) or _KAKAO_PC.match(l)
        if m:
            turns.append({"who": m.group("n").strip(), "text": m.group("t").strip(), "s": None})
            continue
        m = _HEAD.match(l)
        if m and _name_ok(m.group("n")):
            turns.append({"who": m.group("n").strip(), "text": "", "s": _secs(m.group(2))})
            continue
        m = _BRACKET.match(l) or _COLON.match(l)
        if m and _name_ok(m.group("n")):
            turns.append({"who": m.group("n").strip(), "text": m.group("t").strip(), "s": None, "raw": l})  # 약한 신호
            continue
        if turns:
            turns[-1]["text"] = (turns[-1]["text"] + " " + l).strip()
    return turns


def parse(text: str) -> list[dict]:
    """대화 글 → [{who, text, s(초|None)}]. 말한 사람이 2명 이상이 아니면 ValueError(한국어)."""
    text = text.replace("﻿", "").replace("\r\n", "\n").replace("\r", "\n")
    if len(text) > MAX_CHARS:
        raise ValueError(f"대화 파일이 너무 길어요 ({len(text):,}자). {MAX_CHARS // 1000}천 자 안쪽으로 나눠 올려 주세요.")
    subs = "-->" in text and any(_CUE.match(l.strip()) for l in text.splitlines()[:60])
    turns = _subtitles(text) if subs else _plain(text)
    # 'Note: …' 처럼 `이름:` 꼴(약한 신호)로만 한 번 나온 것은 사람이 아니라 앞 말에 붙인다.
    # 자막 <v> 태그 · 시간 붙은 이름 줄 · 카카오톡 형식(강한 신호)으로 나온 이름은 한 번이어도 사람이다.
    cnt = Counter(t["who"] for t in turns if t["who"])
    strong = {t["who"] for t in turns if t["who"] and not t.get("raw")}
    keep = {n for n, c in cnt.items() if n in strong or c >= 2 or (c >= 1 and len(cnt) <= 2)}
    out: list[dict] = []
    for t in turns:
        if t["who"] in keep:
            out.append(t)
        elif out:
            out[-1]["text"] = (out[-1]["text"] + " " + (t.get("raw") or t["text"])).strip()
    out = [t for t in out if t["text"]]
    if len({t["who"] for t in out}) < 2:
        raise ValueError("대화에서 말한 사람을 2명 이상 찾지 못했어요. 'Teacher: …', 'Me: …'처럼 줄마다 이름이 있는 "
                         "대화 파일(txt · vtt · srt, 클로바노트 · 카카오톡 내보내기)이면 돼요.")
    return out


def speakers(turns: list[dict]) -> list[dict]:
    """말한 사람별 요약 (나/상대 고르기 화면용). 말 많은 순."""
    by: dict[str, dict] = {}
    for t in turns:
        o = by.setdefault(t["who"], {"name": t["who"], "turns": 0, "words": 0, "samples": []})
        o["turns"] += 1
        o["words"] += len(t["text"].split())
        if len(o["samples"]) < 3 and len(t["text"].split()) >= 4:
            o["samples"].append(t["text"][:160])
    return sorted(by.values(), key=lambda o: -o["words"])


def guess_me(sp: list[dict]) -> str:
    names = [o["name"] for o in sp]
    for n in names:
        if n.lower() in ME_NAMES:
            return n
    others = [n for n in names if n.lower() not in OTHER_NAMES]
    if len(others) == 1:
        return others[0]
    # 영어 학습자가 보통 말을 덜 하지는 않지만, 모르면 두 번째로 말 많은 사람(상대가 이끄는 수업이 많음)
    return names[1] if len(names) > 1 else names[0]


def _split(text: str) -> list[str]:
    ws = text.split()
    if len(ws) <= LINE_WORDS:
        return [text]
    parts, cur = [], []
    for sent in re.split(r"(?<=[.!?])\s+", text):
        n = len(sent.split())
        if cur and len(" ".join(cur).split()) + n > LINE_WORDS:
            parts.append(" ".join(cur))
            cur = []
        cur.append(sent)
    if cur:
        parts.append(" ".join(cur))
    out = []
    for p in parts:  # 문장 부호 없이 아주 긴 덩어리
        w = p.split()
        out += [" ".join(w[i:i + LINE_WORDS]) for i in range(0, len(w), LINE_WORDS)]
    return out


def build(lid: str, date: str, turns: list[dict], me_name: str) -> dict:
    """나로 고른 사람 = 'me', 나머지 모두 = 't'(상대)."""
    lines = []
    for t in turns:
        s = float(t["s"]) if t.get("s") is not None else 0.0
        for chunk in _split(t["text"]):
            lines.append({"i": len(lines), "sp": "me" if t["who"] == me_name else "t", "s": s, "e": s,
                          "text": chunk, "w": [[w, s, s, 1.0] for w in chunk.split()]})
    st: dict = {}
    for sp in ("me", "t"):
        ls = [l for l in lines if l["sp"] == sp]
        words = [clean_word(w[0]) for l in ls for w in l["w"]]
        words = [w for w in words if w]
        st[sp] = {"lines": len(ls), "talk": 0, "words": len(words), "wpm": 0,
                  "fillers": sum(1 for w in words if w in FILLERS), "fpm": 0}
    st["me"]["pauses"] = 0
    tot = st["me"]["words"] + st["t"]["words"]
    st["me_ratio"] = round(st["me"]["words"] / tot, 3) if tot else 0
    return {"id": lid, "date": date, "kind": "text", "duration": 0, "audio": None, "asr": "text",
            "me_how": "manual", "warn": ["text_only"], "stats": st, "lines": lines}


def read_file(path: Path) -> str:
    raw = Path(path).read_bytes()
    for enc in ("utf-8", "utf-16", "cp949"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    raise ValueError("대화 파일의 글자 인코딩을 읽지 못했어요. UTF-8 텍스트로 저장해서 올려 주세요.")


if __name__ == "__main__":
    ts = parse(read_file(Path(sys.argv[1])))
    sp = speakers(ts)
    for o in sp:
        print(f"{o['name']}: {o['turns']}번 · {o['words']}단어 · 예: {o['samples'][:1]}")
    print("나로 추정:", guess_me(sp))
