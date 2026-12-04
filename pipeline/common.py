"""공통 경로·JSON 입출력·로그."""
from __future__ import annotations

import json
import re
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
MODELS = ROOT / "models"

# 주인 모드 / 개인 모드
#  · 주인(사이트 주인의 Mac, 루트에 .owner 파일): 수업을 docs/ 에 쌓고 GitHub 에 올린다 (공개 사이트).
#  · 개인(다른 사람이 install.sh 로 설치): 모든 데이터를 mydata/ 에만 둔다. 올리지 않는다.
#    기본값이 개인이라, 누가 저장소를 그냥 받아 켜도 주인의 데이터·GitHub 를 건드리지 않는다.
OWNER = (ROOT / ".owner").exists()
MODE = "owner" if OWNER else "personal"
if OWNER:
    USER = ROOT
    DATA = DOCS / "data"
    MEDIA = DOCS / "media"
    WORK = ROOT / "work"
    RECS = ROOT / "recordings"
    PROFILE = ROOT / "pipeline" / "profile"
else:
    USER = ROOT / "mydata"
    DATA = USER / "data"
    MEDIA = USER / "media"
    WORK = USER / "work"
    RECS = USER / "recordings"
    PROFILE = USER / "profile"
LESSONS = DATA / "lessons"
SETTINGS = PROFILE / "settings.json"

SR = 16000  # 분석용 샘플레이트

_t0 = time.time()


def log(msg: str) -> None:
    print(f"[{time.time() - _t0:6.1f}s] {msg}", file=sys.stderr, flush=True)


def lesson_id_from(path: str | Path) -> str:
    """파일명에서 날짜(YYYY-MM-DD)를 찾아 수업 id로 씀."""
    m = re.search(r"(\d{4})[-_.]?(\d{2})[-_.]?(\d{2})", Path(path).name)
    if not m:
        raise SystemExit(f"파일명에서 날짜를 찾지 못했습니다: {path}")
    return f"{m.group(1)}-{m.group(2)}-{m.group(3)}"


def read_json(path: Path, default=None):
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except FileNotFoundError:
        return default


def write_json(path: Path, obj, pretty: bool = False) -> None:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    if pretty:
        txt = json.dumps(obj, ensure_ascii=False, indent=1)
    else:
        txt = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(txt, encoding="utf-8")
    tmp.replace(path)


def work_dir(lid: str) -> Path:
    d = WORK / lid
    d.mkdir(parents=True, exist_ok=True)
    return d


def lesson_dir(lid: str) -> Path:
    d = LESSONS / lid
    d.mkdir(parents=True, exist_ok=True)
    return d


WORD_RE = re.compile(r"[A-Za-z][A-Za-z']*")


def clean_word(w: str) -> str:
    """'Hello,' → 'hello'. 영문자·아포스트로피만 남김."""
    w = w.replace("’", "'").replace("‘", "'")
    m = WORD_RE.findall(w)
    return "".join(m).lower().strip("'") if m else ""
