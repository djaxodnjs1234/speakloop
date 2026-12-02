"""analysis.json 형식 검사 → 통과하면 lessons.json·deck.json 다시 만들기.

  uv run pipeline/validate.py 2026-11-02 [...]
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import LESSONS, read_json  # noqa: E402
import index  # noqa: E402
import patterns  # noqa: E402

TYPES = {"grammar", "vocab", "pron", "expression", "fluency"}
BY_CORR = {"teacher", "claude"}
BY_PRON = {"teacher", "model", "asr", "claude"}


def check(lid: str) -> list[str]:
    errs: list[str] = []
    tr = read_json(LESSONS / lid / "transcript.json")
    an = read_json(LESSONS / lid / "analysis.json")
    if tr is None:
        return [f"{lid}: transcript.json 없음"]
    if an is None:
        return [f"{lid}: analysis.json 없음"]
    n = len(tr["lines"])

    def line(v, where, sp=None, optional=False):
        if v is None and optional:
            return
        if not isinstance(v, int) or not (0 <= v < n):
            errs.append(f"{where}: 줄 번호 {v!r} 가 0~{n - 1} 범위가 아님")
        elif sp and tr["lines"][v]["sp"] != sp:
            errs.append(f"{where}: 줄 {v} 은 {'내' if sp == 'me' else '선생님'} 줄이 아님 ({tr['lines'][v]['text'][:40]!r})")

    if an.get("id") != lid:
        errs.append(f"id 가 {lid} 가 아님")
    for k in ("title", "summary"):
        if not isinstance(an.get(k), str) or not an[k].strip():
            errs.append(f"{k} 가 비었음")
    for k in ("corrections", "pronunciation", "expressions", "ask_teacher"):
        if not isinstance(an.get(k), list):
            errs.append(f"{k} 가 목록이 아님")
    for i, c in enumerate(an.get("corrections", [])):
        w = f"corrections[{i}]"
        if c.get("type") not in TYPES:
            errs.append(f"{w}.type {c.get('type')!r} ∉ {sorted(TYPES)}")
        if c.get("by") not in BY_CORR:
            errs.append(f"{w}.by {c.get('by')!r} ∉ {sorted(BY_CORR)}")
        for k in ("said", "better", "why"):
            if not isinstance(c.get(k), str) or not c[k].strip():
                errs.append(f"{w}.{k} 가 비었음")
        line(c.get("l"), w + ".l", "me")
        line(c.get("ref_l"), w + ".ref_l", "t", optional=True)
    for i, p in enumerate(an.get("pronunciation", [])):
        w = f"pronunciation[{i}]"
        if not isinstance(p.get("word"), str) or not p["word"].strip():
            errs.append(f"{w}.word 가 비었음")
        if p.get("p") and p["p"] not in patterns.ALL:
            errs.append(f"{w}.p {p['p']!r} ∉ {patterns.ALL}")
        if p.get("by") not in BY_PRON:
            errs.append(f"{w}.by {p.get('by')!r} ∉ {sorted(BY_PRON)}")
        line(p.get("l"), w + ".l", "me")
    for i, x in enumerate(an.get("expressions", [])):
        w = f"expressions[{i}]"
        if not x.get("en") or not x.get("ko"):
            errs.append(f"{w}: en/ko 가 비었음")
        line(x.get("l"), w + ".l", optional=True)
    return errs


def main():
    bad = False
    for lid in sys.argv[1:]:
        errs = check(lid)
        if errs:
            bad = True
            print(f"✗ {lid}: 문제 {len(errs)}개")
            for e in errs:
                print("   -", e)
        else:
            an = read_json(LESSONS / lid / "analysis.json")
            print(f"✓ {lid}: 교정 {len(an['corrections'])} · 발음 {len(an['pronunciation'])} · 표현 {len(an['expressions'])}")
    if bad:
        sys.exit(1)
    index.rebuild()


if __name__ == "__main__":
    main()
