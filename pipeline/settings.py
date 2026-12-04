"""스튜디오 설정: 리포트 AI · 목표(D-day) · 수업 설명 · 영어 수준.

주인 모드는 pipeline/profile/settings.json, 개인 모드는 mydata/profile/settings.json 에 저장한다(둘 다 git 제외).
"""
from __future__ import annotations

import re

from common import OWNER, SETTINGS, read_json, write_json

ENGINE_IDS = ("claude", "codex")          # report.ENGINES 와 같게 둔다
LEVELS = ("초급", "초중급", "중급", "중상급")

if OWNER:
    DEFAULTS = {"engine": "claude", "goal_name": "UVic 수업 시작", "goal_date": "2027-01-04",
                "lesson_desc": "필리핀 선생님과의 화상 수업", "level": "초중급"}
else:
    DEFAULTS = {"engine": "claude", "goal_name": "", "goal_date": "",
                "lesson_desc": "선생님과의 영어 수업", "level": "초중급"}


def load() -> dict:
    d = dict(DEFAULTS)
    saved = read_json(SETTINGS, {}) or {}
    d.update({k: v for k, v in saved.items() if k in DEFAULTS})
    return d


def save(new: dict) -> dict:
    """화면에서 받은 값을 검사해 저장한다. 틀린 값은 ValueError(한국어)."""
    d = load()
    for k in DEFAULTS:
        if k not in new:
            continue
        v = str(new[k] or "").strip()[:60]
        if k == "engine" and v not in ENGINE_IDS:
            raise ValueError("리포트 AI 를 다시 골라 주세요")
        if k == "level" and v not in LEVELS:
            raise ValueError("영어 수준을 다시 골라 주세요")
        if k == "goal_date" and v and not re.match(r"^20\d{2}-\d{2}-\d{2}$", v):
            raise ValueError("목표 날짜 형식이 아니에요")
        d[k] = v
    if d["goal_date"] and not d["goal_name"]:
        d["goal_name"] = "목표일"
    write_json(SETTINGS, d, pretty=True)
    return d


def learner_text(s: dict | None = None) -> str:
    """리포트 프롬프트에 넣을 학습자 소개 한 단락."""
    s = s or load()
    t = f"학습자는 한국인 성인(영어 {s['level']})이고 {s['lesson_desc'] or '선생님과의 영어 수업'}을 녹음했다."
    if OWNER:
        t += " 2027년 1월 캐나다(UVic) 어학연수를 앞두고 있다."
    elif s["goal_name"]:
        t += f" 목표: {s['goal_name']}" + (f" ({s['goal_date']})" if s["goal_date"] else "") + "."
    return t
