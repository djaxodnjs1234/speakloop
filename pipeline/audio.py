"""오디오 변환: 분석용 16kHz 모노 wav, 웹 재생용 AAC m4a."""
from __future__ import annotations

import subprocess
from pathlib import Path

import numpy as np
import soundfile as sf

from common import MEDIA, SR, log, work_dir


def _run(cmd: list[str]) -> None:
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)


def prepare(src: Path, lid: str, force: bool = False) -> dict:
    wd = work_dir(lid)
    wav = wd / "audio16k.wav"
    m4a = MEDIA / f"{lid}.m4a"
    MEDIA.mkdir(parents=True, exist_ok=True)
    if force or not wav.exists():
        log(f"{lid}: 16kHz 모노 wav 만드는 중")
        _run(["ffmpeg", "-y", "-i", str(src), "-ac", "1", "-ar", str(SR), "-c:a", "pcm_s16le", str(wav)])
    if force or not m4a.exists():
        log(f"{lid}: 웹 재생용 m4a 만드는 중")
        _run(["ffmpeg", "-y", "-i", str(src), "-ac", "1", "-ar", "44100", "-c:a", "aac", "-b:a", "48k",
              "-movflags", "+faststart", str(m4a)])
    info = sf.info(str(wav))
    return {"wav": wav, "m4a": m4a, "duration": round(info.frames / info.samplerate, 2)}


def channels_differ(src: Path, seconds: int = 120) -> bool:
    """좌우 채널이 실제로 다른 소리인지(마이크/상대 분리 녹음) 확인. 같으면 False."""
    out = subprocess.run(
        ["ffmpeg", "-v", "error", "-t", str(seconds), "-i", str(src), "-ac", "2", "-ar", "8000",
         "-f", "s16le", "-"], check=True, capture_output=True).stdout
    x = np.frombuffer(out, dtype=np.int16).reshape(-1, 2).astype(np.float32)
    if len(x) == 0 or x.shape[1] != 2:
        return False
    diff = np.abs(x[:, 0] - x[:, 1]).mean()
    level = np.abs(x).mean() + 1e-6
    return bool(diff / level > 0.2)


def load_wav(path: Path) -> np.ndarray:
    x, sr = sf.read(str(path), dtype="float32")
    assert sr == SR, f"샘플레이트가 {SR}이 아님: {sr}"
    if x.ndim > 1:
        x = x.mean(axis=1)
    return np.ascontiguousarray(x)
