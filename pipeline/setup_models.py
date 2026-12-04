"""처음 설치할 때 필요한 모델 받기 + 준비 상태 확인.

  uv run pipeline/setup_models.py            # 빠진 모델만 받기 (진행 상황 표시)
  uv run pipeline/setup_models.py --status   # 준비 상태 JSON

받는 것 (모두 무료·이 Mac에만 저장):
  · 받아 적기  mlx-community/whisper-large-v3-turbo (약 1.6GB, Hugging Face 캐시)
  · 발음 판정  facebook/wav2vec2-xlsr-53-espeak-cv-ft (약 1.3GB, Hugging Face 캐시)
  · 화자 구분  pyannote segmentation 3.0 + WeSpeaker ResNet34 (약 30MB, models/)
"""
from __future__ import annotations

import json
import shutil
import sys
import tarfile
import tempfile
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import MODELS  # noqa: E402

WHISPER = "mlx-community/whisper-large-v3-turbo"        # transcribe.MODEL 과 같게
PHONEME = "facebook/wav2vec2-xlsr-53-espeak-cv-ft"     # phonemes.REPO 와 같게
SEG_DIR = MODELS / "sherpa-onnx-pyannote-segmentation-3-0"
SEG_URL = ("https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-segmentation-models/"
           "sherpa-onnx-pyannote-segmentation-3-0.tar.bz2")
EMB = MODELS / "wespeaker_en_voxceleb_resnet34_LM.onnx"
EMB_URL = ("https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/"
           "wespeaker_en_voxceleb_resnet34_LM.onnx")


def _hf_cached(repo: str) -> bool:
    try:
        from huggingface_hub import try_to_load_from_cache
        return isinstance(try_to_load_from_cache(repo, "config.json"), str)
    except Exception:  # noqa: BLE001
        return False


def status() -> dict:
    return {
        "ffmpeg": bool(shutil.which("ffmpeg")),
        "espeak": bool(shutil.which("espeak-ng")),
        "diar": (SEG_DIR / "model.onnx").exists() and EMB.exists(),
        "whisper": _hf_cached(WHISPER),
        "phoneme": _hf_cached(PHONEME),
    }


def _get(url: str, dst: Path) -> None:
    print(f"  받는 중: {url.rsplit('/', 1)[-1]}", flush=True)
    with urllib.request.urlopen(url, timeout=60) as r, open(dst, "wb") as f:  # noqa: S310 (고정 주소)
        shutil.copyfileobj(r, f)


def download() -> None:
    st = status()
    MODELS.mkdir(parents=True, exist_ok=True)
    if not st["diar"]:
        print("① 화자 구분 모델 (약 30MB)", flush=True)
        if not (SEG_DIR / "model.onnx").exists():
            with tempfile.TemporaryDirectory() as tmp:
                arc = Path(tmp) / "seg.tar.bz2"
                _get(SEG_URL, arc)
                with tarfile.open(arc) as t:
                    t.extractall(MODELS, filter="data")
        if not EMB.exists():
            _get(EMB_URL, EMB.with_suffix(".part"))
            EMB.with_suffix(".part").rename(EMB)
    if not st["whisper"]:
        print(f"② 받아 적기 모델 {WHISPER} (약 1.6GB — 인터넷 속도에 따라 몇 분 걸려요)", flush=True)
        from huggingface_hub import snapshot_download
        snapshot_download(WHISPER)
    if not st["phoneme"]:
        print(f"③ 발음 판정 모델 {PHONEME} (약 1.3GB)", flush=True)
        from phonemes import PhonemeModel
        PhonemeModel()  # 실제로 쓰는 방식 그대로 한 번 불러 필요한 파일만 받는다
    st = status()
    missing = [k for k, v in st.items() if not v]
    if missing:
        print(f"\n⚠️ 아직 준비되지 않은 것: {', '.join(missing)}", flush=True)
        sys.exit(1)
    print("\n✓ 모델 준비 끝", flush=True)


if __name__ == "__main__":
    if "--status" in sys.argv:
        print(json.dumps(status()))
    else:
        download()
