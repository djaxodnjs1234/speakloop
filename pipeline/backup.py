"""내보내기 파일(zip)에서 수업 되살리기 — 개인 모드 스튜디오의 '가져오기'.

화면(docs/js/backup.js)이 만드는 zip:
  speakloop-backup.json                          진도 · 내 녹음 목록 · 설정 (화면이 처리)
  takes/<n>.<ext>                                내 녹음 (화면이 처리)
  lessons/<날짜>/{transcript,pron,analysis}.json  수업 (여기서 처리)
  media/<날짜>.m4a                               수업 음성 (여기서 처리)

이미 있는 수업과 지금 처리 중인 수업은 건너뛴다. 받아 적기(transcript.json)를 맨 나중에 써서
중간에 멈춰도 반쯤 쓴 수업이 목록에 뜨지 않게 한다.
"""
from __future__ import annotations

import json
import re
import zipfile
from typing import IO

from common import LESSONS, MEDIA, log

LID = re.compile(r"^\d{4}-\d{2}-\d{2}$")
FILES = ("pron.json", "analysis.json", "transcript.json")  # transcript 를 마지막에


def restore_lessons(fp: IO[bytes], busy: set[str] = frozenset()) -> dict:
    """fp: zip 파일. 반환 {"added": [...], "skipped": [...]}. 틀린 파일이면 ValueError(한국어)."""
    try:
        z = zipfile.ZipFile(fp)
    except zipfile.BadZipFile as e:
        raise ValueError("SpeakLoop 내보내기 파일이 아니에요") from e
    added, skipped = [], []
    with z:
        names = set(z.namelist())
        ids = sorted({p[1] for p in (n.split("/") for n in names)
                      if len(p) == 3 and p[0] == "lessons" and LID.match(p[1]) and p[2] in FILES})
        for lid in ids:
            if f"lessons/{lid}/transcript.json" not in names:
                continue
            if lid in busy or (LESSONS / lid / "transcript.json").exists():
                skipped.append(lid)
                continue
            data = {f: z.read(f"lessons/{lid}/{f}") for f in FILES if f"lessons/{lid}/{f}" in names}
            try:
                parsed = {f: json.loads(b) for f, b in data.items()}
            except ValueError as e:
                raise ValueError(f"{lid} 수업 파일이 깨져 있어요") from e
            if parsed["transcript.json"].get("id") != lid:
                raise ValueError(f"{lid} 수업 파일이 맞지 않아요")
            m = f"media/{lid}.m4a"
            if m in names:
                MEDIA.mkdir(parents=True, exist_ok=True)
                with z.open(m) as src, open(MEDIA / f"{lid}.m4a", "wb") as dst:
                    while chunk := src.read(1 << 20):
                        dst.write(chunk)
            d = LESSONS / lid
            d.mkdir(parents=True, exist_ok=True)
            for f in FILES:
                if f in data:
                    (d / f).write_bytes(data[f])
            added.append(lid)
    if added:
        import index
        index.rebuild()
    log(f"가져오기: 수업 {len(added)}개 추가, {len(skipped)}개 건너뜀")
    return {"added": added, "skipped": skipped}
