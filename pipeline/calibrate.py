"""발음 판정 기준 점검: 원어민 낭독(LibriSpeech 샘플 73문장)에 같은 검사기를 돌려 패턴별 오탐률을 본다.

  uv run pipeline/calibrate.py [비교할 수업 id]

원어민은 이 오류들을 거의 내지 않으므로, 여기서 걸리는 비율 ≈ 모델의 오탐률.
결과를 보고 phonemes.py 의 T_HIGH / T_MID 를 정한다.
"""
from __future__ import annotations

import io
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np
import soundfile as sf

sys.path.insert(0, str(Path(__file__).resolve().parent))

from common import SR, LESSONS, WORK, read_json  # noqa: E402
import audio  # noqa: E402
from phonemes import PhonemeModel, score_lines  # noqa: E402


def librispeech():
    import pyarrow.parquet as pq
    from huggingface_hub import hf_hub_download
    f = hf_hub_download("hf-internal-testing/librispeech_asr_dummy", "clean/validation-00000-of-00001.parquet",
                        repo_type="dataset")
    t = pq.read_table(f).to_pylist()
    for i, r in enumerate(t):
        x, sr = sf.read(io.BytesIO(r["audio"]["bytes"]), dtype="float32")
        assert sr == SR
        words = r["text"].lower().split()
        n = len(words)
        dur = len(x) / SR
        yield i, x, [[w, dur * j / n, dur * (j + 1) / n, 1.0] for j, w in enumerate(words)]


def summarize(name: str, lprs: list, thresholds=(0.5, 1.0, 2.0, 3.0, 4.0)):
    by = defaultdict(list)
    for p, v in lprs:
        by[p].append(v)
    print(f"\n== {name} (검사 위치 {len(lprs)}개)")
    print("패턴      n    " + "  ".join(f"<-{t:<4}" for t in thresholds))
    for p in sorted(by):
        v = np.array(by[p])
        print(f"{p:8s} {len(v):4d}  " + "  ".join(f"{(v < -t).mean():5.0%}" for t in thresholds))
    return by


def main():
    model = PhonemeModel()
    # 1) 원어민
    native = []
    for i, x, words in librispeech():
        pad = np.zeros(int(0.1 * SR), dtype=np.float32)
        x = np.concatenate([pad, x, pad])
        words = [[w, s + 0.1, e + 0.1, p] for w, s, e, p in words]
        score_lines(x, [{"i": i, "sp": "me", "w": words}], "me", model, collect=native, max_len=1e9)
    summarize("원어민 낭독 (LibriSpeech)", native)

    # 2) 수업: 선생님 vs 나
    lid = sys.argv[1] if len(sys.argv) > 1 else "2026-11-02"
    tr = read_json(LESSONS / lid / "transcript.json")
    samples = audio.load_wav(WORK / lid / "audio16k.wav")
    for sp, name in (("t", "선생님"), ("me", "나")):
        col = []
        score_lines(samples, tr["lines"], sp, model, collect=col)
        summarize(f"{lid} {name}", col)


if __name__ == "__main__":
    main()
