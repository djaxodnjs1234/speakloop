"""진도 · 내 녹음 맞추기 (폰 ↔ 공개 사이트 ↔ Mac 스튜디오 창).

저장 위치: PROFILE/sync/ (git 제외)
  state.json   {"rev": n, "state": {...}}                    진도 (기기마다 다른 settings 는 뺀다)
  takes.json   [{"item","t","day","dur","type","file"}]      내 녹음 목록
  takes/<file>                                               내 녹음 파일
합치기는 화면(docs/js/remote.js 의 SL.Sync.merge)이 한다. 여기서는 rev 로 엇갈린 저장만 막는다(409).
"""
from __future__ import annotations

import hashlib
import re
import threading
import time
from pathlib import Path

from common import PROFILE, read_json, write_json

DIR = PROFILE / "sync"
LOCK = threading.Lock()
EXT = {"audio/mp4": "m4a", "audio/webm": "webm", "audio/ogg": "ogg", "audio/mpeg": "mp3", "audio/wav": "wav"}
NAME = re.compile(r"^[0-9a-f]{20}\.(m4a|webm|ogg|mp3|wav|bin)$")
MAX_STATE = 5 * 1024 * 1024
MAX_TAKE = 20 * 1024 * 1024


class Conflict(Exception):
    """그사이 다른 기기가 먼저 저장함 → 화면이 다시 받아 합친다"""


def get() -> dict:
    s = read_json(DIR / "state.json", {}) or {}
    return {"rev": s.get("rev", 0), "state": s.get("state"), "takes": read_json(DIR / "takes.json", []) or []}


def put_state(rev: int, state: dict) -> int:
    if not isinstance(state, dict) or not isinstance(state.get("items"), dict):
        raise ValueError("진도 형식이 아니에요")
    state = {k: v for k, v in state.items() if k != "settings"}
    with LOCK:
        cur = (read_json(DIR / "state.json", {}) or {}).get("rev", 0)
        if rev != cur:
            raise Conflict
        write_json(DIR / "state.json", {"rev": cur + 1, "state": state, "at": int(time.time())})
        return cur + 1


def put_take(item: str, t: int, day: str, dur: float, mime: str, blob: bytes) -> dict:
    if not item or len(item) > 300 or not re.match(r"^\d{4}-\d{2}-\d{2}$", day or ""):
        raise ValueError("녹음 정보가 맞지 않아요")
    mime = (mime or "").split(";")[0].strip().lower()
    name = hashlib.sha1(f"{item}|{t}".encode()).hexdigest()[:20] + "." + EXT.get(mime, "bin")
    with LOCK:
        idx = read_json(DIR / "takes.json", []) or []
        for x in idx:
            if x["item"] == item and x["t"] == t:
                return x
        (DIR / "takes").mkdir(parents=True, exist_ok=True)
        (DIR / "takes" / name).write_bytes(blob)
        rec = {"item": item, "t": t, "day": day, "dur": dur, "type": mime or "application/octet-stream", "file": name}
        idx.append(rec)
        write_json(DIR / "takes.json", idx)
        return rec


def take_file(name: str) -> tuple[Path, str] | None:
    if not NAME.match(name or ""):
        return None
    for x in read_json(DIR / "takes.json", []) or []:
        if x["file"] == name and (DIR / "takes" / name).exists():
            return DIR / "takes" / name, x["type"]
    return None
