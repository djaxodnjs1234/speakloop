"""수업 목록(lessons.json)과 연습 덱(deck.json) 다시 만들기.

연습 덱 = 모든 수업에서 모은 연습 항목
  - word:     발음 모델이 잡은 문제 단어 (+ 리포트에서 확인된 발음 문제)
  - sentence: 리포트의 교정 문장 (선생님이 고쳐 준 것, 어색한 표현)
"""
from __future__ import annotations

from collections import defaultdict

from common import DATA, LESSONS, clean_word, log, read_json, write_json
import patterns

MAX_WORDS = 120   # 덱에 넣을 단어 수 상한 (점수 높은 순)


def _load_all():
    out = []
    for d in sorted(LESSONS.iterdir()) if LESSONS.exists() else []:
        tr = read_json(d / "transcript.json")
        if tr:
            out.append((tr, read_json(d / "pron.json") or {}, read_json(d / "analysis.json") or {}))
    return out


HEARD_WEIGHT = 5  # 실제로 못 알아들은 1번 = 확정 오류 5번 (docs/js/core.js 의 우선순위 계산과 같게)


def priority(pr: dict, an: dict | None = None) -> dict:
    """발음 패턴 우선순위 재료: {패턴: {"hi": 확정(짧은 기능어 제외), "fn": 기능어에서 확정, "heard": 못 알아들음}}
    · 기능어(the, that, of …)는 빠른 말에서 원어민도 약하게 내므로 우선순위에서 뺀다 (표시는 그대로).
    · heard: 리포트의 발음 항목 중 선생님이 되묻거나(teacher) 기계가 다른 단어로 받아 적은(asr) 것."""
    out: dict[str, dict] = {}
    for f in pr.get("flags", []):
        if f.get("c") != "high":
            continue
        o = out.setdefault(f["p"], {"hi": 0, "fn": 0, "heard": 0})
        o["fn" if clean_word(f.get("w", "")) in patterns.FUNCTION_WORDS else "hi"] += 1
    for x in (an or {}).get("pronunciation", []):
        if x.get("by") in ("teacher", "asr") and x.get("p"):
            out.setdefault(x["p"], {"hi": 0, "fn": 0, "heard": 0})["heard"] += 1
    return out


def _lesson_entry(tr, pr, an) -> dict:
    st = tr.get("stats", {})
    flags = pr.get("flags", [])
    return {
        "id": tr["id"], "date": tr["date"], "duration": tr["duration"],
        "title": an.get("title", ""), "summary": an.get("summary", ""),
        "me_ratio": st.get("me_ratio", 0),
        "me_wpm": st.get("me", {}).get("wpm", 0),
        "me_fpm": st.get("me", {}).get("fpm", 0),
        "me_pauses": st.get("me", {}).get("pauses", 0),
        "me_words": st.get("me", {}).get("words", 0),
        "flags_high": sum(1 for f in flags if f["c"] == "high"),
        "flags_mid": sum(1 for f in flags if f["c"] == "mid"),
        "pats": {k: [v["n"], v["high"] + v["mid"]] for k, v in pr.get("patterns", {}).items()},
        "prio": priority(pr, an),
        "corrections": len(an.get("corrections", [])),
        "analyzed": bool(an),
        "warn": tr.get("warn", []),
    }


def _deck(all_):
    # 선생님이 각 단어를 말한 순간 (참고 음성)
    teacher_says: dict[str, list] = defaultdict(list)
    for tr, _, _ in all_:
        for ln in tr["lines"]:
            if ln["sp"] != "t":
                continue
            for w in ln["w"]:
                cw = clean_word(w[0])
                if cw and w[2] - w[1] >= 0.12 and w[3] >= 0.6:
                    teacher_says[cw].append({"lid": tr["id"], "s": w[1], "e": w[2], "l": ln["i"]})

    words: dict[str, dict] = {}
    for tr, pr, an in all_:
        lid = tr["id"]
        quiet = "me_quiet" in tr.get("warn", [])
        for f in ([] if quiet else pr.get("flags", [])):
            it = words.setdefault(f["w"], {"id": "w:" + f["w"], "kind": "word", "word": f["w"],
                                          "ipa": pr.get("ipa", {}).get(f["w"], ""), "pats": {}, "high": 0,
                                          "mid": 0, "mine": [], "by": ["model"], "notes": []})
            it["pats"][f["p"]] = it["pats"].get(f["p"], 0) + 1
            it[f["c"]] += 1
            it["mine"].append({"lid": lid, "l": f["l"], "s": f["s"], "e": f["e"], "c": f["c"],
                               "p": f["p"], "exp": f["exp"], "got": f["got"]})
        for p in an.get("pronunciation", []):
            w = clean_word(p.get("word", ""))
            if not w:
                continue
            it = words.setdefault(w, {"id": "w:" + w, "kind": "word", "word": w, "ipa": pr.get("ipa", {}).get(w, ""),
                                      "pats": {}, "high": 0, "mid": 0, "mine": [], "by": [], "notes": []})
            src = p.get("by", "claude")
            if src not in it["by"]:
                it["by"].append(src)
            if p.get("p"):
                it["pats"][p["p"]] = it["pats"].get(p["p"], 0) + 1
            if p.get("note"):
                it["notes"].append(p["note"])
            if p.get("l") is not None:
                ln = tr["lines"][p["l"]] if 0 <= p["l"] < len(tr["lines"]) else None
                if ln:
                    hit = next((x for x in ln["w"] if clean_word(x[0]) == w), None)
                    s, e = (hit[1], hit[2]) if hit else (ln["s"], ln["e"])
                    it["mine"].append({"lid": lid, "l": p["l"], "s": s, "e": e, "c": "high",
                                       "p": p.get("p", ""), "exp": "", "got": ""})

    soft = {tr["id"] for tr, _, _ in all_ if "me_soft" in tr.get("warn", [])}
    items = []
    for w, it in words.items():
        boost = 3 if "teacher" in it["by"] else (2 if ("claude" in it["by"] or "asr" in it["by"]) else 0)
        it["score"] = it["high"] * 2 + it["mid"] + boost
        keep = it["high"] >= 1 or it["mid"] >= 2 or boost
        if not keep:
            continue
        # 또렷하게 녹음된 수업 → 최근 수업 → 확정 순. 여러 수업의 클립이 섞이게 수업당 2개까지 먼저 고름
        ms = sorted(it["mine"], key=lambda m: (m["lid"] not in soft, m["lid"], m["c"] == "high"), reverse=True)
        per: dict[str, int] = defaultdict(int)
        first = [m for m in ms if (per.__setitem__(m["lid"], per[m["lid"]] + 1) or per[m["lid"]]) <= 2]
        it["mine"] = (first + [m for m in ms if m not in first])[:5]
        it["pats"] = [k for k, _ in sorted(it["pats"].items(), key=lambda kv: -kv[1])]
        ts = teacher_says.get(w, [])
        seen, pick = set(), []
        for t in reversed(ts):  # 최근 수업부터, 수업마다 하나씩
            if t["lid"] not in seen:
                pick.append(t)
                seen.add(t["lid"])
            if len(pick) >= 3:
                break
        it["teacher"] = pick
        items.append(it)
    items.sort(key=lambda x: -x["score"])
    items = items[:MAX_WORDS]

    for tr, _, an in all_:
        for k, c in enumerate(an.get("corrections", [])):
            lines = tr["lines"]
            def clip(i):
                return {"s": lines[i]["s"], "e": lines[i]["e"], "l": i} if i is not None and 0 <= i < len(lines) else None
            items.append({"id": f"c:{tr['id']}:{k}", "kind": "sentence", "lid": tr["id"], "type": c.get("type", ""),
                          "said": c.get("said", ""), "better": c.get("better", ""), "why": c.get("why", ""),
                          "by": c.get("by", "claude"), "mine": clip(c.get("l")), "ref": clip(c.get("ref_l")),
                          "score": 4 if c.get("by") == "teacher" else 2})
    return items


def rebuild() -> list[dict]:
    all_ = _load_all()
    lessons = sorted((_lesson_entry(*x) for x in all_), key=lambda x: x["date"], reverse=True)
    write_json(DATA / "lessons.json", lessons, pretty=True)
    deck = _deck(all_)
    write_json(DATA / "deck.json", {"items": deck})
    log(f"lessons.json 수업 {len(lessons)}개 · deck.json 연습 항목 {len(deck)}개 "
        f"(단어 {sum(1 for i in deck if i['kind'] == 'word')}, 문장 {sum(1 for i in deck if i['kind'] == 'sentence')})")
    return lessons


if __name__ == "__main__":
    rebuild()
