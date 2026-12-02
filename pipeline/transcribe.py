"""전사: mlx-whisper large-v3-turbo (Apple GPU), 단어 단위 타임스탬프.

Whisper는 "um"·말더듬을 지우고 틀린 말을 고쳐 적는 경향이 있어서,
필러가 섞인 예문을 initial_prompt 로 주어 받아쓰기에 가깝게 만든다.
"""
from __future__ import annotations

from pathlib import Path

from common import log, read_json, write_json

MODEL = "mlx-community/whisper-large-v3-turbo"
PROMPT = ("Umm, let me think like, hmm... Okay, so, uh, I went to the, um, the store yesterday. "
          "Teacher: Oh, really? What did you buy? Student: I, uh, I buyed... I bought some, um, fruits.")


def transcribe(wav: Path, out: Path, force: bool = False) -> dict:
    if out.exists() and not force:
        return read_json(out)
    import mlx_whisper  # 무거워서 필요할 때만

    log(f"전사 중 ({MODEL}) — 20분 녹음은 1~3분 걸림")
    r = mlx_whisper.transcribe(
        str(wav),
        path_or_hf_repo=MODEL,
        language="en",
        word_timestamps=True,
        initial_prompt=PROMPT,
        condition_on_previous_text=False,
        hallucination_silence_threshold=2.0,
        verbose=None,
    )
    segs = []
    for s in r.get("segments", []):
        words = [{"w": w["word"], "s": round(float(w["start"]), 3), "e": round(float(w["end"]), 3),
                  "p": round(float(w.get("probability", 1.0)), 3)} for w in s.get("words", [])]
        if not words:
            continue
        segs.append({"s": round(float(s["start"]), 3), "e": round(float(s["end"]), 3),
                     "text": s["text"].strip(), "words": words,
                     "nsp": round(float(s.get("no_speech_prob", 0.0)), 3)})
    data = {"model": MODEL, "segments": segs}
    write_json(out, data)
    log(f"전사 완료: 구간 {len(segs)}개, 단어 {sum(len(s['words']) for s in segs)}개")
    return data
